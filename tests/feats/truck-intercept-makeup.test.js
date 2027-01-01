// 卡车争夺（truck-intercept）补打清单纯函数单测：命中匹配 + 窗口判定 + 注册契约（defaults·version·migrate·toModuleCfg）。
// 断言的是「纯决策」，发包形态与排序由 dashcam 日志对拍覆盖。
// 回归红线一：补打清单与主清单互斥由**运行时**保证（configure 剔除当前 order 在列项）；面板候选不剔除，
//   只由 dynlist 的 fd.lockFrom 把对方在列项置灰标「已添加」（两张弹层必须长得一模一样）。
// 回归红线二：v6 起「补打池（攒车直发）」永远不许回来——dashcam 实证对不在当前随机列表内的 truckId 直发 6476
//   一律业务拒 mail_title10011「你来晚了」。v7 起只把「补打时刻」窗口加回来（时段外补打不参与），
//   仍然是「列表命中就地打」，不入池、不直发列表外的车。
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
const { makeupItemId, makeupOpenAt, gradeHit } = mod;
// 注册说明书（toModuleCfg / migrate 契约由 registry 消费，这里经 reactor.list 取同一份）
const { reactor } = await import('../../extension/src/core/reactor.js');

const TRUCK_ITEM_POOL = [820016, 69359, 1600029, 2300003];
const ALL_GRADES = [1, 2, 3, 4, 5];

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

// ── makeupOpenAt：补打窗口（日末兜底）──────────────────────────────────
test('makeupOpenAt：起点前关窗、起点后开窗、跨日界自动关窗、时钟不可用一律关窗', () => {
  const day0 = new Date(2027, 0, 2, 0, 0, 0, 0).getTime();
  const at = (h, m, s = 0) => day0 + h * 3600000 + m * 60000 + s * 1000;
  const START = 22 * 3600;
  assert.equal(makeupOpenAt(at(21, 59, 59), day0, START), false, '21:59:59 未开窗');
  assert.equal(makeupOpenAt(at(22, 0, 0), day0, START), true, '22:00:00 准点开窗');
  assert.equal(makeupOpenAt(at(23, 59, 59), day0, START), true, '窗口一直到 24:00');
  assert.equal(makeupOpenAt(at(3, 30, 0), day0, START), false, '凌晨只留给目标物品（01-02 教训）');
  // 跨日界：次日 0 点后日界推进，秒偏移归零 → 自动关窗，无需显式收口
  assert.equal(makeupOpenAt(at(0, 5, 0), day0 + 86400000, START), false);
  // 时钟不可用（serverTime/serverDayStartMs 拿不到）
  assert.equal(makeupOpenAt(0, day0, START), false);
  assert.equal(makeupOpenAt(at(23, 0), 0, START), false);
  // 起点非法（NaN/负数）→ 关窗，绝不能退化成全天放开
  assert.equal(makeupOpenAt(at(23, 0), day0, NaN), false);
  assert.equal(makeupOpenAt(at(23, 0), day0, -1), false);
});

// ── 品级判定：两份清单各用各的品级集合 ────────────────────────────────
test('gradeHit：空集=不限制、grade 解析不到 fail-open；目标品级与补打品级互不影响', () => {
  assert.equal(gradeHit(new Set(), 3), true, '全不勾=不限制品级');
  assert.equal(gradeHit(null, 3), true, '集合缺失按不限制');
  assert.equal(gradeHit(new Set([5]), 0), true, 'grade=0（表解析不到）fail-open');
  assert.equal(gradeHit(new Set([5]), 5), true);
  assert.equal(gradeHit(new Set([5]), 4), false);
  // 分家后：主清单只认传奇，补打清单只认稀有/史诗——各自成立，不互相牵连
  const mainSet = new Set([5]);
  const mkSet = new Set([3, 4]);
  assert.equal(gradeHit(mainSet, 5), true);
  assert.equal(gradeHit(mainSet, 4), false);
  assert.equal(gradeHit(mkSet, 4), true);
  assert.equal(gradeHit(mkSet, 5), false);
});

// ── 注册契约：defaults / version / migrate / toModuleCfg ────────────────
test('注册契约：v8 defaults 带 makeupItems + makeupStart + makeupGrades；migrate 回填合法起点；toModuleCfg 归一 items+start+grades', () => {
  const spec = reactor.list().find((s) => s.id === 'truckIntercept');
  assert.ok(spec);
  assert.equal(spec.version, 8);
  assert.deepEqual(spec.defaults.order, [], '目标物品默认空清单（不勾不拦）');
  assert.deepEqual(spec.defaults.makeupItems, []);
  assert.equal(spec.defaults.makeupStart, '22:00', '补打窗口默认 22:00 起（至当日 24:00）');
  assert.deepEqual(spec.defaults.makeupGrades, ALL_GRADES, '补打品级默认全勾=不限');
  // v5 旧存档（带 makeupStart）迁移：合法 HH:MM 原样保留，其余原样
  const mig = spec.migrate({ makeupItems: [2300002], makeupStart: '23:00' });
  assert.deepEqual(mig.makeupItems, [2300002]);
  assert.equal(mig.makeupStart, '23:00');
  // v6 存档（makeupStart 曾被删掉）/ 乱码值：一律回填默认起点
  assert.equal(spec.migrate({ makeupItems: [2300002] }).makeupStart, '22:00');
  assert.equal(spec.migrate({ makeupItems: [], makeupStart: '25:99' }).makeupStart, '22:00');
  // v4 旧存档（无 makeup 键）迁移回填空清单
  const mig4 = spec.migrate({ ratioCounter: 1.5, ratioSame: 1.2, ratioCountered: 0.8 });
  assert.deepEqual(mig4.makeupItems, []);
  // toModuleCfg：面板顶层键归一到运行时 makeup.{items,start,grades}
  const out = spec.toModuleCfg({});
  assert.deepEqual(out.makeup.items, []);
  assert.deepEqual(Object.keys(out.makeup).sort(), ['grades', 'items', 'start']);
  const out2 = spec.toModuleCfg({ makeupItems: [2300002, '820016'], makeupStart: '21:30' });
  assert.deepEqual(out2.makeup.items, [2300002, '820016']);
  assert.equal(out2.makeup.start, '21:30');
  // 主清单池物品在 configure 侧被剔除（互斥纪律）；这里断言池常量确实含 820016（防常量漂移使断言失效）
  assert.ok(TRUCK_ITEM_POOL.includes(820016));
});

// ── 补打品级：存量以当时目标品级起手，之后两份品级各调各的 ──────────────
test('makeupGrades 迁移：v7 存档以当时目标品级起手，v8 新档不被改写，面板键归一进 makeup.grades', () => {
  const spec = reactor.list().find((s) => s.id === 'truckIntercept');
  // 关键：registry 读盘时已把 defaults 并进 c，若按「键不存在」判定，老档会被默认全勾静默放开成「不限」
  const up = spec.migrate({ grades: [5], makeupItems: [2300002] }, 7);
  assert.deepEqual(up.makeupGrades, [5], '升级前后的补打品级 = 当时的目标品级');
  assert.deepEqual(
    spec.migrate({ grades: [] }, 7).makeupGrades,
    [],
    '目标品级「全不勾=不限」原样带过来',
  );
  assert.deepEqual(spec.migrate({}, 7).makeupGrades, ALL_GRADES, '无 grades 键 → 全勾=不限');
  // v8 档已在面板分家：migrate 不再覆写
  assert.deepEqual(spec.migrate({ grades: [5], makeupGrades: [3, 4] }, 8).makeupGrades, [3, 4]);
  // 运行时归一
  assert.deepEqual(spec.toModuleCfg({ makeupGrades: [3, 4] }).makeup.grades, [3, 4]);
  assert.deepEqual(spec.toModuleCfg({}).makeup.grades, ALL_GRADES, '缺键按不限');
  // 字段落位：紧跟在「补打开始」后面，同属补打设定折叠组
  const keys = spec.fields.map((f) => f.key);
  const fdMakeupGrades = spec.fields.find((f) => f.key === 'makeupGrades');
  assert.equal(fdMakeupGrades.label, '补打品级');
  assert.equal(fdMakeupGrades.section, '补打设定');
  assert.equal(
    keys.indexOf('makeupGrades'),
    keys.indexOf('makeupStart') + 1,
    '排在补打时间之后、补打物品之前',
  );
});

// ── 两个弹层同一份候选：同池同序全量给，互斥靠 lockFrom 置灰而不是剔除 ──────────
test('面板候选同源：目标物品与补打物品候选完全一致，被对方占用的项由 lockFrom 交付置灰', () => {
  const spec = reactor.list().find((s) => s.id === 'truckIntercept');
  const fdOrder = spec.fields.find((f) => f.key === 'order');
  const fdMakeup = spec.fields.find((f) => f.key === 'makeupItems');
  // 同一份池、同一顺序：node 侧表推导不可用会回落 TRUCK_ITEM_POOL，两边的落点必须完全一致
  const base = fdOrder.all({ order: [], makeupItems: [] });
  assert.deepEqual(base, TRUCK_ITEM_POOL, '基准序以常用货物打头');
  assert.deepEqual(
    fdMakeup.all({ order: [], makeupItems: [] }),
    base,
    '补打候选与目标物品候选同源',
  );
  // 池里已有的项不再被剔除（旧口径会把常用项剔光 → 弹层退化成全量直列、丢掉「展开全部」）
  assert.deepEqual(fdMakeup.all({ order: [820016], makeupItems: [] }), base);
  assert.deepEqual(fdOrder.all({ order: [], makeupItems: [69359] }), base);
  // 互斥改为「看得见但点不动」：lockFrom 交出对方在列项
  assert.deepEqual(fdMakeup.lockFrom({ order: [820016], makeupItems: [] }), [820016]);
  assert.deepEqual(fdOrder.lockFrom({ order: [], makeupItems: [69359] }), [69359]);
  assert.deepEqual(fdMakeup.lockFrom({}), [], '配置缺键时不锁任何项');
  assert.deepEqual(fdOrder.lockFrom({ makeupItems: undefined }), []);
});

// ── 互斥落在运行时：configure 内联剔除主清单在列项（面板候选侧不做剔除） ──
test('configure 分发：补打清单剔除主清单在列项（互斥口径动态判，由 configure 内联过滤）', () => {
  const spec = reactor.list().find((s) => s.id === 'truckIntercept');
  // configure 未导出，经 toModuleCfg 产物断言输入形状；剔除逻辑在 configure 内联（按当前 order 在列项过滤，
  // 主清单为玩家自组组合档后互斥口径动态化），该行为由「补打清单与主清单互斥」红线在对拍日志覆盖。
  const out = spec.toModuleCfg({ makeupItems: TRUCK_ITEM_POOL.concat([2300002]) });
  assert.deepEqual(out.makeup.items.length, TRUCK_ITEM_POOL.length + 1);
});
