// 面板「今日」状态行读路径判日守卫（离线源码闸，同 auto-hunt-daily-roll 口径）。
// 动机：feat 的日账/日切归零只挂在调度主干上，0 点驻留面板（或停拍/额度用尽时）无人走主干，
//   状态行若纯读内存会整夜显昨日旧账。约定：
//   1) 状态行取值函数必须读前踢一次跳日归零；
//   2) 「已读回盘」闸门（dailyStateLoaded / dailyLoaded / day.loaded）必须在 roll/persist 之前——
//      未读回盘时不得改写日期或落盘（alliance-rally formatToday 曾踩过 skip-save 误报）；
//   3) CQ26 两处 rolloverState 只在 cq26IsOpen() 之后调用（同拍幂等，关闭态不触碰）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const featsRoot = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../extension/src/feats',
);

function readFeat(rel) {
  return readFileSync(path.join(featsRoot, rel), 'utf8');
}

/** 取模块顶层函数实现体（闭合花括号在行首）。 */
function fnBody(src, name) {
  const re = new RegExp('function ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n\\}');
  const m = src.match(re);
  assert.ok(m, `function ${name} 实现缺失`);
  return m[0];
}

test('alliance-rally formatToday：先判 dailyStateLoaded 再 rollDateIfNeeded', () => {
  const body = fnBody(readFeat('alliance/alliance-rally/index.js'), 'formatToday');
  const loadedAt = body.indexOf('dailyStateLoaded');
  const rollAt = body.indexOf('rollDateIfNeeded()');
  assert.ok(rollAt >= 0, 'formatToday 必须调 rollDateIfNeeded()（读路径懒式归零）');
  assert.ok(
    loadedAt >= 0 && loadedAt < rollAt,
    'dailyStateLoaded 守卫必须在 roll 之前（未读回盘时不得改写日期/落盘）',
  );
});

test('player-like formatToday：先判 dailyLoaded 再 rollDateIfNeeded', () => {
  const body = fnBody(readFeat('player/player-like/index.js'), 'formatToday');
  const loadedAt = body.indexOf('dailyLoaded');
  const rollAt = body.indexOf('rollDateIfNeeded()');
  assert.ok(rollAt >= 0, 'formatToday 必须调 rollDateIfNeeded()（读路径懒式归零）');
  assert.ok(
    loadedAt >= 0 && loadedAt < rollAt,
    'dailyLoaded 守卫必须在 roll 之前（未读回盘时不得改写日期/落盘）',
  );
});

test('radar-task todayText：day.loaded 闸门在 ensureDay 之前，radarToday 字段改走 todayText', () => {
  const src = readFeat('player/radar-task/index.js');
  const body = fnBody(src, 'todayText');
  const loadedAt = body.indexOf('day.loaded');
  const ensureAt = body.indexOf('ensureDay()');
  assert.ok(ensureAt >= 0, 'todayText 必须调 ensureDay()（读路径懒式归零）');
  assert.ok(
    loadedAt >= 0 && loadedAt < ensureAt,
    'day.loaded 闸门必须在 ensureDay() 之前（ensureDay 跨日会落盘，未读回不得写）',
  );
  assert.match(
    src,
    /key: 'radarToday',[\s\S]*?get: todayText,/,
    'radarToday 字段 getter 必须走 todayText（不能再走纯读 day.claimed）',
  );
});

test('cq26 wl-beast todayText：cq26IsOpen 闸门在 rolloverState 之前，_today 字段改走 todayText', () => {
  const src = readFeat('cq26/wl-beast/index.js');
  const body = fnBody(src, 'todayText');
  const gateAt = body.indexOf('cq26IsOpen()');
  const rollAt = body.indexOf('rolloverState(nowSec)');
  assert.ok(rollAt >= 0, 'todayText 必须调 rolloverState(nowSec)（读路径懒式归零）');
  assert.ok(
    gateAt >= 0 && gateAt < rollAt,
    'cq26IsOpen 闸门必须在 rolloverState 之前（关闭态不触碰）',
  );
  assert.match(
    src,
    /key: '_today',[\s\S]*?get: todayText,/,
    '_today 字段 getter 必须走 todayText（跨 0 点驻留面板清掉昨日 doneSet）',
  );
});

test('cq26 feast giftStatusText：cq26IsOpen 闸门在 rolloverState 之前', () => {
  const src = readFeat('cq26/feast/index.js');
  const body = fnBody(src, 'giftStatusText');
  const gateAt = body.indexOf('cq26IsOpen()');
  const rollAt = body.indexOf('rolloverState(nowSec)');
  assert.ok(rollAt >= 0, 'giftStatusText 必须调 rolloverState(nowSec)（读路径懒式归零）');
  assert.ok(
    gateAt >= 0 && gateAt < rollAt,
    'cq26IsOpen 闸门必须在 rolloverState 之前（关闭态不触碰）',
  );
  assert.match(src, /key: '_feastGift',[\s\S]*?get: giftStatusText,/);
});
