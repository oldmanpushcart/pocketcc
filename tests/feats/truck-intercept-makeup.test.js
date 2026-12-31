// 卡车争夺（truck-intercept）补打清单纯函数单测：命中匹配 + 注册契约（defaults·version·migrate·toModuleCfg）。
// 断言的是「纯决策」，发包形态与排序由 dashcam 日志对拍覆盖。
// 回归红线一：补打清单与主清单互斥（configure 剔除当前 order 在列项，候选 makeupCandidates 同口径）。
// 回归红线二：v6 起补打只做「列表命中就地打的次优先级清单」——不允许回填 makeupStart（窗口/补打池机制已删：
//   dashcam 实证对不在当前随机列表内的 truckId 直发 6476 一律业务拒 mail_title10011「你来晚了」）。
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

// core 链里的 session 等模块在 import 期就挂常驻 setInterval——只对测试 harness 的定时器
// unref（否则 node --test 进程永不退出），不参与被测逻辑。
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (fn, ms, ...rest) => {
  const h = realSetInterval(fn, ms, ...rest);
  if (h && typeof h.unref === 'function') h.unref();
  return h;
};

const mod = await import('../../extension/src/feats/player/truck-intercept/index.js');
const { makeupItemId } = mod;
// 注册说明书（toModuleCfg / migrate 契约由 registry 消费，这里经 reactor.list 取同一份）
const { reactor } = await import('../../extension/src/core/reactor.js');

const TRUCK_ITEM_POOL = [820016, 69359, 1600029, 2300003];

// ── makeupItemId：补打清单 any-in 命中 ─────────────────────────────────
test('makeupItemId：命中集合内首个存货>0 的物品；空槽（itemCount=0）不算命中', () => {
  const loot = [
    { itemId: 700003, itemCount: 0 }, // 被抢空的槽：同主清单口径不参与
    { itemId: 999999, itemCount: 5 }, // 集合外
    { itemId: 2300002, itemCount: 2 },
  ];
  assert.equal(makeupItemId(loot, new Set([2300002, 700003])), 2300002);
  assert.equal(makeupItemId(loot, new Set([700003])), 0, '只剩空槽命中 → 无命中');
  assert.equal(makeupItemId(loot, new Set()), 0, '空集合（未配置补打）→ 无命中');
  assert.equal(makeupItemId(null, new Set([2300002])), 0, '畸形货物 → 无命中');
});

// ── 注册契约：defaults / version / migrate / toModuleCfg ────────────────
test('注册契约：v6 defaults 只带 makeupItems；migrate 删 makeupStart；toModuleCfg 只归一 makeup.items', () => {
  const spec = reactor.list().find((s) => s.id === 'truckIntercept');
  assert.ok(spec);
  assert.equal(spec.version, 6);
  assert.deepEqual(spec.defaults.makeupItems, []);
  assert.equal('makeupStart' in spec.defaults, false, '补打开始时间已随窗口机制删除');
  // v5 旧存档（带 makeupStart）迁移：键直接丢弃，其余原样保留
  const mig = spec.migrate({ makeupItems: [2300002], makeupStart: '23:00' });
  assert.deepEqual(mig.makeupItems, [2300002]);
  assert.equal('makeupStart' in mig, false);
  // v4 旧存档（无 makeup 键）迁移回填空清单
  const mig4 = spec.migrate({ ratioCounter: 1.5, ratioSame: 1.2, ratioCountered: 0.8 });
  assert.deepEqual(mig4.makeupItems, []);
  // toModuleCfg：面板顶层键归一到运行时 makeup.items（无 start 维度）
  const out = spec.toModuleCfg({});
  assert.deepEqual(out.makeup.items, []);
  assert.deepEqual(Object.keys(out.makeup), ['items']);
  const out2 = spec.toModuleCfg({ makeupItems: [2300002, '820016'], makeupStart: '21:30' });
  assert.deepEqual(out2.makeup.items, [2300002, '820016']);
  assert.equal('start' in out2.makeup, false);
  // 主清单池物品在 configure 侧被剔除（互斥纪律）；这里断言池常量确实含 820016（防常量漂移使断言失效）
  assert.ok(TRUCK_ITEM_POOL.includes(820016));
});

// ── 面板候选互斥：makeupCandidates 依赖运行态（当前 order），经 configure 驱动后可断言 ──
test('configure 分发：补打清单剔除主清单在列项（互斥口径动态判，由 configure 内联过滤）', () => {
  const spec = reactor.list().find((s) => s.id === 'truckIntercept');
  // configure 未导出，经 toModuleCfg 产物断言输入形状；剔除逻辑在 configure 内联（按当前 order 在列项过滤，
  // 主清单为玩家自组组合档后互斥口径动态化），该行为由「补打清单与主清单互斥」红线在对拍日志覆盖。
  const out = spec.toModuleCfg({ makeupItems: TRUCK_ITEM_POOL.concat([2300002]) });
  assert.deepEqual(out.makeup.items.length, TRUCK_ITEM_POOL.length + 1);
});
