// day-window：游戏日日界结算窗的公共口径单测（纯时钟换算，不碰游戏态）。
// 事故锚点：2027-01-01 英雄大满贯漏领——日界刚过 267ms，旧快照/旧推送把「今日配额耗尽」写在日戳上。
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  DAY_SECONDS,
  DAY_SETTLE_SEC,
  dayStartOf,
  settleAtSec,
  inSettleWindow,
  msUntilSettled,
  serverSecToLocalMs,
  authoritySinceMs,
} from '../../extension/src/core/day-window.js';

const NEXT_RESET = 1797004800; // 2027-01-01 00:00:00 UTC+8 之后的下一日界
const DAY_START = NEXT_RESET - DAY_SECONDS;

test('口径常量：一日 86400 秒，结算窗 90 秒', () => {
  assert.equal(DAY_SECONDS, 86400);
  assert.equal(DAY_SETTLE_SEC, 90);
  assert.equal(NEXT_RESET - DAY_SECONDS, DAY_START);
});

test('dayStartOf：由下一日界反推 0 点；不可用回 0', () => {
  assert.equal(dayStartOf(NEXT_RESET), DAY_START);
  assert.equal(dayStartOf(0), 0);
  assert.equal(dayStartOf(undefined), 0);
  assert.equal(dayStartOf(-1), 0);
});

test('settleAtSec：日界 + 90s；日界不可用回 0', () => {
  assert.equal(settleAtSec(DAY_START), DAY_START + 90);
  assert.equal(settleAtSec(0), 0);
});

test('inSettleWindow：日界整秒与窗内为真，窗末整点起为假', () => {
  assert.equal(inSettleWindow(DAY_START, DAY_START), true);
  assert.equal(inSettleWindow(DAY_START + 89, DAY_START), true);
  assert.equal(inSettleWindow(DAY_START + 90, DAY_START), false, '窗末整秒已出窗');
  assert.equal(inSettleWindow(DAY_START + 300, DAY_START), false);
  assert.equal(inSettleWindow(DAY_START + 5, 0), false, '日界不可用时不判窗内');
});

test('msUntilSettled：窗内为剩余毫秒，出窗为 0；日界不可用为 0', () => {
  assert.equal(msUntilSettled(DAY_START, DAY_START), 90000);
  assert.equal(msUntilSettled(DAY_START + 5, DAY_START), 85000);
  assert.equal(msUntilSettled(DAY_START + 90, DAY_START), 0);
  assert.equal(msUntilSettled(DAY_START + 5000, DAY_START), 0);
  assert.equal(msUntilSettled(DAY_START + 5, 0), 0);
  assert.equal(
    msUntilSettled(0, DAY_START),
    90000,
    '服务器钟不明时按窗内返回整窗，与 inSettleWindow 对齐',
  );
});

test('serverSecToLocalMs：相对位移换算，不吃本机与服务端的绝对偏差', () => {
  const nowSec = DAY_START + 10;
  const before = Date.now();
  const ms = serverSecToLocalMs(DAY_START + 90, nowSec);
  const after = Date.now();
  assert.ok(
    ms >= before + 80000 && ms <= after + 80005,
    '80s 后的服务器秒映射到约 80s 后的本机毫秒',
  );
  assert.equal(serverSecToLocalMs(0, nowSec), Infinity, '目标缺失一律「证据都不够新」');
  assert.equal(serverSecToLocalMs(DAY_START + 90, 0), Infinity);
});

test('authoritySinceMs：当日权威证据最早取数时刻；日界不可用为 Infinity', () => {
  const nowSec = DAY_START + 10;
  const before = Date.now();
  const since = authoritySinceMs(DAY_START, nowSec);
  const after = Date.now();
  assert.ok(since >= before + 80000 && since <= after + 80005);
  assert.equal(authoritySinceMs(0, nowSec), Infinity, '日界不可用时宁可不判，也不误锁一天');
});
