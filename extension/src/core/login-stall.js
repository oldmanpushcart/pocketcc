// 登录停滞兜底（页面级）：不依赖 cc 场景名，也不依赖任何游戏模块符号。
//
// 背景：停在登录页自动重试已有两条通道，但覆盖面有洞——
//   1) core/session.js 的启动看门狗要求场景语义恰为 Login/Launch；游戏更新把登录场景改名、
//      或时间窗口错位，它就不判；
//   2) 活性监视只在 LOGIN_SUCCESS 后启动，且带 5 分钟 3 次的刷新限流。
// 实证（2026-12-31）：玩家当日正常游戏，客户端更新后停在登录页且不再刷新——启动看门狗没起来。
// 本模块是最后一道兜底：只看「是否已登录（LOGIN_SUCCESS 或 DataCenter UID）」「是否登录模式」
// 「用户是否在操作」「停留时长」，任一判据都不碰游戏侧符号，所以游戏怎么改版它都还活着。
// 已登录永不动作（战斗/主城挂机不受影响）；登录模式（pcc_login=1）是用户主动停在扫码页，同样不动作。
// 判定通过后整页刷新，页面重启即重新计时，形成每 GRACE_MS 一次的重试节奏（与启动看门狗同语义）。
import { createLog } from './log.js';
import { LOGIN_MODE_KEY } from './constants.js';

/** @type {ReturnType<createLog>} 沿自动重连域 tag，运行日志翻译口径不变 */
const log = createLog('RECONNECT');

/** @type {number} 未登录停留阈值（毫秒）：比启动看门狗的 90s 更晚，正常情况下轮不到它收口 */
export const LOGIN_STALL_GRACE_MS = 120 * 1000;

/** @type {number} 用户交互保护窗（毫秒）：最近有操作就不打断（可能正在扫码/输验证码） */
export const LOGIN_STALL_IDLE_MS = 30 * 1000;

/** @type {number} 巡检节奏（毫秒）：只做 O(1) 判据，不抢主线程 */
export const LOGIN_STALL_TICK_MS = 5 * 1000;

/** @type {number|null} 巡检定时器；null=未安装/已停止（幂等守卫） */
let timer = null;

/**
 * 纯判据：当前是否应刷新整页。
 * @param {{now:number, since:number, lastInputAt:number, loginMode:boolean, loggedIn:boolean}} s 现场快照
 * @returns {boolean} 是否刷新
 */
export function shouldReloadOnLoginStall(s) {
  if (!s || s.loggedIn) return false;
  if (s.loginMode) return false;
  if (s.now - s.lastInputAt < LOGIN_STALL_IDLE_MS) return false;
  return s.now - s.since >= LOGIN_STALL_GRACE_MS;
}

/**
 * 本标签是否登录模式（pcc_login=1 写入的会话标记）：登录模式就是停在扫码页等人操作，不得刷新。
 * @returns {boolean}
 */
function isLoginMode() {
  try {
    return sessionStorage.getItem(LOGIN_MODE_KEY) === '1';
  } catch (e) {
    return false;
  }
}

/** 停止巡检（登录已确认或测试收尾） */
export function stopLoginStallWatchdog() {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}

/**
 * 安装页面级登录停滞兜底（幂等）。
 * @param {{loggedIn:function():boolean, reload?:function():void}} [deps]
 *   loggedIn 必填：已登录判据（LOGIN_SUCCESS 或 DataCenter UID 非空）；
 *   reload 可选：测试替换刷新动作。
 * @returns {{stop:function():void}|null} 句柄；非页面环境或已安装时返回 null
 */
export function installLoginStallWatchdog(deps) {
  if (timer) return null;
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const d = deps || {};
  if (typeof d.loggedIn !== 'function') return null;
  const loggedIn = d.loggedIn;
  const reload = typeof d.reload === 'function' ? d.reload : () => window.location.reload();

  let since = Date.now();
  let lastInputAt = 0;
  const markInput = () => {
    lastInputAt = Date.now();
  };
  try {
    // 捕获阶段 + passive：只记时刻，不干预页面自己的手势/键盘处理
    for (const type of ['pointerdown', 'keydown', 'touchstart']) {
      document.addEventListener(type, markInput, { passive: true, capture: true });
    }
  } catch (e) {
    // DOM 不可用：退化为只按停留时长判，不会因此不动作
  }

  timer = setInterval(() => {
    const now = Date.now();
    if (loggedIn()) {
      log.info('login stall fallback: login confirmed, watchdog stopped');
      stopLoginStallWatchdog();
      return;
    }
    if (isLoginMode()) {
      // 登录模式：等用户扫码，不计停滞
      since = now;
      return;
    }
    const hit = shouldReloadOnLoginStall({
      now: now,
      since: since,
      lastInputAt: lastInputAt,
      loginMode: false,
      loggedIn: false,
    });
    if (!hit) return;
    log.info(
      'login stall fallback: no login for %ds and user idle, reloading page to retry',
      Math.round((now - since) / 1000),
    );
    since = now;
    reload();
  }, LOGIN_STALL_TICK_MS);

  return { stop: stopLoginStallWatchdog };
}
