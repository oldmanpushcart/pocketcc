// 英雄大满贯礼包离线回归：para4 解析/100 钻石日限项定位、剩余次数口径、日界购买与防重/拒退避。
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  addEventListener() {},
  removeEventListener() {},
  location: { href: '' },
  document: {},
};
globalThis.document = globalThis.document || {
  createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
  head: { appendChild() {} },
  body: { appendChild() {} },
  addEventListener() {},
  querySelector: () => null,
};
globalThis.chrome = globalThis.chrome || {
  runtime: { id: 'test', sendMessage() {}, getURL: (s) => s, onMessage: { addListener() {} } },
};
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (fn, ms, ...rest) => {
  const h = realSetInterval(fn, ms, ...rest);
  if (h && typeof h.unref === 'function') h.unref();
  return h;
};

const { gameData } = await import('../../extension/src/core/game-api.js');
const { storage } = await import('../../extension/src/core/storage.js');
const { activityHub } = await import('../../extension/src/core/activity-hub.js');
const { reactor } = await import('../../extension/src/core/reactor.js');
const { CODE_NOT_SENT } = await import('../../extension/src/core/util.js');
const { MENU, collectFeatureIds } = await import('../../extension/src/core/menu.js');
const model = await import('../../extension/src/feats/activity/aureole-gift/model.js');
const { CMD_ACTIVITY_GOLD_BUY_ITEM, SHOW_UI_TYPE } =
  await import('../../extension/src/feats/activity/aureole-gift/constants.js');
const feat = await import('../../extension/src/feats/activity/aureole-gift/index.js');

const IDLE_TICK_MS = 1000 * 60 * 15;
const TRANSIENT_RETRY_MS = 1000 * 20;
const REJECT_RETRY_MS = 1000 * 60 * 5;
const SETTLE_RETRY_MS = 1000 * 30;
const QUOTA_REEVAL_MS = 1000 * 60 * 30;
/** 睡到下一日界的附加量：结算窗 90s + 抖动 5s（见 core/day-window.js） */
const RESET_SETTLE_MS = 90 * 1000 + 5 * 1000;

/** [rewardId, limitType, 未知, 钻石价格, 百分比, 标题语言键]：index 0 = 每日 100 钻石特惠礼包 */
const PARA4 =
  '260512001|1|0|100|0|exchange_name_260512001,260509001|2|0|6|0|exchange_name_260509001';

const DAY_START = 1797004800; // 固定服务器日界内时刻
const NOW = DAY_START + 3600;

const orig = {
  serverTime: gameData.serverTime,
  nextDailyResetTs: gameData.nextDailyResetTs,
  activityIsOpen: gameData.activityIsOpen,
  diamondTotal: gameData.diamondTotal,
  hubGetByUiType: activityHub.getByUiType,
  hubExtraFieldAt: activityHub.extraFieldAt,
  hubRefresh: activityHub.refresh,
  dataGet: storage.data.get,
  dataSet: storage.data.set,
};

let now;
let hubActivity;
let openState;
let balance;
let sent;
let stamps;
let alive;
let respond;
/** 判据字段的取数时刻（本机毫秒）：null=默认「刚刚取到」（当日权威证据） */
let extraFieldAtMs;
let pulls;

function nextReset(from) {
  const t = from == null ? now : Number(from) || 0;
  return t ? t - ((t - 57600) % 86400) + 86400 : 0;
}

function makeActivity(extra, overrides) {
  return Object.assign(
    {
      id: 260430002,
      type: 0,
      showUiType: SHOW_UI_TYPE,
      begintime: NOW - 86400,
      endtime: NOW + 86400 * 5,
      para4: PARA4,
      extra: extra || { diamondBuyCountMap: { 0: 1 } },
    },
    overrides || {},
  );
}

const fakeNet = {
  install: () => true,
  sendGuarded: async (cmd, data, opts) => {
    sent.push({ cmd, data, protocol: opts && opts.protocol });
    return respond(cmd, data);
  },
};
const fakeCtx = {
  alive: () => alive,
  net: fakeNet,
  on: { push: () => () => {} },
};
feat.installForTest(fakeCtx);

function status() {
  const spec = reactor.list().find((s) => s.id === 'aureoleGift');
  return spec.fields[0].get();
}

beforeEach(async () => {
  now = NOW;
  hubActivity = makeActivity();
  openState = true;
  balance = 1000;
  sent = [];
  stamps = new Map();
  alive = true;
  extraFieldAtMs = null;
  pulls = [];
  respond = () => ({
    ok: true,
    code: 0,
    data: { reward: { items: [{ itemId: 260508001, itemCount: 1 }] } },
  });
  gameData.serverTime = () => now;
  gameData.nextDailyResetTs = nextReset;
  gameData.activityIsOpen = () => openState;
  gameData.diamondTotal = () => ({ base: balance, bag: 0, total: balance });
  activityHub.getByUiType = (uiType) => (uiType === SHOW_UI_TYPE ? hubActivity : undefined);
  activityHub.extraFieldAt = () => (extraFieldAtMs == null ? Date.now() : extraFieldAtMs);
  activityHub.refresh = (aid) => {
    pulls.push(aid);
    return Promise.resolve(hubActivity);
  };
  storage.data.get = async (key) => stamps.get(key);
  storage.data.set = async (key, value) => void stamps.set(key, value);
  feat.resetForTest();
  await feat.loadStampForTest();
});

afterEach(() => {
  gameData.serverTime = orig.serverTime;
  gameData.nextDailyResetTs = orig.nextDailyResetTs;
  gameData.activityIsOpen = orig.activityIsOpen;
  gameData.diamondTotal = orig.diamondTotal;
  activityHub.getByUiType = orig.hubGetByUiType;
  activityHub.extraFieldAt = orig.hubExtraFieldAt;
  activityHub.refresh = orig.hubRefresh;
  storage.data.get = orig.dataGet;
  storage.data.set = orig.dataSet;
});

// ── 纯判据层 ───────────────────────────────────────────────────────────
test('model：活动时间窗 begintime/endtime 判定', () => {
  const a = { begintime: 1000, endtime: 2000 };
  assert.equal(model.activityWindowOpen(a, 999), false);
  assert.equal(model.activityWindowOpen(a, 1000), true);
  assert.equal(model.activityWindowOpen(a, 1999), true);
  assert.equal(model.activityWindowOpen(a, 2000), false);
  assert.equal(model.activityWindowOpen(a, 0), true);
  assert.equal(model.activityWindowOpen({}, 500), true);
  assert.equal(model.activityWindowOpen(null, 500), false);
});

test('model：para4 解析与 100 钻石日限项定位', () => {
  const entries = model.parseGiftEntries(PARA4);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0], {
    index: 0,
    rewardId: 260512001,
    limitType: 1,
    diamondPrice: 100,
    percent: 0,
    titleKey: 'exchange_name_260512001',
  });
  const picked = model.pickDailyGiftEntry(PARA4);
  assert.equal(picked.index, 0);
  // 非日限 / 价格不符 → null（不猜价格，宁可不买）
  assert.equal(model.pickDailyGiftEntry('260509001|2|0|100|0|x'), null);
  assert.equal(model.pickDailyGiftEntry('260509001|1|0|300|0|x'), null);
  assert.equal(model.pickDailyGiftEntry(''), null);
});

test('model：剩余次数读 extra.diamondBuyCount || diamondBuyCountMap[idx] || 0，并回填判据字段', () => {
  assert.deepEqual(model.readRemaining({ extra: { diamondBuyCountMap: { 0: 1 } } }, 0), {
    known: true,
    count: 1,
    field: 'diamondBuyCountMap',
  });
  assert.deepEqual(model.readRemaining({ extra: { diamondBuyCount: 2 } }, 0), {
    known: true,
    count: 2,
    field: 'diamondBuyCount',
  });
  // 游戏 || 口径：shared=0 为 falsy → 落到 map
  assert.deepEqual(
    model.readRemaining({ extra: { diamondBuyCount: 0, diamondBuyCountMap: { 0: 1 } } }, 0),
    { known: true, count: 1, field: 'diamondBuyCountMap' },
  );
  assert.deepEqual(model.readRemaining({ extra: { diamondBuyCount: 0 } }, 0), {
    known: true,
    count: 0,
    field: 'diamondBuyCount',
  });
  assert.deepEqual(model.readRemaining({ extra: {} }, 0), { known: false, count: 0, field: '' });
  assert.deepEqual(model.readRemaining({}, 0), { known: false, count: 0, field: '' });
});

// ── 面板集成 ───────────────────────────────────────────────────────────
test('面板集成：活动设置-基础设置挂载、默认关闭、available 置灰与状态文案', () => {
  const ids = collectFeatureIds({ children: MENU });
  assert.ok(ids.includes('aureoleGift'));
  const activity = MENU.find((c) => c.id === 'activity');
  const basics = activity.children.find((g) => g.id === 'activityBasics');
  const node = basics.children.find((c) => c.id === 'aureoleGift');
  assert.equal(node.label, '英雄大满贯礼包');
  assert.equal(node.inlineStatus, true);

  const spec = reactor.list().find((s) => s.id === 'aureoleGift');
  assert.equal(spec.label, '英雄大满贯礼包');
  assert.equal(spec.defaults.enabled, false);
  assert.deepEqual(spec.toModuleCfg({ enabled: true }), { enabled: true });

  openState = false;
  assert.deepEqual(spec.available(), { ok: false, reason: '英雄大满贯活动未开启' });
  assert.equal(status(), '', '活动未开启不展示文字');
  openState = null;
  assert.equal(spec.available(), true, '控制器未就绪不误灰');
  openState = true;
  assert.equal(spec.available(), true);
  assert.equal(status(), '可兑');
});

// ── 调度 / 协议 / 防重 ─────────────────────────────────────────────────
test('0 点后自动兑一次：发 9849 PBV2 {activityId,index}、落日戳、状态已兑、同日不重发', async () => {
  const wait = await feat.cycleRun();
  assert.deepEqual(sent, [
    {
      cmd: CMD_ACTIVITY_GOLD_BUY_ITEM,
      data: { activityId: 260430002, index: 0 },
      protocol: 'sendPBV2',
    },
  ]);
  assert.equal(CMD_ACTIVITY_GOLD_BUY_ITEM, 9849);
  const next = nextReset(now);
  assert.deepEqual(stamps.get('aureoleGift.resolved'), {
    resetTs: next,
    claimed: true,
    dayStart: next - 86400,
  });
  assert.equal(wait, (next - now) * 1000 + RESET_SETTLE_MS);
  assert.equal(status(), '已兑');

  await feat.cycleRun();
  assert.equal(sent.length, 1, '同日已解决不再发包');
});

test('刷新后同日恢复日戳：配额外有剩余也不重复发包', async () => {
  const next = nextReset(now);
  stamps.set('aureoleGift.resolved', { resetTs: next, claimed: true, dayStart: next - 86400 });
  feat.resetForTest();
  await feat.loadStampForTest();
  assert.equal(status(), '已兑');
  assert.ok((await feat.cycleRun()) > 0);
  assert.equal(sent.length, 0);
});

test('配额 0 视为今日已兑：不发包、落日戳、状态已兑', async () => {
  hubActivity = makeActivity({ diamondBuyCountMap: { 0: 0 } });
  const wait = await feat.cycleRun();
  assert.equal(sent.length, 0);
  assert.deepEqual(stamps.get('aureoleGift.resolved'), {
    resetTs: nextReset(now),
    claimed: true,
    dayStart: nextReset(now) - 86400,
  });
  assert.equal(wait, (nextReset(now) - now) * 1000 + RESET_SETTLE_MS);
  assert.equal(status(), '已兑');
});

test('活动不在期/已过期：不发包、状态空字符串、不落日戳，等下一日界或活动出现', async () => {
  hubActivity = makeActivity(undefined, { endtime: now - 1 });
  openState = false;
  assert.equal(await feat.cycleRun(), IDLE_TICK_MS);
  assert.equal(sent.length, 0);
  assert.equal(stamps.size, 0);
  assert.equal(status(), '');

  hubActivity = null;
  assert.equal(await feat.cycleRun(), IDLE_TICK_MS);
  assert.equal(sent.length, 0);
});

test('跨日自动解禁：新一日界后重新发 9849', async () => {
  await feat.cycleRun();
  assert.equal(sent.length, 1);
  const resetTs = nextReset(now);
  now = resetTs + 120; // 越过结算窗（日界 + 90s）才是当日权威
  hubActivity = makeActivity({ diamondBuyCountMap: { 0: 1 } });
  await feat.cycleRun();
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1].data, { activityId: 260430002, index: 0 });
});

test('配额未知/日限条目未命中/钻石不足：均不发包', async () => {
  hubActivity = makeActivity({});
  assert.equal(await feat.cycleRun(), IDLE_TICK_MS);
  assert.equal(status(), '');
  assert.equal(sent.length, 0);

  hubActivity = makeActivity(undefined, { para4: '260509001|2|0|6|0|x' });
  assert.equal(await feat.cycleRun(), IDLE_TICK_MS);
  assert.equal(status(), '');
  assert.equal(sent.length, 0);

  hubActivity = makeActivity();
  balance = 99;
  assert.equal(await feat.cycleRun(), IDLE_TICK_MS);
  assert.equal(sent.length, 0);
  assert.equal(status(), '可兑');
});

test('CODE_NOT_SENT：20s 短重试、不落日戳、下一次可重发', async () => {
  respond = () => ({ ok: false, code: CODE_NOT_SENT });
  assert.equal(await feat.cycleRun(), TRANSIENT_RETRY_MS);
  assert.equal(stamps.size, 0);
  assert.equal(status(), '可兑');
  await feat.cycleRun();
  assert.equal(sent.length, 2);
});

test('业务拒绝：先 5min 重试一次，连续 2 次才落日戳压制到次日', async () => {
  respond = () => ({ ok: false, code: 3, data: 'already_bought' });
  assert.equal(await feat.cycleRun(), REJECT_RETRY_MS);
  assert.equal(stamps.size, 0);
  assert.equal(status(), '可兑');

  // 5min 之前被 push 唤醒也不重发
  now += 60;
  assert.equal(await feat.cycleRun(), REJECT_RETRY_MS - 60 * 1000);
  assert.equal(sent.length, 1);

  now += 4 * 60 + 1;
  assert.equal(await feat.cycleRun(), (nextReset(now) - now) * 1000 + RESET_SETTLE_MS);
  assert.equal(sent.length, 2);
  assert.deepEqual(stamps.get('aureoleGift.resolved'), {
    resetTs: nextReset(now),
    claimed: false,
    dayStart: nextReset(now) - 86400,
  });
  assert.equal(status(), '已兑');

  // 被拒日戳不再「睡死到次日」：低频复核（30min），且复核不会重发
  assert.equal(await feat.cycleRun(), QUOTA_REEVAL_MS);
  assert.equal(sent.length, 2, '被拒日戳下不再自发重发');
});

// ── 0 点日界竞态回归（2027-01-01 英雄大满贯漏领事故）──────────────────────
test('事故复现：日界刚过读到昨日次数 0，不落「已兑」日戳、不出局', async () => {
  const resetTs = nextReset(now);
  now = resetTs + 2; // 服务器钟已跨日（比本机快），但配额还没重置
  hubActivity = makeActivity({ diamondBuyCountMap: { 0: 0 } });
  extraFieldAtMs = Date.now() - 5000; // 判据来自日界前那次 841

  const wait = await feat.cycleRun();
  assert.equal(sent.length, 0);
  assert.equal(stamps.size, 0, '绝不落「已兑」日戳');
  assert.ok(wait > 0 && wait <= 90 * 1000 + 5 * 1000, '睡到结算窗末再判');
  assert.deepEqual(pulls, [260430002], '结算窗内主动拉一次权威重查');
  assert.equal(status(), '', '旧证据下不显示「已兑」');
});

test('结算窗后拿到新次数 1：正常兑一次（模拟 10912 重置推送已合并）', async () => {
  const resetTs = nextReset(now);
  now = resetTs + 2;
  hubActivity = makeActivity({ diamondBuyCountMap: { 0: 0 } });
  extraFieldAtMs = Date.now() - 5000;
  await feat.cycleRun();
  assert.equal(sent.length, 0);

  now = resetTs + 100; // 结算窗已过，10912 带回 count=1
  hubActivity = makeActivity({ diamondBuyCountMap: { 0: 1 } });
  extraFieldAtMs = Date.now();
  await feat.cycleRun();
  assert.equal(sent.length, 1);
  assert.deepEqual(stamps.get('aureoleGift.resolved'), {
    resetTs: nextReset(now),
    claimed: true,
    dayStart: nextReset(now) - 86400,
  });
});

test('证据始终陈旧且 count=0：只在低频巡检里等，绝不锁天', async () => {
  const resetTs = nextReset(now);
  now = resetTs + 200;
  hubActivity = makeActivity({ diamondBuyCountMap: { 0: 0 } });
  extraFieldAtMs = Date.now() - 3600 * 1000;
  for (let i = 0; i < 9; i++) await feat.cycleRun();
  assert.equal(sent.length, 0);
  assert.equal(stamps.size, 0, '始终不落戳');
  assert.equal(await feat.cycleRun(), IDLE_TICK_MS, '降级为低频巡检');
});

test('购买应答跨过日界：日戳锚在发起日，不白锁新的一日', async () => {
  const resetTs = nextReset(now);
  now = resetTs - 1; // 日界前 1 秒发起
  hubActivity = makeActivity({ diamondBuyCountMap: { 0: 1 } });
  extraFieldAtMs = Date.now();
  respond = () => {
    now = resetTs + 5; // 应答回来时已跨日
    return {
      ok: true,
      code: 0,
      data: { reward: { items: [{ itemId: 260508001, itemCount: 1 }] } },
    };
  };
  const wait = await feat.cycleRun();
  assert.equal(sent.length, 1);
  assert.equal(stamps.get('aureoleGift.resolved').dayStart, resetTs - 86400, '锚在发起当日');
  assert.equal(wait, SETTLE_RETRY_MS, '新一日短拍重判');

  // 新一日：日戳已过期，结算窗内继续拉；窗后拿到 count=1 即领
  hubActivity = makeActivity({ diamondBuyCountMap: { 0: 1 } });
  extraFieldAtMs = Date.now();
  now = resetTs + 120;
  await feat.cycleRun();
  assert.equal(sent.length, 2);
});

test('日戳归属日校验：跨日/旧格式日戳不被恢复', async () => {
  const resetTs = nextReset(now);
  // 旧格式（无 dayStart）：一律丢弃，避免历史误戳跨重启续命
  stamps.set('aureoleGift.resolved', { resetTs, claimed: true });
  feat.resetForTest();
  await feat.loadStampForTest();
  assert.equal(status(), '可兑', '旧格式日戳不生效');

  // 归属日不符：今天写成明天的戳也不恢复
  stamps.set('aureoleGift.resolved', { resetTs, claimed: true, dayStart: resetTs - 86400 * 2 });
  feat.resetForTest();
  await feat.loadStampForTest();
  assert.equal(status(), '可兑');

  // 同一天：正常恢复
  stamps.set('aureoleGift.resolved', {
    resetTs,
    claimed: true,
    dayStart: resetTs - 86400,
  });
  feat.resetForTest();
  await feat.loadStampForTest();
  assert.equal(status(), '已兑');
});
