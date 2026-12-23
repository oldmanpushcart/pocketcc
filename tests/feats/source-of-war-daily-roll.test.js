// 战争之源 · 攻打「今日」行跨日刷新与 21924 每日重置推送回归单测（事故：0 点驻留面板「今日已打」整夜显昨日旧账）。
// 覆盖：
//   1) formatToday 读路径跳日归零（0 点驻留/停手跨日即收敛）且 dailyStateLoaded 闸门在前（未读回不改写/落盘）；
//   2) loadDaily 盘上同日采用/旧日归零；
//   3) 21924（每日重置/登录全量快照）：跨日用服务器 attackCount 作今日起点、同日只抬不降（手动攻打同占额度）、
//      未读回/已停不写盘、收到即推 UI_REFRESH；
//   4) 源码闸：formatToday 先判 loaded 再 roll；start 订阅 21924。
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.window = globalThis.window || {
  addEventListener() {},
  removeEventListener() {},
  location: { href: '' },
};

const { AttackFlow } = await import('../../extension/src/feats/player/source-of-war/attack.js');
const { PUSH_SOW_DAY_RESET } =
  await import('../../extension/src/feats/player/source-of-war/constants.js');
const { storage } = await import('../../extension/src/core/storage.js');
const { bus, EVT } = await import('../../extension/src/core/bus.js');
const { todayStr } = await import('../../extension/src/core/util.js');

const attackPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../extension/src/feats/player/source-of-war/attack.js',
);

const DAILY_KEY = 'sourceOfWar.daily';

let writes;
let disk;
let refreshes;
let offRefresh;
const origGet = storage.data.get;
const origSet = storage.data.set;

beforeEach(() => {
  writes = [];
  disk = null;
  refreshes = 0;
  storage.data.get = async () => disk;
  storage.data.set = async (k, v) => {
    writes.push({ k, v: { ...v } });
    disk = { ...v };
  };
  offRefresh = bus.on(EVT.UI_REFRESH, () => {
    refreshes++;
  });
});

afterEach(() => {
  if (offRefresh) offRefresh();
  storage.data.get = origGet;
  storage.data.set = origSet;
});

function makeFlow(aliveFlag = true) {
  return new AttackFlow({
    getNet: () => null,
    getData: () => null,
    getPresets: () => [],
    alive: () => aliveFlag,
  });
}

test('未读回盘前 formatToday 显占位符且不改写/不落盘', () => {
  const flow = makeFlow();
  assert.equal(flow.formatToday(), '—');
  assert.deepEqual(flow.dailyState, { date: '', count: 0 });
  assert.equal(writes.length, 0);
});

test('跨日读取：formatToday 读路径归零并落盘（0 点驻留面板不显昨日旧账）', () => {
  const today = todayStr();
  const flow = makeFlow();
  flow.dailyStateLoaded = true;
  flow.dailyState = { date: '1999-01-01', count: 5 };
  assert.equal(flow.formatToday(), '已打 0/5');
  assert.deepEqual(flow.dailyState, { date: today, count: 0 });
  assert.deepEqual(writes, [{ k: DAILY_KEY, v: { date: today, count: 0 } }]);
  assert.equal(flow.quotaLeft(), 5);
});

test('同日读取：formatToday 返回原计数且不落盘', () => {
  const today = todayStr();
  const flow = makeFlow();
  flow.dailyStateLoaded = true;
  flow.dailyState = { date: today, count: 3 };
  assert.equal(flow.formatToday(), '已打 3/5');
  assert.deepEqual(flow.dailyState, { date: today, count: 3 });
  assert.equal(writes.length, 0);
  assert.equal(flow.quotaLeft(), 2);
});

test('loadDaily：盘上同日计数采用，旧日计数归零', async () => {
  const today = todayStr();
  disk = { date: today, count: 2 };
  const same = makeFlow();
  await same.loadDaily();
  assert.equal(same.dailyStateLoaded, true);
  assert.equal(same.formatToday(), '已打 2/5');

  disk = { date: '1999-01-01', count: 5 };
  const stale = makeFlow();
  await stale.loadDaily();
  assert.equal(stale.dailyStateLoaded, true);
  assert.equal(stale.formatToday(), '已打 0/5');
  assert.equal(writes.length, 0, 'loadDaily 自身不写盘');
});

test('21924 跨日推送：以服务器 attackCount 为今日起点并推面板刷新', () => {
  const today = todayStr();
  const flow = makeFlow();
  flow.dailyStateLoaded = true;
  flow.dailyState = { date: '1999-01-01', count: 5 };
  flow.onSowDayReset({ data: { attackCount: 2 } });
  assert.deepEqual(flow.dailyState, { date: today, count: 2 });
  assert.deepEqual(writes, [{ k: DAILY_KEY, v: { date: today, count: 2 } }]);
  assert.equal(refreshes, 1);
});

test('21924 跨日且载荷缺 attackCount 归零；attackCount 超上限夹到 5', () => {
  const today = todayStr();
  const flow = makeFlow();
  flow.dailyStateLoaded = true;
  flow.dailyState = { date: '1999-01-01', count: 5 };
  flow.onSowDayReset({ data: {} });
  assert.deepEqual(flow.dailyState, { date: today, count: 0 });
  assert.equal(writes.length, 1);

  flow.dailyState = { date: '1999-01-01', count: 5 };
  flow.onSowDayReset({ data: { attackCount: 9 } });
  assert.deepEqual(flow.dailyState, { date: today, count: 5 });
  assert.equal(flow.dailyState.count, 5);
});

test('21924 同日推送：服务器计数更高才抬升，较低不回写脚本已记次数', () => {
  const today = todayStr();
  const flow = makeFlow();
  flow.dailyStateLoaded = true;
  flow.dailyState = { date: today, count: 1 };

  flow.onSowDayReset({ data: { attackCount: 3 } });
  assert.equal(flow.dailyState.count, 3);
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0], { k: DAILY_KEY, v: { date: today, count: 3 } });

  flow.onSowDayReset({ data: { attackCount: 1 } });
  assert.equal(flow.dailyState.count, 3, '同日较低服务器计数不得把本地已记次数往回写');
  assert.equal(writes.length, 1);
  assert.equal(refreshes, 2, '未变更也推面板刷新');
});

test('21924 未读回盘时不改内存态（只推刷新）', () => {
  const flow = makeFlow();
  flow.onSowDayReset({ data: { attackCount: 3 } });
  assert.deepEqual(flow.dailyState, { date: '', count: 0 });
  assert.equal(writes.length, 0);
  assert.equal(refreshes, 1);
});

test('21924 功能已停（alive=false）时完全忽略：不写盘不推刷新', () => {
  const flow = makeFlow(false);
  flow.dailyStateLoaded = true;
  flow.dailyState = { date: '1999-01-01', count: 5 };
  flow.onSowDayReset({ data: { attackCount: 0 } });
  assert.deepEqual(flow.dailyState, { date: '1999-01-01', count: 5 });
  assert.equal(writes.length, 0);
  assert.equal(refreshes, 0);
});

test('源码闸：formatToday 先判 dailyStateLoaded 再读路径归零；start 订阅 21924', () => {
  const src = readFileSync(attackPath, 'utf8');
  const m = src.match(/formatToday\(\) \{[\s\S]*?\n {2}\}/);
  assert.ok(m, 'formatToday 实现缺失');
  const loadedAt = m[0].indexOf('dailyStateLoaded');
  const rollAt = m[0].indexOf('rollDailyIfNeeded()');
  assert.ok(rollAt >= 0, 'formatToday 必须调 rollDailyIfNeeded()（读路径懒式归零）');
  assert.ok(
    loadedAt >= 0 && loadedAt < rollAt,
    'dailyStateLoaded 守卫必须在 roll 之前（未读回盘时不得改写日期/落盘）',
  );
  assert.match(
    src,
    /ctx\.on\.push\(\s*PUSH_SOW_DAY_RESET\s*,\s*this\.onSowDayReset\s*,?\s*\)/,
    'start 必须订阅 PUSH_SOW_DAY_RESET（21924）每日重置推送',
  );
  assert.equal(PUSH_SOW_DAY_RESET, 21924);
});
