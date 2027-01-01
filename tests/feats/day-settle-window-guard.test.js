// 「日界结算窗」纪律的源码闸（口径见 core/day-window.js）。
//
// 事故：2027-01-01 英雄大满贯漏领——日界刚过，旧快照/旧推送仍说「今日配额耗尽」，
//   feat 据此落 claimed 日戳，整天漏领。约定（对所有日额度类 feat 一致）：
//   1) 判日只认 gameData.nextDailyResetTs 推出的游戏日界，不跟本机日历日走；
//   2) 日界后 90s 内到手的「已领满/已兑满/被拒」一律不作数，睡到窗末重判；
//   3) 睡到日界的缓冲必须盖住结算窗（>= DAY_SETTLE_SEC）；
//   4) 当日归属锚在**发起请求**的时刻，回执跨日不得记到新日。
// 本文件只做静态源码闸：防止后续改动把已修的链回退。行为断言在各 feat 自己的单测里。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const featsRoot = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../extension/src/feats',
);

function read(rel) {
  return readFileSync(path.join(featsRoot, rel), 'utf8');
}

/** 已接入结算窗闸门的日额度链（窗内一律「不作数、睡到窗末再判」） */
const SETTLE_GATED = [
  'activity/aureole-gift/index.js',
  'activity/domain-treasure-gift/index.js',
  'activity/floatcar/index.js',
  'activity/mask-dance/index.js',
  'activity/bargain-shop/index.js',
  'player/decoration-free-gift/index.js',
  'player/limited-time-offer/index.js',
  'player/monthly-card/ad-rewards.js',
  'player/monthly-card/gift.js',
  'player/vip-daily-gift/index.js',
  'player/daily-deal/index.js',
  'player/sandbox-drill/index.js',
  'cq26/train/index.js',
];

/** 睡到日界的缓冲常量：必须由 DAY_SETTLE_SEC 推导 */
const BOUNDARY_BUFFERS = {
  'activity/aureole-gift/index.js': 'RESET_SETTLE_MS',
  'activity/domain-treasure-gift/index.js': 'RESET_SETTLE_MS',
  'activity/mask-dance/index.js': 'DAY_SETTLE_MS',
  'activity/bargain-shop/index.js': 'EXCHANGE_DAY_BUFFER_MS',
  'player/decoration-free-gift/index.js': 'WEEK_ANCHOR_BUFFER_MS',
  'player/limited-time-offer/index.js': 'DAILY_ANCHOR_BUFFER_MS',
  'player/monthly-card/ad-rewards.js': 'DAY_ROLL_BUFFER_MS',
  'player/monthly-card/gift.js': 'DAY_SETTLE_PAD_SEC',
  'player/daily-deal/index.js': 'DAILY_ANCHOR_BUFFER_MS',
};

test('结算窗纪律：日额度链都从 core/day-window.js 取口径，不自己抄一份时钟', () => {
  const files = SETTLE_GATED.concat(['activity/aureole-slot/index.js']); // 后者按日界换新影子集
  for (const rel of files) {
    assert.match(
      read(rel),
      /from '\.\.\/\.\.\/\.\.\/core\/day-window\.js'/,
      `${rel} 必须从 core/day-window.js 取日界口径`,
    );
  }
});

test('结算窗纪律：会落「今日已解决」日戳的链必须有窗内闸门', () => {
  for (const rel of SETTLE_GATED) {
    assert.match(
      read(rel),
      /msUntilSettled\(|inSettleWindow\(/,
      `${rel} 必须用结算窗判据（窗内的「已领满/被拒」不作数）`,
    );
  }
});

test('结算窗纪律：睡到日界的缓冲都由 DAY_SETTLE_SEC 推导，不短于结算窗', () => {
  for (const [rel, name] of Object.entries(BOUNDARY_BUFFERS)) {
    const src = read(rel);
    const m = src.match(new RegExp('const ' + name + ' = ([^;]+);'));
    assert.ok(m, `${rel} 缺少日界缓冲常量 ${name}`);
    assert.match(
      m[1],
      /DAY_SETTLE_SEC/,
      `${rel} 的 ${name} 必须由 DAY_SETTLE_SEC 推导（禁止写死小于结算窗的缓冲）`,
    );
  }
});

test('结算窗纪律：aureole-slot 影子集跨日换新（活过 0 点的机器不继承昨日已抽/拉黑）', () => {
  const src = read('activity/aureole-slot/index.js');
  assert.match(src, /function rollShadowDay\(\)/, '必须有跨日换新函数');
  assert.match(
    src,
    /function doScan\(\) \{[\s\S]{0,60}?rollShadowDay\(\);/,
    'doScan 每轮先跨日换新',
  );
  assert.match(src, /drawn\.clear\(\)[\s\S]{0,80}rejected\.clear\(\)/, '换日清空 drawn/rejected');
});

test('结算窗纪律：floatcar 日额熔断归属日取游戏日界，窗内不落熔断', () => {
  const src = read('activity/floatcar/index.js');
  assert.match(src, /export function capDayKeyOf\(/, '归属日必须可单测');
  assert.match(
    src,
    /inSettleWindow\(sec, dayStart\)[\s\S]{0,200}msUntilSettled\(sec, dayStart\)/,
    '窗内不落熔断，返回窗末重试',
  );
});

test('结算窗纪律：mask-dance 日消费镜像按游戏日界归属，窗内只认本地镜像', () => {
  const src = read('activity/mask-dance/index.js');
  assert.match(src, /function gameDayKey\(/, '日键取游戏日界');
  assert.match(src, /function settleLeftMs\(/, '须有结算窗剩余判据');
  assert.match(
    src,
    /if \(settleLeftMs\(\) > 0\) return mirrored;/,
    '窗内不把旧 danceRec 当今日权威',
  );
  assert.match(src, /day: mirrorDay/, '落盘归属日与内存镜像同源');
  assert.match(src, /var reqDay = mirrorDay;/, '领取归属日锚在发起时刻');
});

test('结算窗纪律：请求跨日不记账（回执按发起时刻的日归）', () => {
  assert.match(
    read('activity/mask-dance/index.js'),
    /if \(reqDay !== mirrorDay\)/,
    'mask-dance 跨日回执不入新日账',
  );
  assert.match(
    read('activity/bargain-shop/index.js'),
    /var reqDay = currentServerDayKey\(\);/,
    'bargain-shop 860 日键锚在发起时刻',
  );
  assert.match(
    read('activity/floatcar/index.js'),
    /var reqSec = Number\(gameData\.serverTime\(\)\) \|\| 0;/,
    'floatcar 902 日键锚在发起时刻',
  );
});
