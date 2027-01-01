// 折叠头摘要实时回写契约（实证：勾选段内开关后摘要仍显示旧「开/关」，须刷页才更新——
// 摘要在 buildFieldsHTML 一次性渲染，refreshFieldVisibility 的 change 委托/刷新一拍须把它按当前 cfg 重算）。
// 折叠头标题（fd.secTitle）同律：标题文本随配置变（如「采集（派兵，8 轮 × 安全期）」↔「采集（派兵）」），
//   同样靠 data-sectitle 标记就地回写。
// 零 DOM 库：最小桩化 window/document/chrome 后动态 import（同 field-types.test.js 范式）。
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

const { configs } = await import('../../../extension/src/core/registry.js');
const { reactor } = await import('../../../extension/src/core/reactor.js');
const { buildFieldsHTML } = await import('../../../extension/src/core/ui/fields.js');
const { refreshFieldVisibility } = await import('../../../extension/src/core/ui/panel.js');

const FIELDS = [
  {
    key: 'on',
    type: 'checkbox',
    label: '开关',
    section: '测试段',
    secCollapsible: true,
    secCollapsed: true,
    secSummary: (c) => (c && c.on ? '开' : '关'),
    secTitle: (c) => (c && c.on ? '测试段（开）' : '测试段'),
  },
];
configs['ft-sum'] = { on: true };
reactor.register({
  id: 'ft-sum',
  label: '摘要回写桩',
  storageKey: 'pocketcc.ft-sum.config',
  defaults: { on: true },
  fields: FIELDS,
});

/** 只支持摘要/标题选择器的假 root（refreshFieldVisibility 对空集合段是 no-op） */
function fakeRoot(sumEls, titleEls) {
  return {
    querySelectorAll: (sel) => {
      if (sel === '[data-secsum]') return sumEls || [];
      if (sel === '[data-sectitle]') return titleEls || [];
      return [];
    },
  };
}

test('buildFieldsHTML：声明 secSummary 的折叠头渲染带 data-secsum/data-secsumfid 的摘要 span', () => {
  const html = buildFieldsHTML('ft-sum', { fields: FIELDS });
  assert.match(
    html,
    /<span class="pc-fsecsum" data-secsum="测试段" data-secsumfid="ft-sum">开<\/span>/,
  );
});

test('refreshFieldVisibility：cfg 翻转后摘要就地回写；未知 fid 静默跳过', () => {
  const el = { dataset: { secsum: '测试段', secsumfid: 'ft-sum' }, textContent: '开' };
  const root = fakeRoot([el]);
  configs['ft-sum'] = { on: false };
  refreshFieldVisibility(root);
  assert.equal(el.textContent, '关', '取消勾选后摘要应立即变「关」');
  configs['ft-sum'] = { on: true };
  refreshFieldVisibility(root);
  assert.equal(el.textContent, '开', '重新勾选应立即变「开」');
  const orphan = { dataset: { secsum: '无', secsumfid: 'nope' }, textContent: '原' };
  refreshFieldVisibility(fakeRoot([orphan]));
  assert.equal(orphan.textContent, '原');
});

test('buildFieldsHTML：声明 secTitle 的折叠头标题带 data-sectitle 标记，未声明则输出与旧版逐字节一致', () => {
  assert.match(
    buildFieldsHTML('ft-sum', { fields: FIELDS }),
    /<span data-sectitle="测试段" data-sectitlefid="ft-sum">测试段（开）<\/span>/,
  );
  const plain = [
    { key: 'on', type: 'checkbox', label: '开关', section: '静标题段', secCollapsible: true },
  ];
  const html = buildFieldsHTML('ft-sum', { fields: plain });
  assert.ok(html.includes('<span>静标题段</span>'), '未声明 secTitle 不得多出任何标记属性');
  assert.ok(!html.includes('data-sectitle'));
});

test('refreshFieldVisibility：cfg 翻转后折叠头标题就地回写；未知/无 secTitle 时保持原文案', () => {
  const el = {
    dataset: { sectitle: '测试段', sectitlefid: 'ft-sum' },
    textContent: '测试段（开）',
  };
  configs['ft-sum'] = { on: false };
  refreshFieldVisibility(fakeRoot([], [el]));
  assert.equal(el.textContent, '测试段', '关闭后标题切回不带后缀的写法');
  configs['ft-sum'] = { on: true };
  refreshFieldVisibility(fakeRoot([], [el]));
  assert.equal(el.textContent, '测试段（开）');
  const orphan = { dataset: { sectitle: '无', sectitlefid: 'nope' }, textContent: '原' };
  refreshFieldVisibility(fakeRoot([], [orphan]));
  assert.equal(orphan.textContent, '原');
});
