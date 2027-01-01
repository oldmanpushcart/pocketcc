// 自动下田「补员」面板契约单测：v5 起补员下沉为 core/battle.js 的默认口径，行级开关取消。
// 派兵侧（闸读原样投影、载荷换补位投影）由 tests/feats/battle-autofill-callsites.test.js 静态守护，
// 补位选种由 tests/core/battle-refill.test.js 行为覆盖，本文件只管面板/存储形状。
// 说明：feat 模块 import 链会触到浏览器全局（reactor 等），故先最小桩化 window/document/chrome 并 unref 定时器。
import { test } from 'node:test';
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

const { reactor } = await import('../../extension/src/core/reactor.js');
await import('../../extension/src/feats/player/auto-farm/index.js');

/** @returns {object} autoFarm feat 描述符 */
function getSpec() {
  return reactor.list().find((s) => s.id === 'autoFarm');
}

/** @returns {object} rules 字段描述符（dynlist 复杂档） */
function rulesField() {
  return getSpec().fields.find((f) => f.key === 'rules');
}

test('rules 表单：v5 起不再有行级「补员」勾选（补员是全场景默认口径）', () => {
  const keys = rulesField().form.map((x) => x.key);
  assert.equal(keys.includes('fillLower'), false, '补员已下沉为默认口径，不应再有行级开关');
  assert.equal(keys.includes('skill'), true, '技能装载位仍按行可选');
});

test('摘要徽标：只剩「技」药丸，历史数据里的 fillLower 不再生成「补」徽标', () => {
  const summary = rulesField().summary;
  const base = { preset: 5, families: [7], kinds: ['tower'] };
  assert.deepEqual(summary({ ...base, skill: true }).badge, ['技']);
  assert.deepEqual(summary({ ...base, skill: false }).badge, []);
  // 旧档残留字段不得再影响展示
  assert.deepEqual(summary({ ...base, skill: false, fillLower: true }).badge, []);
});

test('新行默认：只带 skill=false，不再写 fillLower', () => {
  const row = rulesField().newRule({ rules: [{ preset: 5 }] });
  assert.equal(row.skill, false);
  assert.equal('fillLower' in row, false);
});

test('配置 v5 迁移：删掉行内 fillLower，既有 skill 与行序不动', () => {
  const spec = getSpec();
  assert.equal(spec.version, 5);
  const migrated = spec.migrate(
    {
      rules: [
        { preset: 5, families: [7], kinds: ['tower', 'normal'], skill: true, fillLower: true },
        { preset: 9, families: [1], kinds: ['tower'], skill: false, fillLower: false },
      ],
    },
    4,
  );
  assert.deepEqual(
    migrated.rules.map((r) => [r.preset, r.skill, 'fillLower' in r]),
    [
      [5, true, false],
      [9, false, false],
    ],
  );
});
