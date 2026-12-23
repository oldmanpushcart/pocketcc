// auto-login 登录模式下的 QQ code 捕获回归（真机实证 2026-12-24）：
// 登录模式(pcc_login=1)首次 QQ 登录成功后，网页重开走免密回放时 ServerList 卡 99% 弹 pubilc904，
// 根因是 LOGIN_MODE 提前 return 挡在 `if (param.code)` 之前，新鲜的 QQ code 从未写入 app_webgameqqCode。
// 纪律：LOGIN_MODE 只跳过「回放缓存 token」，不能跳过「存下新鲜 code」。
import { test } from 'node:test';
import assert from 'node:assert/strict';

/**
 * 构造无浏览器环境下的最小全局桩；window.location.search 决定 auto-login 的 LOGIN_MODE。
 * @param {{search?: string}} [opt]
 * @returns {{localStore: object, core: object}}
 */
function installEnv(opt) {
  const o = opt || {};
  const store = new Map();
  const localStore = {
    get(k) {
      const raw = store.get('topwar_' + k);
      return raw === undefined ? undefined : JSON.parse(raw);
    },
    set(k, v) {
      store.set('topwar_' + k, JSON.stringify(v));
    },
    del(k) {
      store.delete('topwar_' + k);
    },
  };
  const core = {
    saveServerToken() {},
    setServerListParam() {},
    setLoginParam() {},
    canUserLogout() {
      return false;
    },
    userLogout() {},
  };
  const search = o.search || '';
  globalThis.window = {
    location: { search, href: 'https://warh5.rivergame.net/webgame/index.html' + search },
    addEventListener() {},
    confirm() {
      return false;
    },
  };
  globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.localStorage = { length: 0, key: () => null };
  globalThis.CryptoJS = {
    enc: {
      Base64: { parse: (t) => Buffer.from(t, 'base64') },
      Utf8: { stringify: (buf) => buf.toString('utf8') },
    },
  };
  globalThis.__require = (name) =>
    ({ PlatformCore: { instance: core }, LocalStorageUtils: localStore })[name] || null;
  return { localStore, core };
}

test('登录模式：新鲜 param.code 存入 app_webgameqqCode，且不回放缓存 token', async () => {
  const env = installEnv({ search: '?pcc_login=1' });
  env.localStore.set('app_serverToken', 'cached-token-must-not-replay');
  const mod = await import('../../extension/src/core/auto-login.js?case=login');
  mod.installAutoLogin();
  const code = JSON.stringify({ access_token: 'at', openid: 'oid', ret: 0 });
  const param = { code, platform: 'webgameqq' };
  env.core.setServerListParam(param);
  assert.equal(env.localStore.get('app_webgameqqCode'), code);
  assert.equal(param.token, undefined, '登录模式不得用缓存 token 覆写');
  assert.equal(param.platform, 'webgameqq');
});

test('正常标签回放：webgameqq token 自动补上缓存的 app_webgameqqCode', async () => {
  const env = installEnv({ search: '' });
  const token = Buffer.from('30201,webgameqq,acct,issued', 'utf8').toString('base64');
  const code = JSON.stringify({ access_token: 'at', openid: 'oid', ret: 0 });
  env.localStore.set('app_webgameqqCode', code);
  env.localStore.set('app_serverToken', token);
  const mod = await import('../../extension/src/core/auto-login.js?case=replay');
  mod.installAutoLogin();
  const param = {};
  env.core.setServerListParam(param);
  assert.equal(param.token, token);
  assert.equal(param.platform, 'webgameqq');
  assert.equal(param.code, code);
});
