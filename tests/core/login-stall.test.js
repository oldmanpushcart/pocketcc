// 页面级登录停滞兜底：判据必须「已登录不刷、登录模式不刷、用户在操作不刷」，
// 因为误刷会打断战斗/挂机与正在扫码的手动登录（2026-12-31 更新后卡登录页事故的兜底通道）。
import { test } from 'node:test';
import assert from 'node:assert/strict';

/** 一个用例一份 DOM/存储桩，避免跨用例互相污染。 */
function installDomEnv(opt) {
  const o = opt || {};
  /** @type {Map<string, Function>} 已注册的 DOM 事件处理器 */
  const listeners = new Map();
  let reloads = 0;
  globalThis.window = {
    location: {
      reload() {
        reloads++;
      },
    },
  };
  globalThis.document = {
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
  };
  globalThis.sessionStorage = {
    getItem() {
      return o.loginMode ? '1' : null;
    },
    setItem() {},
    removeItem() {},
  };
  return {
    listeners,
    reloads: () => reloads,
  };
}

test('纯判据：已登录 / 登录模式 / 最近有操作 / 未到阈值都不刷新', async () => {
  const mod = await import('../../extension/src/core/login-stall.js?case=pure');
  const base = { now: mod.LOGIN_STALL_GRACE_MS + 1000, since: 0, lastInputAt: 0 };
  assert.equal(mod.shouldReloadOnLoginStall({ ...base, loginMode: false, loggedIn: true }), false);
  assert.equal(mod.shouldReloadOnLoginStall({ ...base, loginMode: true, loggedIn: false }), false);
  assert.equal(
    mod.shouldReloadOnLoginStall({
      ...base,
      lastInputAt: base.now - 1000,
      loginMode: false,
      loggedIn: false,
    }),
    false,
  );
  assert.equal(
    mod.shouldReloadOnLoginStall({
      now: mod.LOGIN_STALL_GRACE_MS - 1,
      since: 0,
      lastInputAt: 0,
      loginMode: false,
      loggedIn: false,
    }),
    false,
  );
  assert.equal(mod.shouldReloadOnLoginStall({ ...base, loginMode: false, loggedIn: false }), true);
});

test('装配：未登录停留超阈值后刷新一次并重新计时', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 0 });
  const env = installDomEnv();
  const mod = await import('../../extension/src/core/login-stall.js?case=tick');
  const handle = mod.installLoginStallWatchdog({ loggedIn: () => false });
  assert.ok(handle);
  t.mock.timers.tick(mod.LOGIN_STALL_GRACE_MS - mod.LOGIN_STALL_TICK_MS);
  assert.equal(env.reloads(), 0);
  t.mock.timers.tick(mod.LOGIN_STALL_TICK_MS);
  assert.equal(env.reloads(), 1);
  // 刷新后重新计时：再过一个阈值才会再刷（不会同一时刻连刷）
  t.mock.timers.tick(mod.LOGIN_STALL_TICK_MS);
  assert.equal(env.reloads(), 1);
  t.mock.timers.tick(mod.LOGIN_STALL_GRACE_MS);
  assert.equal(env.reloads(), 2);
  handle.stop();
});

test('装配：用户交互后推迟，交互停止满保护窗才刷新', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 0 });
  const env = installDomEnv();
  const mod = await import('../../extension/src/core/login-stall.js?case=input');
  const handle = mod.installLoginStallWatchdog({ loggedIn: () => false });
  const onPointerDown = env.listeners.get('pointerdown');
  assert.ok(onPointerDown, '必须注册交互监听');
  // 一直操作到超过阈值：不应刷新
  for (let i = 0; i < 40; i++) {
    t.mock.timers.tick(mod.LOGIN_STALL_TICK_MS);
    onPointerDown();
  }
  assert.equal(env.reloads(), 0);
  // 停手满保护窗 + 停留超阈值 → 刷新
  t.mock.timers.tick(mod.LOGIN_STALL_GRACE_MS);
  assert.equal(env.reloads(), 1);
  handle.stop();
});

test('装配：登录模式不刷新，登录确认后自停', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 0 });
  const env = installDomEnv({ loginMode: true });
  const mod = await import('../../extension/src/core/login-stall.js?case=mode');
  const handle = mod.installLoginStallWatchdog({ loggedIn: () => false });
  t.mock.timers.tick(mod.LOGIN_STALL_GRACE_MS * 3);
  assert.equal(env.reloads(), 0, '登录模式是用户主动停在扫码页，不得刷新');
  handle.stop();

  const env2 = installDomEnv();
  const mod2 = await import('../../extension/src/core/login-stall.js?case=logged');
  let logged = false;
  const h2 = mod2.installLoginStallWatchdog({ loggedIn: () => logged });
  t.mock.timers.tick(mod2.LOGIN_STALL_GRACE_MS - mod2.LOGIN_STALL_TICK_MS);
  logged = true;
  t.mock.timers.tick(mod2.LOGIN_STALL_TICK_MS * 4);
  assert.equal(env2.reloads(), 0, '登录确认后不得再刷新');
  h2.stop();
});
