/**
 * day-window — 游戏日「日界结算窗」的公共口径（纯时钟换算，不读任何游戏符号）
 *
 * 事故背景（2027-01-01 英雄大满贯漏领，dashcam 实证）：
 *   服务器日界刚过的瞬间，activity-hub 里仍是上一日的数据
 *   （260824012 的 extra.diamondBuyCountMap={0:0}，来自日界前发出的 841）；
 *   而真正的日界配额重置推送 10912（count=1）在 267ms 后才到。
 *   feat 在这一瞬时用旧快照判「今日配额已耗尽」并落下 claimed=true 的日戳，
 *   随后到达的正确推送被日戳短路，整天漏领——这就是「0 点数据没及时更新」的根因。
 *
 * 口径：日界后 DAY_SETTLE_SEC 秒内是「结算窗」，窗内到手的活动数据一律不可信
 *   （服务端的日切配额刷新与推送都还没落定）。只有取数时刻 >= 日界 + DAY_SETTLE_SEC
 *   的证据才能作为「当日权威」下结论；窗内一律按「未知」处理，短重试探证。
 *
 * 日界来源：本模块**不自行推算日界**——游戏日界带 UTC 偏移（GAME_DAY_RESET_OFFSET），
 *   一律由调用方传 gameData.nextDailyResetTs(now) 的结果进来，避免在这里再抄一份偏移。
 *
 * 跨时钟换算：服务端秒与浏览器 Date.now() 有秒级偏差（实测服务器钟比本机快约 1.6s），
 *   因此统一用「相对位移」把服务器秒映射到本机毫秒，不用绝对基准，避免把本机误差算进判据。
 */

/** @type {number} 一日秒数 */
export const DAY_SECONDS = 86400;

/** @type {number} 日界结算窗（秒）：日界后这么久内到手的数据不作数 */
export const DAY_SETTLE_SEC = 90;

/**
 * 由「下一个日界」反推当前所在游戏日的 0 点（服务器秒）。
 * @param {number} nextResetSec 下一日界（gameData.nextDailyResetTs 的结果）
 * @returns {number} 日界秒；入参不可用返回 0
 */
export function dayStartOf(nextResetSec) {
  var next = Number(nextResetSec) || 0;
  return next > 0 ? next - DAY_SECONDS : 0;
}

/**
 * 本日结算窗结束时刻（服务器秒）：>= 该时刻到手的数据才算当日权威。
 * @param {number} dayStart 本日日界（服务器秒）
 * @returns {number} 结算窗结束秒；入参不可用返回 0
 */
export function settleAtSec(dayStart) {
  var start = Number(dayStart) || 0;
  return start > 0 ? start + DAY_SETTLE_SEC : 0;
}

/**
 * 是否仍在日界结算窗内（窗内数据不可信，不能据此下"今日已兑/次数用完"这类结论）。
 * @param {number} nowSec 当前服务器秒
 * @param {number} dayStart 本日日界（服务器秒）
 * @returns {boolean}
 */
export function inSettleWindow(nowSec, dayStart) {
  var settled = settleAtSec(dayStart);
  if (!settled) return false;
  return (Number(nowSec) || 0) < settled;
}

/**
 * 距结算窗结束还有多少毫秒（已过窗返回 0）。
 * 服务器钟不可用（nowSec<=0）时按「仍在窗内」返回整窗时长，与 inSettleWindow 的判据对齐：
 * 时钟不明时应当短试探证，而不是当成已出窗放开结论。
 * @param {number} nowSec 当前服务器秒
 * @param {number} dayStart 本日日界（服务器秒）
 * @returns {number}
 */
export function msUntilSettled(nowSec, dayStart) {
  var settled = settleAtSec(dayStart);
  if (!settled) return 0;
  var now = Number(nowSec) || 0;
  if (now <= 0) return DAY_SETTLE_SEC * 1000;
  var left = (settled - now) * 1000;
  return left > 0 ? left : 0;
}

/**
 * 把一个服务器秒换算成「本机 Date.now() 基」的毫秒，用于和 activity-hub 记录的取数时刻比较。
 * 以调用时刻的实时钟为锚点做相对位移，抵消服务端/本机时钟偏差。
 * @param {number} serverSec 目标服务器秒
 * @param {number} nowSec 同一时刻读到的当前服务器秒
 * @returns {number} 本机毫秒；入参不可用时返回 Infinity（即「任何证据都不够新」）
 */
export function serverSecToLocalMs(serverSec, nowSec) {
  var target = Number(serverSec) || 0;
  var now = Number(nowSec) || 0;
  if (!target || !now) return Infinity;
  return Date.now() + (target - now) * 1000;
}

/**
 * 当日权威证据的最早取数时刻（本机毫秒）：hub 某字段的取数时刻 >= 该值才可当结论用。
 * 日界不可用时返回 Infinity（一律按「证据不足」处理，宁可不判也不误锁一天）。
 * @param {number} dayStart 本日日界（服务器秒）
 * @param {number} nowSec 当前服务器秒
 * @returns {number} 本机毫秒或 Infinity
 */
export function authoritySinceMs(dayStart, nowSec) {
  var settled = settleAtSec(dayStart);
  if (!settled) return Infinity;
  return serverSecToLocalMs(settled, nowSec);
}
