// quickRepair 自动治疗（244 降级 / 205·218 降级合成）+ 状态栏与折叠面板单测。
// 覆盖：schema v6 自动治疗矩阵联动、244 应答解析、可合兵规格筛选、stepAutoHeal 闸门/抑制/统计、
//   runMergeForArm 205 偶数切片与 218 同仓逐对/回写、descriptor 状态栏五项名称与顺序、日账读数、折叠摘要。
import { test } from 'node:test';
import assert from 'node:assert/strict';

// ── 浏览器全局最小桩（模块加载期需要，函数体不触碰）─────────────────────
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

const {
  defaultConfig,
  defaultAutoHealMap,
  normalize,
  normalizeAutoHealMap,
  applyAutoHealCell,
  autoHealMode,
  autoHealArms,
  autoHealSummary,
  migrateConfig,
} = await import('../../extension/src/core/repair/model/schema.js');
const { goldLedger, AUTO_HEAL_KEY } = await import('../../extension/src/core/repair/index.js');
const {
  parseDownInfos,
  selectMergeSpecIds,
  stepAutoHeal,
  runMergeForArm,
  autoHealStatus,
  autoHealRuntime,
  autoHealBlockedLabel,
  AUTO_HEAL_SUPPRESS_MS,
} = await import('../../extension/src/core/repair/auto-heal.js');
const { army, gameData } = await import('../../extension/src/core/game-api.js');
const { netApi } = await import('../../extension/src/core/net.js');
const { storage } = await import('../../extension/src/core/storage.js');
const { reactor } = await import('../../extension/src/core/reactor.js');
await import('../../extension/src/feats/battle/quick-repair/index.js');

const tick = () => new Promise((r) => setTimeout(r, 0));
const fastSignal = {
  aborted: false,
  addEventListener(ev, fn) {
    if (ev === 'abort') fn();
  },
  removeEventListener() {},
};

function fakeLog() {
  const lines = [];
  const take =
    (lvl) =>
    (...args) =>
      lines.push([lvl, ...args]);
  return { lines, info: take('info'), warn: take('warn'), debug: take('debug') };
}

async function withPatches(patches, fn) {
  const restores = [];
  for (const [target, key, value] of patches) {
    restores.push([target, key, target[key]]);
    target[key] = value;
  }
  try {
    return await fn();
  } finally {
    for (let i = restores.length - 1; i >= 0; i--) {
      const [target, key, value] = restores[i];
      target[key] = value;
    }
  }
}

// ─────────────────────────── schema v6 ───────────────────────────
test('schema v6：默认自动治疗全 0；normalize 只产出合法联动组合 (0,0)/(1,1)/(2,1)', () => {
  assert.deepEqual(defaultConfig().autoHealMatrix, {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
    6: 0,
  });
  assert.deepEqual(normalizeAutoHealMap(null), defaultAutoHealMap());
  assert.deepEqual(normalizeAutoHealMap({ 1: 2, 2: 0 }), {
    1: 2,
    2: 1,
    3: 0,
    4: 0,
    5: 0,
    6: 0,
  });
  assert.deepEqual(normalizeAutoHealMap({ 3: 0, 4: 1 }), {
    1: 0,
    2: 0,
    3: 1,
    4: 1,
    5: 0,
    6: 0,
  });
  assert.deepEqual(normalizeAutoHealMap({ 5: 9, 6: 0 }), defaultAutoHealMap());
  assert.deepEqual(normalizeAutoHealMap({ 5: 9, 6: 9 }), {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 1,
    6: 1,
  });
  assert.deepEqual(normalize({ [AUTO_HEAL_KEY]: { 1: 2, 4: 1 } })[AUTO_HEAL_KEY], {
    1: 2,
    2: 1,
    3: 1,
    4: 1,
    5: 0,
    6: 0,
  });
});

test('applyAutoHealCell：普通行三档联动、雷神行联动且不能单独设不治疗', () => {
  const map = defaultAutoHealMap();
  assert.equal(applyAutoHealCell(map, 1, 2), map);
  assert.deepEqual(map, { 1: 2, 2: 1, 3: 0, 4: 0, 5: 0, 6: 0 });
  applyAutoHealCell(map, 1, 1);
  assert.deepEqual(map, { 1: 1, 2: 1, 3: 0, 4: 0, 5: 0, 6: 0 });
  applyAutoHealCell(map, 1, 0);
  assert.deepEqual(map, { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 });
  // 雷神选只降级 → 普通为 0 时同步 1；普通已为 2 时保持降级合成
  applyAutoHealCell(map, 4, 1);
  assert.equal(map[3], 1);
  assert.equal(map[4], 1);
  applyAutoHealCell(map, 3, 2);
  applyAutoHealCell(map, 4, 1);
  assert.equal(map[3], 2);
  assert.equal(map[4], 1);
  // 雷神选不治疗且普通 > 0 → 非法，恢复为 (普通, 1)
  map[4] = 0;
  applyAutoHealCell(map, 4, 0);
  assert.equal(map[3], 2);
  assert.equal(map[4], 1);
  // 非 1/2 值按不治疗；未知 code 不改动
  applyAutoHealCell(map, 5, 99);
  assert.equal(map[5], 0);
  assert.equal(map[6], 0);
  const snapshot = Object.assign({}, map);
  applyAutoHealCell(map, 99, 1);
  assert.deepEqual(map, snapshot);
});

test('autoHealMode / autoHealArms / autoHealSummary：按普通格取策略并按陆海空顺序', () => {
  const cfg = normalize({ [AUTO_HEAL_KEY]: { 1: 1, 3: 2 } });
  assert.equal(autoHealMode(cfg, 'land'), 1);
  assert.equal(autoHealMode(cfg, 'navy'), 2);
  assert.equal(autoHealMode(cfg, 'air'), 0);
  assert.equal(autoHealMode(cfg, 'bogus'), 0);
  assert.deepEqual(autoHealArms(cfg), [
    { arm: 'land', code: 1, mode: 1 },
    { arm: 'navy', code: 3, mode: 2 },
  ]);
  assert.equal(autoHealSummary(cfg), '陆=只降级 / 海=降级合成');
  assert.equal(autoHealSummary(normalize({})), '未开启');
});

test('migrateConfig v5→v6：补默认 autoHealMatrix 并归一，不影响维修矩阵', () => {
  const base = {
    repairBase: { 1: 1, 2: 0, 3: 1, 4: 0, 5: 1, 6: 0 },
    repairCsb: { 2: 0, 4: 0, 6: 0 },
    repairAva: { 1: 1, 2: 0, 3: 1, 4: 0, 5: 1, 6: 0 },
    goldDailyCap: 0,
    pollIntervalSec: 60,
  };
  const upgraded = migrateConfig(Object.assign({}, base), 5);
  assert.deepEqual(upgraded.autoHealMatrix, defaultAutoHealMap());
  assert.deepEqual(upgraded.repairBase, base.repairBase);
  const kept = migrateConfig(Object.assign({}, base, { autoHealMatrix: { 1: 2, 4: 1 } }), 5);
  assert.deepEqual(kept.autoHealMatrix, { 1: 2, 2: 1, 3: 1, 4: 1, 5: 0, 6: 0 });
});

// ─────────────────────────── 面板 descriptor 与日账读数 ───────────────────────────
test('descriptor：状态栏五项顺序/名称、四段折叠与摘要、自动治疗矩阵按行选项', async () => {
  const spec = reactor.list().find((s) => s.id === 'quickRepair');
  assert.ok(spec, 'quickRepair spec 未注册');
  assert.equal(spec.version, 6);

  const fields = spec.fields;
  const field = (key) => fields.find((f) => f.key === key);
  assert.deepEqual(
    fields.filter((f) => f.status).map((f) => [f.key, f.label, f.type]),
    [
      ['autoHealStatus', '自动治疗', 'text'],
      ['todayRepair', '今日修复数量', 'text'],
      ['todayHealed', '今日治疗数量', 'text'],
      ['todayItems', '今日道具消耗', 'text'],
      ['goldUsedToday', '今日钻石消耗', 'text'],
    ],
  );

  const folded = fields.filter((f) => f.secCollapsible);
  assert.deepEqual(
    folded.map((f) => f.key),
    ['autoHealMatrix', 'repairBase', 'repairCsb', 'repairAva'],
  );
  for (const f of folded) {
    assert.equal(f.secCollapsed, true);
    assert.equal(typeof f.secSummary, 'function');
  }
  assert.equal(field('goldDailyCap').secCollapsible, undefined);
  assert.ok(field('goldDailyCap').hint.includes('今日钻石消耗'));

  const am = field('autoHealMatrix');
  assert.equal(am.type, 'matrixselect');
  assert.equal(am.section, '自动治疗');
  assert.deepEqual(
    am.rowOptions.map((row) => row.map((o) => [o.value, o.label])),
    [
      [
        [0, '不治疗'],
        [1, '只降级'],
        [2, '降级合成'],
      ],
      [
        [0, '不治疗'],
        [1, '只降级'],
      ],
    ],
  );
  assert.equal(typeof am.onCellChange, 'function');
  assert.equal(am.secSummary(normalize({})), '未开启');
  assert.equal(
    am.secSummary(normalize({ [AUTO_HEAL_KEY]: { 1: 2, 3: 1 } })),
    '陆=降级合成 / 海=只降级',
  );
  assert.equal(field('repairBase').secSummary(defaultConfig()), '启用 3/6');
  assert.equal(field('repairCsb').secSummary(defaultConfig()), '未启用');
  assert.equal(
    field('repairAva').secSummary(
      normalize({
        repairAva: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
      }),
    ),
    '未启用',
  );

  const note = fields.find((f) => f.type === 'note');
  assert.ok(note);
  assert.equal(note.section, '自动治疗');
  assert.equal(note.cls, 'qrd-warn');
  assert.ok(note.text.includes('244'));

  // onCellChange 走同一套联动规则
  const map = defaultAutoHealMap();
  am.onCellChange(map, 5, 2);
  assert.equal(map[5], 2);
  assert.equal(map[6], 1);
  am.onCellChange(map, 6, 0);
  assert.equal(map[5], 2);
  assert.equal(map[6], 1);
});

test('状态栏 getter：自动治疗状态停用/未开启/空闲，日账未读回显 —、读回后按项展示', async () => {
  const spec = reactor.list().find((s) => s.id === 'quickRepair');
  const field = (key) => spec.fields.find((f) => f.key === key);
  const baseCfg = Object.assign({ enabled: true }, defaultConfig());
  await withPatches(
    [
      [gameData, 'quickDowngradeGate', () => ({ ok: true, reason: '' })],
      [storage.data, 'get', async () => undefined],
      [storage.data, 'set', async () => undefined],
    ],
    async () => {
      const statusField = field('autoHealStatus');
      assert.equal(statusField.get(Object.assign({}, baseCfg, { enabled: false })), '已停用');
      assert.equal(statusField.get(baseCfg), '未开启');
      const enabledCfg = Object.assign({}, baseCfg, normalize({ [AUTO_HEAL_KEY]: { 1: 1 } }));
      assert.equal(statusField.get(enabledCfg), '空闲');

      // 新日账首次打开：读取尚未落地前一律 '—'，绝不谎报 0
      assert.equal(field('todayRepair').get(baseCfg), '—');
      assert.equal(field('todayHealed').get(baseCfg), '—');
      assert.equal(field('todayItems').get(baseCfg), '—');
      assert.equal(field('goldUsedToday').get(baseCfg), '—');
      await tick();
      await tick();
      assert.equal(goldLedger.loaded(), true);
      assert.equal(field('todayRepair').get(baseCfg), '0 个');
      assert.equal(field('todayHealed').get(baseCfg), '0 个');
      assert.equal(field('todayItems').get(baseCfg), '0 个');
      assert.equal(
        field('goldUsedToday').get(Object.assign({}, baseCfg, { goldDailyCap: 500 })),
        '已用 0/500',
      );
      assert.equal(field('goldUsedToday').get(baseCfg), '已用 0');

      goldLedger.bump('repaired', 3);
      goldLedger.bump('healed', 5);
      goldLedger.bump('items', 2);
      goldLedger.bump('goldSpent', 120);
      assert.equal(field('todayRepair').get(baseCfg), '3 个');
      assert.equal(field('todayHealed').get(baseCfg), '5 个');
      assert.equal(field('todayItems').get(baseCfg), '2 个');
      assert.equal(
        field('goldUsedToday').get(Object.assign({}, baseCfg, { goldDailyCap: 500 })),
        '已用 120/500',
      );
      // 日上限 0 = 不限；已用超出上限时显示钳制到上限
      assert.equal(field('goldUsedToday').get(baseCfg), '已用 120');
      assert.equal(
        field('goldUsedToday').get(Object.assign({}, baseCfg, { goldDailyCap: 100 })),
        '已用 100/100',
      );
    },
  );
});

// ─────────────────────────── 纯函数：244 应答 / 合兵规格 ───────────────────────────
test('parseDownInfos：down=1 计降级、down=0 计原级恢复，非法项忽略，支持 JSON 串', () => {
  assert.deepEqual(
    parseDownInfos({
      downInfos: [
        { armyId: { _low: 1, _high: 0, _unsigned: false }, down: 1 },
        { armyId: { _low: 2, _high: 0, _unsigned: false }, down: 0 },
        { down: '1' },
        { down: 2 },
        {},
        null,
      ],
    }),
    { total: 3, down: 2, restored: 1 },
  );
  assert.deepEqual(parseDownInfos(JSON.stringify({ downInfos: [{ down: 1 }, { down: 0 }] })), {
    total: 2,
    down: 1,
    restored: 1,
  });
  assert.deepEqual(parseDownInfos(null), { total: 0, down: 0, restored: 0 });
  assert.deepEqual(parseDownInfos({ downInfos: 'bad' }), { total: 0, down: 0, restored: 0 });
  assert.deepEqual(parseDownInfos('{bad json'), { total: 0, down: 0, restored: 0 });
});

test('selectMergeSpecIds：同军种/非雷神/未满级、去重、按等级升序再 id 升序', () => {
  const specs = {
    10: { type: 101, tier: 'normal', level: 1, maxLevel: 5 },
    11: { type: 101, tier: 'thor', level: 1, maxLevel: 5 },
    12: { type: 201, tier: 'normal', level: 1, maxLevel: 5 },
    13: { type: 101, tier: 'normal', level: 5, maxLevel: 5 },
    14: { type: 101, tier: 'normal', level: 2, maxLevel: 5 },
    15: { type: 101, tier: 'normal', level: 1, maxLevel: 0 },
    16: { type: 101, tier: 'normal', level: 0, maxLevel: 5 },
    17: { type: 101, tier: 'normal', level: 2, maxLevel: 5 },
  };
  assert.deepEqual(
    selectMergeSpecIds(
      101,
      [10, 11, 12, 13, 14, 15, 16, 17, 10, '14', 0, -1],
      (id) => specs[id] || null,
    ),
    [10, 14, 17],
  );
  assert.deepEqual(
    selectMergeSpecIds(301, [10], () => null),
    [],
  );
  assert.deepEqual(
    selectMergeSpecIds(101, null, () => null),
    [],
  );
});

// ─────────────────────────── runMergeForArm：205 / 218 ───────────────────────────
function armyPatch(over) {
  return [
    [army, 'ownedIds', over.ownedIds || (() => [])],
    [army, 'spec', over.spec || (() => null)],
    [army, 'mergePools', over.mergePools || (() => ({}))],
    [army, 'applyMergeUpgrade', over.applyMergeUpgrade || (() => false)],
  ];
}

test('runMergeForArm 205：按批偶数切片 ≤50，按 targetIds 对数累计，实例全部不重复', async () => {
  const ids = Array.from({ length: 56 }, (_, i) => String(1000 + i));
  const calls = [];
  await withPatches(
    [
      [
        netApi,
        'sendGuarded',
        async (cmd, body) => {
          calls.push({ cmd, body });
          const n = calls.length === 1 ? 25 : 3;
          return {
            ok: true,
            code: 0,
            data: { res: 'suc', targetIds: Array.from({ length: n }, (_, i) => 't' + i) },
          };
        },
      ],
      ...armyPatch({
        ownedIds: () => [101],
        spec: (id) => (id === 101 ? { type: 101, tier: 'normal', level: 1, maxLevel: 10 } : null),
        mergePools: () => ({
          101: { total: 56, map: ids.slice(), store: [] },
        }),
      }),
    ],
    async () => {
      const merged = await runMergeForArm(101, { signalOf: () => fastSignal, log: fakeLog() });
      assert.equal(merged, 28);
      assert.equal(calls.length, 2);
      assert.equal(calls[0].cmd, 205);
      assert.deepEqual(Object.keys(calls[0].body), ['armyIds']);
      assert.equal(calls[0].body.armyIds.length, 50);
      assert.equal(calls[1].body.armyIds.length, 6);
      for (const c of calls) {
        assert.equal(c.body.armyIds.length % 2, 0);
        assert.ok(c.body.armyIds.length <= 50);
      }
      const all = [...calls[0].body.armyIds, ...calls[1].body.armyIds];
      assert.equal(new Set(all).size, 56);
    },
  );
});

test('runMergeForArm 205：targetIds 缺失回退 pairsSent，短回执按已合数收短，res!=suc / 拒绝即停', async () => {
  // targetIds 缺失 → 按 pairsSent 计数
  let calls = [];
  await withPatches(
    [
      [
        netApi,
        'sendGuarded',
        async (cmd, body) => {
          calls.push({ cmd, body });
          return { ok: true, code: 0, data: { res: 'suc' } };
        },
      ],
      ...armyPatch({
        ownedIds: () => [102],
        spec: (id) => (id === 102 ? { type: 101, tier: 'normal', level: 1, maxLevel: 10 } : null),
        mergePools: () => ({ 102: { total: 4, map: ['1', '2', '3', '4'], store: [] } }),
      }),
    ],
    async () => {
      const merged = await runMergeForArm(101, { signalOf: () => fastSignal, log: fakeLog() });
      assert.equal(merged, 2);
      assert.equal(calls.length, 1);
    },
  );

  // targetIds 只回 1 条 → 本批只记 1 对，剩余实例已被账本标记，不再重发
  calls = [];
  await withPatches(
    [
      [
        netApi,
        'sendGuarded',
        async (cmd, body) => {
          calls.push({ cmd, body });
          return { ok: true, code: 0, data: { res: 'suc', targetIds: ['t1'] } };
        },
      ],
      ...armyPatch({
        ownedIds: () => [103],
        spec: (id) => (id === 103 ? { type: 101, tier: 'normal', level: 1, maxLevel: 10 } : null),
        mergePools: () => ({ 103: { total: 4, map: ['1', '2', '3', '4'], store: [] } }),
      }),
    ],
    async () => {
      const merged = await runMergeForArm(101, { signalOf: () => fastSignal, log: fakeLog() });
      assert.equal(merged, 1);
      assert.equal(calls.length, 1);
    },
  );

  // res !== 'suc' → 本批不计并停止后续批次
  calls = [];
  const log = fakeLog();
  await withPatches(
    [
      [
        netApi,
        'sendGuarded',
        async (cmd, body) => {
          calls.push({ cmd, body });
          return { ok: true, code: 0, data: { res: 'busy' } };
        },
      ],
      ...armyPatch({
        ownedIds: () => [104],
        spec: (id) => (id === 104 ? { type: 101, tier: 'normal', level: 1, maxLevel: 10 } : null),
        mergePools: () => ({
          104: { total: 8, map: ['1', '2', '3', '4', '5', '6', '7', '8'], store: [] },
        }),
      }),
    ],
    async () => {
      const merged = await runMergeForArm(101, { signalOf: () => fastSignal, log });
      assert.equal(merged, 0);
      assert.equal(calls.length, 1);
      assert.ok(log.lines.some((l) => l[0] === 'info' && String(l[1]).includes('not landed')));
    },
  );

  // 发包被拒（ok=false）→ 不计并停止
  calls = [];
  await withPatches(
    [
      [
        netApi,
        'sendGuarded',
        async (cmd, body) => {
          calls.push({ cmd, body });
          return { ok: false, code: 9 };
        },
      ],
      ...armyPatch({
        ownedIds: () => [105],
        spec: (id) => (id === 105 ? { type: 101, tier: 'normal', level: 1, maxLevel: 10 } : null),
        mergePools: () => ({ 105: { total: 6, map: ['1', '2', '3', '4', '5', '6'], store: [] } }),
      }),
    ],
    async () => {
      const merged = await runMergeForArm(101, { signalOf: () => fastSignal, log: fakeLog() });
      assert.equal(merged, 0);
      assert.equal(calls.length, 1);
    },
  );
});

test('runMergeForArm 218：同仓逐对、成功后 applyMergeUpgrade 回写，缺 armyId 短回执告警', async () => {
  const calls = [];
  const applied = [];
  const warns = [];
  const log = {
    info() {},
    debug() {},
    warn(...args) {
      warns.push(args);
    },
  };
  await withPatches(
    [
      [
        netApi,
        'sendGuarded',
        async (cmd, body) => {
          calls.push({ cmd, body });
          if (calls.length === 1) {
            return { ok: true, code: 0, data: { res: 'suc', targetId: '11', armyId: 999 } };
          }
          return { ok: true, code: 0, data: { res: 'suc', targetId: '21' } };
        },
      ],
      ...armyPatch({
        ownedIds: () => [201],
        spec: (id) => (id === 201 ? { type: 201, tier: 'normal', level: 1, maxLevel: 10 } : null),
        mergePools: () => ({
          201: {
            total: 4,
            map: [],
            store: [
              { buildId: 88, ids: ['10', '11'] },
              { buildId: 99, ids: ['20', '21'] },
            ],
          },
        }),
        applyMergeUpgrade: (t, a) => {
          applied.push([t, a]);
          return true;
        },
      }),
    ],
    async () => {
      const merged = await runMergeForArm(201, { signalOf: () => fastSignal, log });
      assert.equal(merged, 2);
      assert.equal(calls.length, 2);
      assert.equal(calls[0].cmd, 218);
      assert.deepEqual(calls[0].body, { buildId: '88', delId: '10', targetId: '11' });
      assert.deepEqual(calls[1].body, { buildId: '99', delId: '20', targetId: '21' });
      for (const k of ['buildId', 'delId', 'targetId']) {
        assert.equal(typeof calls[0].body[k], 'string');
        assert.equal(typeof calls[1].body[k], 'string');
      }
      assert.deepEqual(applied, [['11', 999]]);
      assert.ok(warns.some((w) => String(w[0]).includes('missing armyId')));
    },
  );
});

test('runMergeForArm 218：非 suc / 拒绝即停，不调用本地升级回写', async () => {
  const calls = [];
  const applied = [];
  for (const resp of [
    { ok: true, code: 0, data: { res: 'fail' } },
    { ok: false, code: 8 },
  ]) {
    calls.length = 0;
    applied.length = 0;
    await withPatches(
      [
        [
          netApi,
          'sendGuarded',
          async (cmd, body) => {
            calls.push({ cmd, body });
            return resp;
          },
        ],
        ...armyPatch({
          ownedIds: () => [202],
          spec: (id) => (id === 202 ? { type: 201, tier: 'normal', level: 1, maxLevel: 10 } : null),
          mergePools: () => ({
            202: {
              total: 4,
              map: [],
              store: [{ buildId: 77, ids: ['30', '31', '32', '33'] }],
            },
          }),
          applyMergeUpgrade: (t, a) => {
            applied.push([t, a]);
            return true;
          },
        }),
      ],
      async () => {
        const merged = await runMergeForArm(201, { signalOf: () => fastSignal, log: fakeLog() });
        assert.equal(merged, 0);
        assert.equal(calls.length, 1);
        assert.equal(applied.length, 0);
      },
    );
  }
});

// ─────────────────────────── stepAutoHeal：闸门 / 244 / 抑制 / 合成 ───────────────────────────
test('autoHealBlockedLabel：原因映射状态栏短文案，未知原因兜底', () => {
  assert.equal(autoHealBlockedLabel('账号数据未就绪'), '未开放：数据未就绪');
  assert.equal(autoHealBlockedLabel('等级未达一键治疗门槛'), '未开放：等级不足');
  assert.equal(autoHealBlockedLabel('当前区服未开放一键治疗'), '未开放：区服未开');
  assert.equal(autoHealBlockedLabel('一键治疗开关未开启'), '未开放：功能未开');
  assert.equal(autoHealBlockedLabel('other'), '未开放：other');
  assert.equal(autoHealBlockedLabel(''), '未开放：不可用');
});

test('stepAutoHeal：闸门拒绝不发 244、状态栏显示未开放原因', async () => {
  const cfg = normalize({ [AUTO_HEAL_KEY]: { 1: 1 } });
  const calls = [];
  await withPatches(
    [
      [gameData, 'quickDowngradeGate', () => ({ ok: false, reason: '等级未达一键治疗门槛' })],
      [
        netApi,
        'sendGuarded',
        async (cmd, body) => {
          calls.push({ cmd, body });
          return { ok: true, code: 0, data: {} };
        },
      ],
      [army, 'injuredByType', () => 5],
    ],
    async () => {
      const res = await stepAutoHeal({ cfg, log: fakeLog() });
      assert.equal(res.wrote, false);
      assert.equal(res.healed, 0);
      assert.equal(res.blocked, '等级未达一键治疗门槛');
      assert.equal(calls.length, 0);
      assert.equal(autoHealRuntime().blocked, '等级未达一键治疗门槛');
      assert.equal(autoHealStatus(cfg), '未开放：等级不足');
    },
  );
});

test('stepAutoHeal：无伤兵不发 244；存活谓词已失效直接中止', async () => {
  const cfg = normalize({ [AUTO_HEAL_KEY]: { 1: 1 } });
  const calls = [];
  await withPatches(
    [
      [gameData, 'quickDowngradeGate', () => ({ ok: true, reason: '' })],
      [
        netApi,
        'sendGuarded',
        async (cmd, body) => {
          calls.push({ cmd, body });
          return { ok: true, code: 0, data: {} };
        },
      ],
      [army, 'injuredByType', () => 0],
    ],
    async () => {
      const res = await stepAutoHeal({ cfg, log: fakeLog() });
      assert.equal(res.wrote, false);
      assert.equal(res.healed, 0);
      assert.equal(calls.length, 0);
      const aborted = await stepAutoHeal({ cfg, alive: () => false, log: fakeLog() });
      assert.equal(aborted.aborted, true);
      assert.equal(aborted.wrote, false);
      assert.equal(calls.length, 0);
    },
  );
});

test('stepAutoHeal（只降级）：244 走 sendPBV2 仅带 armyType，统计应答并等待伤兵离队，不触发合兵', async () => {
  const cfg = normalize({ [AUTO_HEAL_KEY]: { 1: 1 } });
  const calls = [];
  let injured = 5;
  const healed = [];
  const log = fakeLog();
  await withPatches(
    [
      [gameData, 'quickDowngradeGate', () => ({ ok: true, reason: '' })],
      [
        netApi,
        'sendGuarded',
        async (cmd, body, opts) => {
          calls.push({ cmd, body, opts });
          injured = 0;
          return {
            ok: true,
            code: 0,
            data: {
              downInfos: [{ down: 1 }, { down: 1 }, { down: 0 }],
            },
          };
        },
      ],
      [army, 'injuredByType', (type) => (type === 101 ? injured : 0)],
    ],
    async () => {
      const started = Date.now();
      const res = await stepAutoHeal({
        cfg,
        alive: () => true,
        signal: () => null,
        log,
        onHealed: (total, down, restored) => healed.push([total, down, restored]),
      });
      assert.ok(Date.now() - started < 3000, '伤兵离队后不应等待满 8s 窗口');
      assert.equal(res.wrote, true);
      assert.equal(res.healed, 3);
      assert.equal(res.merged, 0);
      assert.equal(res.rejected, false);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].cmd, 244);
      assert.deepEqual(calls[0].body, { armyType: 101 });
      assert.equal(calls[0].opts.protocol, 'sendPBV2');
      assert.deepEqual(healed, [[3, 2, 1]]);
      const rt = autoHealRuntime();
      assert.equal(rt.phase, 'idle');
      assert.equal(rt.lastDown, 2);
      assert.equal(rt.lastRestored, 1);
      assert.equal(rt.lastMerged, 0);
      assert.ok(rt.lastAt > 0);
      assert.equal(autoHealStatus(cfg), '空闲 · 上次降级 2');
      assert.ok(log.lines.some((l) => l[0] === 'info' && String(l[1]).includes('down sent')));
      assert.ok(log.lines.some((l) => l[0] === 'info' && String(l[1]).includes('down landed')));
    },
  );
});

test('stepAutoHeal（降级合成）与 15s 同军种抑制：244 后跑 205；紧接着同军种不再重发', async () => {
  const cfg = normalize({ [AUTO_HEAL_KEY]: { 3: 2 } });
  const calls = [];
  let injured = 2;
  const healed = [];
  await withPatches(
    [
      [gameData, 'quickDowngradeGate', () => ({ ok: true, reason: '' })],
      [
        netApi,
        'sendGuarded',
        async (cmd, body, opts) => {
          calls.push({ cmd, body, opts });
          if (cmd === 244) {
            injured = 0;
            return {
              ok: true,
              code: 0,
              data: { downInfos: [{ down: 1 }, { down: 0 }] },
            };
          }
          if (cmd === 205) {
            return { ok: true, code: 0, data: { res: 'suc', targetIds: ['merged-1'] } };
          }
          throw new Error('unexpected cmd ' + cmd);
        },
      ],
      [army, 'injuredByType', (type) => (type === 201 ? injured : 0)],
      ...armyPatch({
        ownedIds: () => [301],
        spec: (id) => (id === 301 ? { type: 201, tier: 'normal', level: 1, maxLevel: 5 } : null),
        mergePools: () => ({ 301: { total: 2, map: ['m1', 'm2'], store: [] } }),
      }),
    ],
    async () => {
      const res = await stepAutoHeal({
        cfg,
        alive: () => true,
        signal: () => null,
        log: fakeLog(),
        onHealed: (total, down, restored) => healed.push([total, down, restored]),
      });
      assert.equal(res.wrote, true);
      assert.equal(res.healed, 2);
      assert.equal(res.merged, 1);
      assert.deepEqual(healed, [[2, 1, 1]]);
      assert.deepEqual(
        calls.map((c) => c.cmd),
        [244, 205],
      );
      assert.equal(calls[0].opts.protocol, 'sendPBV2');
      assert.deepEqual(calls[1].body, { armyIds: ['m1', 'm2'] });
      const rt = autoHealRuntime();
      assert.equal(rt.lastDown, 1);
      assert.equal(rt.lastRestored, 1);
      assert.equal(rt.lastMerged, 1);
      assert.equal(autoHealStatus(cfg), '空闲 · 上次降级 1 / 合成 1 对');

      // 15s 窗口内同军种再次有伤兵：本地抑制，不发第二枪，也不重复计数
      injured = 2;
      const before = calls.length;
      const second = await stepAutoHeal({ cfg, log: fakeLog() });
      assert.equal(second.wrote, false);
      assert.equal(second.healed, 0);
      assert.equal(calls.length, before);
      assert.ok(AUTO_HEAL_SUPPRESS_MS >= 15000);
    },
  );
});

test('stepAutoHeal：244 被拒记 rejected 且不计 wrote/onHealed', async () => {
  const cfg = normalize({ [AUTO_HEAL_KEY]: { 5: 1 } });
  const calls = [];
  let healed = 0;
  await withPatches(
    [
      [gameData, 'quickDowngradeGate', () => ({ ok: true, reason: '' })],
      [
        netApi,
        'sendGuarded',
        async (cmd, body, opts) => {
          calls.push({ cmd, body, opts });
          return { ok: false, code: 5, data: 'err' };
        },
      ],
      [army, 'injuredByType', (type) => (type === 301 ? 7 : 0)],
    ],
    async () => {
      const res = await stepAutoHeal({
        cfg,
        log: fakeLog(),
        onHealed: () => {
          healed++;
        },
      });
      assert.equal(res.wrote, false);
      assert.equal(res.rejected, true);
      assert.equal(res.healed, 0);
      assert.equal(healed, 0);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].cmd, 244);
      assert.deepEqual(calls[0].body, { armyType: 301 });
      assert.equal(calls[0].opts.protocol, 'sendPBV2');
    },
  );
});
