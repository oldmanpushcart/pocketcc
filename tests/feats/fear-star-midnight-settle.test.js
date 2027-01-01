// 惧星集结 · 满额态跨 0 点的醒来择时（真机事故 2026-12-31 00:00）：
//   旧口径「睡向下个 0 点」正好在 00:00:00.000 醒来，随即发的那笔 1026 读到服务器尚未滚完的昨日计数
//   （实录：00:00:00.001 发起，00:00:00.377 回 thorSearchNum=10/10；00:00:04 前后服务器才日切），
//   把「今日已满」锁进内存并睡 6h，面板一整天显示「剩余 0 次」，直到刷新页面重发 1026 才好。
// 新口径：复检点后移到「0 点 + 结算余量」，且 0 点后的结算窗口内满额只当未确认、短间隔复检。
import { test, after } from 'node:test';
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
after(() => {
  globalThis.setInterval = realSetInterval;
});

const { capSleepDelay } = await import('../../extension/src/feats/player/fear-star-rally/index.js');

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
/** 满额态窗口外的大睡封顶（与 feat 内 dailyCapSleepMaxMs 同值） */
const SLEEP_MAX = 6 * HOUR;
/** 0 点后的结算余量（与 feat 内 midnightSettleMs 同值） */
const SETTLE = 30 * SEC;
/** 0 点后满额复检间隔（与 feat 内 capSettleRecheckMs 同值） */
const RECHECK = 30 * SEC;

/** 本地墙钟时刻 → epoch 毫秒（按本地日历展开，跨时区跑测试也成立） */
function localAt(day, hour, minute, second, ms) {
  return new Date(2026, 11, day, hour, minute, second, ms || 0).getTime();
}

test('惧星满额：0 点整醒来不再直接大睡，结算窗口内短复检', () => {
  assert.equal(
    capSleepDelay(localAt(31, 0, 0, 0, 0)),
    RECHECK,
    '00:00:00 应短复检，不得锁成今日满额',
  );
  assert.equal(capSleepDelay(localAt(31, 0, 0, 0, 500)), RECHECK);
  assert.equal(capSleepDelay(localAt(31, 0, 9, 59)), RECHECK, '结算窗口内仍短复检');
});

test('惧星满额：结算窗口结束后才睡向下个 0 点（封顶 6h）', () => {
  assert.equal(capSleepDelay(localAt(31, 0, 10, 1)), SLEEP_MAX);
  assert.equal(capSleepDelay(localAt(31, 12, 0, 0)), SLEEP_MAX);
});

test('惧星满额：临近 0 点时复检点落在 0 点之后的结算余量上', () => {
  assert.equal(capSleepDelay(localAt(31, 23, 59, 0)), 1 * MIN + SETTLE);
  assert.equal(capSleepDelay(localAt(31, 23, 59, 50)), 10 * SEC + SETTLE);
});
