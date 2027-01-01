// mechBuild（机械田自动建造）纯函数单测：家族唯一去重 + 完工判定→撤回口径。
// 这两个判据是从 cyclePass 里抽出来的纯函数（不发包、不摸游戏符号），断言的是"计划决策"，不含择时曲线。
// 说明：feat 模块的 import 链会触到浏览器全局（reactor 等），故测试内先最小桩化 window/document/chrome，
// 再用动态 import 取纯函数——不 stub 任何游戏符号（lifespanSec 在游戏表缺席时按「未知不拦」回 null，正是被测降级路径）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// ── 浏览器全局最小桩（模块加载期需要，函数体不触碰）─────────────────────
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

// core 链里的 session/player/scene-watcher 等模块在 import 期就挂常驻 setInterval（浏览器里常驻、
// Node 里会把测试进程拖到永不退出）——只对测试 harness 的定时器 unref，不参与被测逻辑。
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (fn, ms, ...rest) => {
  const h = realSetInterval(fn, ms, ...rest);
  if (h && typeof h.unref === 'function') h.unref();
  return h;
};

const mod = await import('../../extension/src/feats/player/auto-farm/mech-build.js');
const {
  bidFor,
  familyOfBid,
  isBuildComplete,
  isTowerCovering,
  isTowerCalibratable,
  isUnclaimedBuildGone,
  planFamilies,
  remainingLifeSec,
  isFreeField,
  shouldDropLedgerEntry,
  isMarchGoneRet,
} = mod;

test('bidFor/familyOfBid：bid = 家族前缀×1000 + 等级，反查同表（实证 53006 粮6 / 52006 油6 / 51006 金6 / 71001 雷神1）', () => {
  assert.equal(bidFor(5, 6), 53006);
  assert.equal(bidFor(1, 6), 52006);
  assert.equal(bidFor(7, 6), 51006);
  assert.equal(bidFor(16, 1), 71001);
  assert.equal(familyOfBid(53006), 5);
  assert.equal(familyOfBid(52006), 1);
  assert.equal(familyOfBid(51006), 7);
  assert.equal(familyOfBid(71001), 16);
  assert.equal(familyOfBid(99001), 0); // 未知前缀
  assert.equal(bidFor(99, 6), 0); // 未知家族
});

test('isBuildComplete：st===3 权威；btime 到期仅作漏推兜底', () => {
  assert.equal(isBuildComplete({ st: 3, btime: 1000 }, 900), true); // st 优先，未到 btime 也算建成（实证 st=3 与单兵入塔同拍）
  assert.equal(isBuildComplete({ st: 2, btime: 1000 }, 1000), true); // 漏推时按 btime 兜底
  assert.equal(isBuildComplete({ st: 2, btime: 1000 }, 999), false); // 施工中且未到期 → 不撤
  assert.equal(isBuildComplete(null, 999), false);
  assert.equal(isBuildComplete({ st: 2 }, 999), false); // 无 btime 不猜
});

test('isTowerCovering：只有 st∈{2,3} 占住家族名额；st=1（拆除中）不再覆盖', () => {
  assert.equal(isTowerCovering({ st: 2 }), true);
  assert.equal(isTowerCovering({ st: 3 }), true);
  // 实证 20261230 23:15:26 10182 推送：手动拆塔推 st=1 + army_size/march_size 0 → 家族名额已释放
  assert.equal(isTowerCovering({ st: 1 }), false);
  assert.equal(isTowerCovering({ st: 0 }), false);
  assert.equal(isTowerCovering(null), false);
});

test('isTowerCalibratable：不知态或「st=2 且工期已到」才发 1034；施工中不重复读、st=1 再读必撞 common_159995', () => {
  assert.equal(isTowerCalibratable(null), true); // 活表无此塔：值得读一次确认存在
  assert.equal(isTowerCalibratable({ st: 2 }), true); // 在建且无 btime：时间轴未知，读一次
  assert.equal(isTowerCalibratable({ st: 3 }), false); // 已建成：无需校准
  // 死 id 每读一次服务器回一次 param error、游戏 UI 弹一次 toast（实证连弹 3 次）
  assert.equal(isTowerCalibratable({ st: 1 }), false);
  // 工期闸（20261230 实证 22:53→23:15 同一塔连读 25 次 = 整段工期 1 发/分钟）：btime 未到不读
  assert.equal(isTowerCalibratable({ st: 2, btime: 1000 }, 999), false);
  assert.equal(isTowerCalibratable({ st: 2, btime: 1000 }, 1000), true); // 到期仍未见 st=3 → 读一次校准
  assert.equal(isTowerCalibratable({ st: 2, btime: 1000 }, 1200), true);
  assert.equal(isTowerCalibratable({ st: 2, btime: 1000 }, 0), true); // serverSec 缺省不拦（保守读一次）
});

test('isUnclaimedBuildGone：到达+宽限后、宽限后的权威 1031 仍无该点塔 → 提前摘账（不等 15min BL-4）', () => {
  const e = { towerId: '', family: 5, x: 687, y: 431, arrive: 1000 };
  // 未到到达+宽限（120s）：塔可能还在服务器落地路上，不判
  assert.equal(isUnclaimedBuildGone(e, 1119, 2000, false), false);
  assert.equal(isUnclaimedBuildGone(e, 1120, 2000, false), true);
  // 快照早于「到达+宽限」：可能只是服务器还没把塔并进 1031（fail-safe 保留条目）
  assert.equal(isUnclaimedBuildGone(e, 1200, 999, false), false);
  assert.equal(isUnclaimedBuildGone(e, 1200, 1119, false), false);
  assert.equal(isUnclaimedBuildGone(e, 1200, 1120, false), true);
  // 该点已有本族塔（认领失败但是别处的证据面）→ 不摘
  assert.equal(isUnclaimedBuildGone(e, 1200, 2000, true), false);
  // 未认领才是本判据对象；无到达时刻/无快照/无服务器时刻一律不判
  assert.equal(isUnclaimedBuildGone({ ...e, towerId: 't9' }, 1200, 2000, false), false);
  assert.equal(isUnclaimedBuildGone({ ...e, arrive: 0 }, 1200, 2000, false), false);
  assert.equal(isUnclaimedBuildGone(e, 1200, 0, false), false);
  assert.equal(isUnclaimedBuildGone(e, 0, 2000, false), false);
  assert.equal(isUnclaimedBuildGone(null, 1200, 2000, false), false);
});

test('planFamilies：st=1（拆除中）的塔不算覆盖，账本仍在时才挡补建', () => {
  const dismantling = [{ id: '1', bid: 53006, st: 1, btime: 1000 }];
  // 塔在拆、账本已摘（reconcileLedger 按 1031 确认消失）→ 该族可补建
  assert.deepEqual(planFamilies(dismantling, [5], {})[5], { covered: false, reason: 'none' });
  // 拆塔期间账本条目还在（1031 尚未确认消失）→ 仍按「在飞建造」挡住第二单，避免 build_122094
  const ledger = { 5: { family: 5, marchId: 'm1', recalledAt: 0 } };
  assert.deepEqual(planFamilies(dismantling, [5], ledger)[5], {
    covered: true,
    reason: 'building',
  });
});

test('planFamilies：同族已有活塔即覆盖（唯一性），未勾选家族不参与规划', () => {
  const towers = [{ id: '1', bid: 53006, st: 3, btime: 1000 }];
  const plan = planFamilies(towers, [5, 7], {});
  assert.deepEqual(plan[5], { covered: true, reason: 'alive' }); // 粮已有塔
  assert.deepEqual(plan[7], { covered: false, reason: 'none' }); // 金无塔 → 该建
  assert.equal(plan[1], undefined); // 油没勾选，不出现在结论里
});

test('planFamilies：在飞建造（账本未撤回）也算覆盖，撤回后塔消失才补建', () => {
  const ledger = { 7: { family: 7, marchId: 'm1', recalledAt: 0 } };
  const building = planFamilies([], [7], ledger);
  assert.deepEqual(building[7], { covered: true, reason: 'building' });

  // 撤回后账本清掉（recallPass 的落账动作），1031 里也没有塔 → 下一拍补建
  const afterRecall = planFamilies([], [7], {});
  assert.deepEqual(afterRecall[7], { covered: false, reason: 'none' });
});

test('planFamilies：寿命将尽的塔仍算覆盖（服务器一族一座，不提前补建），塔从活表消失才补建', () => {
  // 实证 2026-11-12：旧塔剩余 <600s 时抢跑派第二单被拒 build_122094「该建筑只能建造1个」，
  // 故覆盖判定不看剩余寿命：塔还在（哪怕只剩 1s）就不派；到期消失后才是补建时机
  const expiring = [{ id: '1', bid: 53006, st: 3, btime: 1000 }];
  assert.deepEqual(planFamilies(expiring, [5], {})[5], {
    covered: true,
    reason: 'alive',
  });
  // 塔到期从 1031 消失（活表空）且无在飞账本 → 补建
  assert.deepEqual(planFamilies([], [5], {})[5], { covered: false, reason: 'none' });
});

test('planFamilies：施工中(st=2)的塔同样占住家族名额，不重复发 1033', () => {
  const towers = [{ id: '9', bid: 51006, st: 2, btime: 5000 }];
  const plan = planFamilies(towers, [7], {});
  assert.deepEqual(plan[7], { covered: true, reason: 'alive' });
});

// ── 本轮修复回归：R1/R2/R3 与账本/寿命（BL-1/2/3/4 · MA-1）──────────────
test('isFreeField（R2 家图轴）：只认无主普通田；他人机械田/遗迹田/有主田/异族田/任何联盟领地田一律否', () => {
  const mk = (itemId, over) =>
    Object.assign(
      { pointType: 4, r: { itemId, ownerId: '0', aid: '0', allianceAreaOwner: 0 } },
      over || {},
    );
  // 金家族(7) 落点组 floor(itemId/100)=1 → 106 命中
  assert.equal(isFreeField(mk(106), 7), true);
  // 他人机械田 pointType=24（R2 排除）
  assert.equal(isFreeField({ pointType: 24, r: { itemId: 106, ownerId: '0' } }, 7), false);
  // 有主普通田 ownerId≠0（R2 排除）
  assert.equal(
    isFreeField(mk(106, { r: { itemId: 106, ownerId: '5', aid: '0', allianceAreaOwner: 0 } }), 7),
    false,
  );
  // 异族田（油 itemId 506 组=5）对金家族不匹配
  assert.equal(isFreeField(mk(506), 7), false);
  // 家图轴下任何 allianceAreaOwner>0（含本盟）都排除——家图建塔实证全为无主无归属田
  assert.equal(
    isFreeField(
      mk(106, { r: { itemId: 106, ownerId: '0', aid: '0', allianceAreaOwner: 400917391 } }),
      7,
    ),
    false,
  );
});

// KVK 轴（⑦，报文实证 dashcam-rec-20261230T135058：kvk_info_053「只能在联盟领地范围操作」）：
// 田必须落本盟领地（allianceAreaOwner===myAid），家族匹配走 RESOURCE 表轴（KVK 行 id 段 12xx/13xx，
// floor(id/100) 组码轴失配）；metaOf 注入替身保持纯函数离线可测。
test('isFreeField（R2 KVK 轴）：本盟领地内无主田才可建；他盟田/中立田/未入盟/异族表轴不匹配一律否', () => {
  const MY = 400917391;
  // KVK 粮田行 1304（表轴 family=5 由 metaOf 替身给出，离线无 RESOURCE 表）
  const mkKvk = (areaOwner, itemId, over) =>
    Object.assign(
      { pointType: 4, r: { itemId, ownerId: '0', aid: '0', allianceAreaOwner: areaOwner } },
      over || {},
    );
  const meta5 = () => ({ family: 5, level: 4 });
  assert.equal(isFreeField(mkKvk(MY, 1304), 5, { myAid: MY, metaOf: meta5 }), true);
  // 中立区（area=0）：KVK 服务器必拒 kvk_info_053 → 谓词先行排除
  assert.equal(isFreeField(mkKvk(0, 1304), 5, { myAid: MY, metaOf: meta5 }), false);
  // 他盟领地田
  assert.equal(isFreeField(mkKvk(400630625, 1304), 5, { myAid: MY, metaOf: meta5 }), false);
  // 未入盟 fail-closed（myAid=0 不得匹配 area=0 的田）
  assert.equal(isFreeField(mkKvk(0, 1304), 5, { myAid: 0, metaOf: meta5 }), false);
  // 表轴家族不匹配（同点问金家族）
  assert.equal(isFreeField(mkKvk(MY, 1304), 7, { myAid: MY, metaOf: meta5 }), false);
  // RESOURCE 表查不到行（metaOf 回 null）→ fail-closed
  assert.equal(isFreeField(mkKvk(MY, 1304), 5, { myAid: MY, metaOf: () => null }), false);
});

// rankCandidates/surveyCenters 随 901 普查选地一起下线（选地改 906 服务端搜索，见 core/map.searchPoint + core/resource.js）；
// R3「等级最高优先」现由 searchBuildPoint 逐级降序在运行时实现（依赖 net/map，非纯函数），不再单测。

test('shouldDropLedgerEntry（BL-4 未认领超时）：已撤回即时清；未认领超时判清；已认领交活表另判', () => {
  const to = 15 * 60 * 1000;
  assert.equal(shouldDropLedgerEntry(null, 0, to), false);
  assert.equal(
    shouldDropLedgerEntry({ recalledAt: 1, towerId: 't1', dispatchedAt: 0 }, 1e9, to),
    true,
  );
  // 未认领且已超时 → 清
  assert.equal(shouldDropLedgerEntry({ towerId: '', dispatchedAt: 1000 }, 1000 + to, to), true);
  // 未认领但仍在窗口内 → 留
  assert.equal(
    shouldDropLedgerEntry({ towerId: '', dispatchedAt: 1000 }, 1000 + to - 1, to),
    false,
  );
  // 已认领（towerId 非空）→ 本函数不动，交 reconcile 按活表判
  assert.equal(shouldDropLedgerEntry({ towerId: 't9', dispatchedAt: 0 }, 1e9, to), false);
});

test('remainingLifeSec（MA-1 非负化）：查不到寿命/btime 回 null；到期负值压 0；正常正值原样', () => {
  const life8 = () => 8000;
  assert.equal(remainingLifeSec({ bid: 53006, btime: 0 }, 100, life8), null); // 无 btime
  assert.equal(
    remainingLifeSec({ bid: 53006, btime: 1000 }, 100, () => 0),
    null,
  ); // 寿命查不到
  assert.equal(remainingLifeSec({ bid: 53006, btime: 1000 }, 2000, life8), 7000); // 1000+8000-2000
  assert.equal(remainingLifeSec({ bid: 53006, btime: 1000 }, 10000, life8), 0); // -1000 压 0（到期后择时按下限尽快复查）
});

// ── 本轮修复回归：904 撤回「行军已不存在」终结判据（出秘境后 5s 刷屏病灶）──────────────
// 实证 dashcam-rec-20261115T200249-异能秘境-我是队长：建造单兵在秘境期间已 state=4 到家（游戏侧自动遣返、无 904），
// 跨会话账本仍留条目，出秘境后对已不存在的 march 重发 904 被服务器 code=3 + world_130517「march is null」拒。
test('isMarchGoneRet：code=3 + world_130517「march is null」才判终结；其余拒因/未发出/成功一律非终结', () => {
  // 旧 JSON 通道：拒因裸串落 data（实证 904 resp {s:3, d:"world_130517,<marchId>"}）
  assert.equal(
    isMarchGoneRet({ code: 3, data: 'world_130517,4931130432799498249', reason: null }),
    true,
  );
  // PBV2 通道：拒因多语言 key 落 reason，同样识别
  assert.equal(isMarchGoneRet({ code: 3, data: null, reason: 'world_130517,m1' }), true);
  // code=3 但其它拒因 → 非终结（双重锚定保守判定，保留账本退避重试）
  assert.equal(isMarchGoneRet({ code: 3, data: 'world_999999,m1', reason: null }), false);
  // 其它 code（成功/未发出/业务拒）→ 非终结，即便携 march-is-null 键也不跨 code 误判
  assert.equal(isMarchGoneRet({ code: 0, data: '{}' }), false);
  assert.equal(isMarchGoneRet({ code: -1, data: null }), false); // CODE_NOT_SENT 未发出
  assert.equal(isMarchGoneRet({ code: 5, data: 'world_130517,m1' }), false);
  assert.equal(isMarchGoneRet(null), false);
});

// ── 20261230 UID 11981629951662 实录回归：僵尸条目挡串行名额 + 施工期 1034 废包 ─────────────
// ① 23:36:48 关窗取消打进已达单兵（code=3 world_130517）→ 旧口径退避重打、条目挂到 15min BL-4 超时，
//    期间 family=1(石油)/16(雷神) 每 60s defer 一次；② 22:53→23:15 同一在飞塔每 60s 读一次 1034（整段工期废包）。
test('mech-build 取消路含「march gone 即摘账」、账本含「派单没长塔」提前摘账、派单按族轮转', () => {
  const src = fs.readFileSync(
    new URL('../../extension/src/feats/player/auto-farm/mech-build.js', import.meta.url),
    'utf8',
  );
  // 取消路：904 终结判据必须与 recallPass 同口径（放在退避分支之前）
  const cancelFn = src.match(/async function cancelAllBuilds\([\s\S]*?\n}\n/);
  assert.ok(cancelFn, 'cancelAllBuilds 在场');
  assert.ok(
    /if \(done\.sent && job\.key != null && isMarchGoneRet\(done\.ret\)\)/.test(cancelFn[0]),
    '取消路须先判 march gone 终结',
  );
  assert.ok(
    cancelFn[0].indexOf('isMarchGoneRet(done.ret)') <
      cancelFn[0].indexOf('cancelRejectStreak[job.family] = tries'),
    '终结判据必须在退避记账之前',
  );
  // reconcileLedger：派单没长塔 → 不等 BL-4 15min
  const recFn = src.match(/function reconcileLedger\(serverSec\)[\s\S]*?\n}\n/);
  assert.ok(recFn, 'reconcileLedger 收 serverSec');
  assert.ok(recFn[0].includes('isUnclaimedBuildGone('), '账本校正须含「没长塔」提前摘账');
  assert.ok(
    src.includes('arrive: Number(mi.marchArrive) || 0'),
    '账本须落单兵到达时刻（gatherStartTime 实证恒 0）',
  );
  // 派单轮转：单拍 1 发时不能让 FAMILIES 首族永久霸占名额
  assert.ok(src.includes('FAMILIES[(dispatchCursor + i) % FAMILIES.length]'));
  assert.ok(src.includes('dispatchCursor = (FAMILIES.indexOf(f) + 1) % FAMILIES.length'));
});

// ── 2027-01-01 UID 11981629951662 实录回归（关窗 + 手动撤回 + 过期点三段实证）──────────────────
// ① 21:23:14 手动撤回后引擎毫不知情，账本挡串行名额到 21:25:51（≈2.5min 空转）→ 856 活表查无即摘账；
// ② 停用路对已到家行军盲打 904 → world_130517「march is null」toast 刷屏 → 发包前先复核 856；
// ③ 21:28:05 派出一枚 21:27:37 就已过期的池点 → common_159995 param error，整族被 10min 冷却锁到 21:38。
test('mech-build 856 活表复核 + KVK 点寿命闸 + 159995 短罚：手动撤回即时摘账、不发废包', () => {
  const src = fs.readFileSync(
    new URL('../../extension/src/feats/player/auto-farm/mech-build.js', import.meta.url),
    'utf8',
  );

  // ① 856 探针：读不到 ≠ 0 条行军，且每拍只取一发
  const liveFn = src.match(/async function liveMarchIds\(\)[\s\S]*?\n}\n/);
  assert.ok(liveFn, 'liveMarchIds 在场');
  assert.ok(liveFn[0].includes('march.list({ probe: true })'), '856 必须走 probe 口径');
  assert.ok(liveFn[0].includes('if (!r || !r.ok) return null'), '856 读不到不得当成 0 条行军');
  assert.ok(liveFn[0].includes('passMarchFetched'), '每拍复用同一份 856 快照');

  // ② 账本校正：856 查无 + 条目已过最小年龄 → 立刻摘账（不等「到达+120s 宽限」与更权威的下一份 1031）
  const recFn = src.match(/async function reconcileLedger\(serverSec\)[\s\S]*?\n}\n/);
  assert.ok(recFn, 'reconcileLedger 仍收 serverSec（且已是 async）');
  assert.ok(recFn[0].includes('liveMarchIds()'), '账本校正须查 856 活表');
  assert.ok(
    recFn[0].includes('MARCH_GONE_MIN_AGE_MS'),
    '「856 查无」须叠条目年龄，免误摘刚发出的行军',
  );
  assert.ok(recFn[0].includes('isUnclaimedBuildGone('), '原「没长塔」判据不得被新判据顶掉');

  // ③ 发 904 前先复核 856：撤回路与取消路都必须先查再发（world_130517 的 toast 从源头消失）
  const recallFn = src.match(/function recallPass\(serverSec\)[\s\S]*?\n}\n/);
  assert.ok(recallFn, 'recallPass 在场');
  const recallLive = recallFn[0].indexOf('liveMarchIds()');
  const recallSend = recallFn[0].indexOf('march.recall(one.marchId)');
  assert.ok(recallLive >= 0 && recallSend > recallLive, '撤回路须先 856 复核再发 904');
  const cancelFn = src.match(/async function cancelAllBuilds\([\s\S]*?\n}\n/);
  const cancelLive = cancelFn[0].indexOf('liveMarchIds()');
  const cancelSend = cancelFn[0].indexOf('await cancelOneBuild(job)');
  assert.ok(cancelLive >= 0 && cancelSend > cancelLive, '取消路须先 856 复核再发 904/1032');
  assert.ok(
    cancelFn[0].includes('cancel skipped (march gone from 856, drop ledger)'),
    '取消路查无行军 → 摘账并记明确日志',
  );

  // ④ KVK 池点寿命闸：入池按 r.expireTime 留余命，取点时再复检已过期（30min 池 TTL ≫ 田寿命）
  const feedFn = src.match(/function feedKvkPool\(points, myAid, home\)[\s\S]*?\n}\n/);
  assert.ok(feedFn, 'feedKvkPool 在场');
  assert.ok(feedFn[0].includes('r.expireTime'), '入池须读 901 的 r.expireTime');
  assert.ok(feedFn[0].includes('KVK_POINT_MIN_REMAIN_SEC'), '入池须留最短余命');
  assert.ok(feedFn[0].includes('expireAt: exp'), '池条目须带 expireAt 供取点复检');
  const popFn = src.match(/async function kvkPopCandidate\(family\)[\s\S]*?\n}\n/);
  assert.ok(popFn, 'kvkPopCandidate 在场');
  assert.ok(popFn[0].includes('c.expireAt'), '取点须复检田寿命');
  assert.ok(
    popFn[0].indexOf('c.expireAt') < popFn[0].indexOf('await kvk.pass('),
    '寿命闸须在 1463 连通检查之前（省掉一个必废点的 1463）',
  );

  // ⑤ common_159995 (param error)：只短黑该点 + 短冷却该族，绝不按 10min 族冷却罚整族、不动 rejectStreak
  assert.ok(src.includes("const PARAM_ERROR_REJECT_KEY = 'common_159995';"));
  const paramBranch = src.match(
    /if \(raw\.indexOf\(PARAM_ERROR_REJECT_KEY\) >= 0\) \{[\s\S]*?\n {12}\}/,
  );
  assert.ok(paramBranch, 'param error 分支在场');
  assert.ok(paramBranch[0].includes('cfg.paramBlacklistMs'), 'param error 须短黑该点');
  assert.ok(paramBranch[0].includes('cfg.paramCooldownMs'), 'param error 须短冷却该族');
  assert.ok(!paramBranch[0].includes('rejectStreak'), 'param error 不得计入 rejectStreak');
  assert.ok(
    !paramBranch[0].includes('cfg.familyCooldownMs'),
    'param error 不得按 10min 族冷却处置',
  );
  assert.ok(
    src.indexOf('if (raw.indexOf(PARAM_ERROR_REJECT_KEY) >= 0)') <
      src.indexOf('familyCooldown[family] = Date.now() + cfg.familyCooldownMs'),
    'param error 分支须先于常规长冷却分支返回',
  );
  // 锚点置脏（kvk_info_053）仍按常规路径处理，别被新分支吞掉
  assert.ok(src.includes('if (raw.indexOf(KVK_TERRITORY_REJECT_KEY) >= 0) {'));
});

// ── 2027-01-01 21:50 实录回归：连续「派出→手动撤回」后落点越走越远 ───────────────────────────────
// 实测（901 应答逐窗点数）：近窗 (715,455) 当时本盟内无主雷神田 22 个，其中 (692,454)/(693,453)/(694,454)
// 距主城 12~14 格；旧口径每族只留 kvkPoolWant=2、且点被 shift() 消耗，两次撤回就耗光该窗，扫窗队列前进到
// (715,385)，落点被逼到 (691,349)（约 103 格外）。
// 现行口径：①窗内合格点一次全收 ②池是「取走不删」的时间窗缓存（TTL 10min），撤回只放占位、点留原位，
// 下一拍仍是同一个最近点（用户原话：暂时撤回办别的事，回来还想要原来那个近点）③派前 901 复验保鲜。
test('mech-build KVK 池：窗内全收 + 取走不删 + 派前 901 复验（撤回后仍选回同一个最近点）', () => {
  const src = fs.readFileSync(
    new URL('../../extension/src/feats/player/auto-farm/mech-build.js', import.meta.url),
    'utf8',
  );
  assert.ok(src.includes('kvkPoolKeep: 20'), '候选池保留条数须远大于 2');
  assert.ok(!src.includes('cfg.kvkPoolWant'), '旧「每族只留 2 个」的水位闸必须消失');
  assert.ok(src.includes('kvkPoolTtlMs: 1000 * 60 * 10'), '池条目 TTL 取 10 分钟');
  assert.ok(
    /slice\(0, cfg\.kvkPoolKeep\)/.test(src.match(/function feedKvkPool[\s\S]*?\n}\n/)[0]),
    '入池只按 keep 截尾，不再按 2 截断',
  );

  // ② 取点不删：命中后原样留在池里（撤回后还能选回它）；只有确认失效才出池
  const popFn = src.match(/async function kvkPopCandidate\(family\)[\s\S]*?\n}\n/);
  assert.ok(popFn, 'kvkPopCandidate 在场');
  assert.ok(!popFn[0].includes('pool.shift('), '取点不得再从池里删除（撤回后要能选回同一个点）');
  assert.ok(
    /if \(kvk && kvk\.claims\.claimed\(c\.x, c\.y\)\) \{\s*\n\s*i\+\+;/.test(popFn[0]),
    '在途占位只跳过、不删（行军回城放开后点还在）',
  );
  assert.ok(popFn[0].includes('pool.splice(i, 1)'), '确认失效才出池');
  // ③ 派前复验：901 只按窗读 → 用 anchorCell 反算窗心，读不到不许判死
  assert.ok(popFn[0].includes('await verifyKvkPoint(c, family)'), '取点须先 901 复验');
  assert.ok(
    popFn[0].indexOf('verifyKvkPoint(c, family)') < popFn[0].indexOf('await kvk.pass('),
    '复验须在 1463 之前（省掉一个必废点的 1463）',
  );
  const vfFn = src.match(/async function verifyKvkPoint\(c, family\)[\s\S]*?\n}\n/);
  assert.ok(vfFn, 'verifyKvkPoint 在场');
  assert.ok(vfFn[0].includes('anchorCell(c.x, c.y, KVK_SCAN_W, KVK_SCAN_H)'), '按格点反算窗心');
  assert.ok(vfFn[0].includes('if (!res.ok) return null'), '901 读不到 ≠ 点无效（本拍让路）');
  assert.ok(vfFn[0].includes('isFreeField(p, family'), '复验须走同一套地权谓词');
  assert.ok(vfFn[0].includes('r.expireTime'), '复验须刷新余寿');
  assert.ok(vfFn[0].includes('return false'), '点了没了/被占/余寿不足 → 确认失效');
  // 撤回路径只放占位，不再「回池」塞点
  const rlFn = src.match(/function releaseAbortedClaim\(e\)[\s\S]*?\n}\n/);
  assert.ok(rlFn, 'releaseAbortedClaim 在场');
  assert.ok(
    rlFn[0].includes('kvk.claims.releaseOwned'),
    '中止须放开在途占位（mt=25 不在宿主回收链里）',
  );
  assert.ok(!src.includes('pool.push({'), '不得再有「回池」补丁');
  const recFn = src.match(/async function reconcileLedger\(serverSec\)[\s\S]*?\n}\n/);
  assert.equal(
    (recFn[0].match(/releaseAbortedClaim\(/g) || []).length,
    2,
    '账本校正：行军消失 + 没长塔两条路径都要放占位',
  );
  const cancelFn = src.match(/async function cancelAllBuilds\([\s\S]*?\n}\n/);
  assert.equal(
    (cancelFn[0].match(/releaseAbortedClaim\(/g) || []).length,
    2,
    '取消路：856 查无 / 904 揭穿两条路径都要放占位',
  );
  // 账本须落落点元数据：复验要拿 itemId 比对，寿命闸要拿 expireAt
  assert.ok(src.includes('itemId: pt.itemId | 0'));
  assert.ok(src.includes('level: pt.level | 0'));
  assert.ok(src.includes('expireAt: pt.expireAt | 0'));
});
