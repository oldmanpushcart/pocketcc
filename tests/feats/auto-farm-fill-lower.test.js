// 自动下田「补员」（fillLower）面板契约单测：字段形状、摘要徽标、新行默认、v3→v4 迁移。
// 派兵侧（strictBranch 投影只换载荷、闸仍读原样 plan）由 tests/feats/battle-autofill-callsites.test.js
// 静态守护，补位选种由 tests/core/battle-refill.test.js 行为覆盖，本文件只管面板/存储形状。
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

test('rules 表单：补员是独立勾选行，文案口径「同军种 + 不高于预设等级」', () => {
  const f2 = rulesField().form.find((x) => x.key === 'fillLower');
  assert.ok(f2, '表单缺 fillLower 字段');
  assert.equal(f2.kind, 'check');
  assert.equal(f2.label, '补员');
  assert.match(f2.text, /同军种/);
  assert.match(f2.text, /不高于预设等级/);
  // title 要写清「不跨军种」「不回写预设」两条执行口径，避免被当成游戏内的一键补兵
  assert.match(f2.title, /同军种/);
  assert.match(f2.title, /留空/);
  assert.match(f2.title, /不回写预设/);
});

test('摘要徽标：技 / 补 各自独立药丸，按开关出现且顺序固定', () => {
  const summary = rulesField().summary;
  const base = { preset: 5, families: [7], kinds: ['tower'] };
  assert.deepEqual(summary({ ...base, skill: true, fillLower: true }).badge, ['技', '补']);
  assert.deepEqual(summary({ ...base, skill: false, fillLower: true }).badge, ['补']);
  assert.deepEqual(summary({ ...base, skill: true, fillLower: false }).badge, ['技']);
  assert.deepEqual(summary({ ...base, skill: false, fillLower: false }).badge, []);
});

test('新行默认：补员关（与技能位同口径，配好再手动开）', () => {
  const row = rulesField().newRule({ rules: [{ preset: 5 }] });
  assert.equal(row.fillLower, false);
  assert.equal(row.skill, false);
});

test('配置 v4 迁移：v3 行补 fillLower=false，既有 skill 与行序不动', () => {
  const spec = getSpec();
  assert.equal(spec.version, 4);
  const migrated = spec.migrate(
    {
      rules: [
        { preset: 5, families: [7], kinds: ['tower', 'normal'], skill: true },
        { preset: 9, families: [1], kinds: ['tower'], skill: false },
      ],
    },
    3,
  );
  assert.deepEqual(
    migrated.rules.map((r) => [r.preset, r.skill, r.fillLower]),
    [
      [5, true, false],
      [9, false, false],
    ],
  );
});
