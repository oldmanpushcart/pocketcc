/**
 * 快速修理 · 面板与自动循环（feat 层）。
 *
 * 维修引擎（快照/决策/发包/在途去重/幻影回灌）在 core/repair/index.js，与 feat 启用态解耦：
 * 战备坞补员经 core/repair-capability 中性句柄随时可读/可执行，本 feat 只负责「什么时候自动跑」。
 * 协议字典、去重不变式与合规说明见 core/repair/index.js 头部。
 *
 * 本模块：
 *   - 面板 descriptor（状态栏 5 行 + 自动治疗矩阵 + 三场地维修矩阵 + 钻石日上限，四段默认折叠）；
 *   - 自动治疗（244 降级 / 205/218 降级合成）由 core/repair 自动循环拍内执行；
 *   - push 唤醒（10120 / 13006 / 无双四模式队列变化）+ 慢心跳兜底；
 *   - pass 串行化由引擎负责：本 feat 的 pass 与战备坞 execute 排队共用同一在途令牌表，不会第二枪。
 *   - 配置经 configure() 灌入引擎；reactor 对未启用功能的重推也会经 toModuleCfg 同步，
 *     面板里配好的矩阵/加速方式在关闭自动循环后仍被战备坞按需执行沿用。
 */
import { reactor } from '../../../core/reactor.js';
import { createCycle } from '../../../core/cycle.js';
import { createLog } from '../../../core/log.js';
import {
  IDLE_TICK_MS,
  applyAutoHealCell,
  autoHealStatus,
  autoHealSummary,
  configure as configureService,
  defaultConfig,
  goldLedger,
  migrateConfig,
  nextDelayMs,
  normalize,
  pass,
  ready,
  rejectStreakNow,
  venueMatrixSelectField,
} from '../../../core/repair/index.js';
import {
  PUSH_AVA_HOSPITAL_CHANGE,
  PUSH_CROSS_QUEUE_ADD,
  PUSH_LEGEND_HOSPITAL_CHANGE,
  PUSH_MASTER_HOSPITAL_CHANGE,
  PUSH_ORDER_QUEUES,
  PUSH_TM_HOSPITAL_CHANGE,
} from '../../../core/repair/constants.js';

/** @type {ReturnType<createLog>} 模块日志器（tag=QUICK-REPAIR） */
const log = createLog('QUICK-REPAIR');

/** @type {object} 面板配置（configure 灌入 toModuleCfg 产物） */
var MCFG = normalize({});

/** 三场地矩阵字段数据（按场地可选项生成；只读常量避免重复计算） */
const BASE_MTX = venueMatrixSelectField('base');
const CSB_MTX = venueMatrixSelectField('csb');
const AVA_MTX = venueMatrixSelectField('ava');

/**
 * 维修矩阵折叠摘要：启用 n/m 或未启用。
 * @param {string} key 配置键
 * @param {number[]} codes 可选类型码
 * @returns {function(object):string}
 */
function matrixSummary(key, codes) {
  return function (c) {
    var map = (c && c[key]) || {};
    var on = 0;
    for (var i = 0; i < codes.length; i++) {
      if (Number(map[codes[i]]) > 0) on++;
    }
    return on > 0 ? '启用 ' + on + '/' + codes.length : '未启用';
  };
}

/**
 * 今日数量读数：未读回前显 '—'（不谎报 0），按服务器日界日账归零。
 * @param {string} key 日账键（repaired / healed / items）
 * @returns {string}
 */
function ledgerCountText(key) {
  goldLedger.ensureLoaded();
  if (!goldLedger.loaded()) return '—';
  var n = Math.max(0, Math.floor(Number(goldLedger.get(key)) || 0));
  return n + ' 个';
}

/** @type {object|null} reactor 上下文；alive() 反映运行态，pause 后在飞流程自然退出 */
var ctxRef = null;

/**
 * 功能是否仍在运行（cycle 与在飞流程的存活判定）
 * @returns {boolean}
 */
function aliveFn() {
  return ctxRef ? ctxRef.alive() : false;
}

/**
 * cycle 单轮：跑一拍，再返下拍慢心跳（去勤扫：节拍只靠 push 边沿 kick + 心跳兜底）。
 * 在飞期间攒下的触发是权威信号：读 cycle.pending 立即补一拍取确认读、缩小在途窗。
 * @returns {Promise<number>} 下一拍间隔（毫秒）
 */
async function cycleRun() {
  var wrote = await pass({
    alive: aliveFn,
    signal: function () {
      return ctxRef && ctxRef.signal;
    },
    autoHeal: true,
  });
  if (!aliveFn()) return 0;
  // 本拍有写动作落地：立即补一拍取确认读（缩小在途窗）；在飞期间攒下的触发同理
  if (wrote || cycle.pending) return 0;
  return nextDelayMs(null, MCFG, rejectStreakNow());
}

const cycle = createCycle({ log: log, alive: aliveFn, run: cycleRun, fallback: IDLE_TICK_MS });

/**
 * push 唤醒：队列变化 push 只当「醒一拍去重读」的提示，载荷不入状态（丢推由兜底轮询自愈）。
 */
function kick() {
  cycle.kick();
}

/**
 * 安装：游戏依赖（net/DataCenter/GameTools）由引擎惰性解析，此处只确认可用。
 * @param {object} ctx reactor 上下文
 * @returns {boolean}
 */
function install(ctx) {
  ctxRef = ctx;
  return ready();
}

/**
 * 运行：挂 push 唤醒（本地/跨服/无双四模式队列变化）→ 预热日账 → 点火。
 * @param {object} ctx reactor 上下文
 */
function run(ctx) {
  ctxRef = ctx;
  ctx.on.push(PUSH_ORDER_QUEUES, kick);
  ctx.on.push(PUSH_CROSS_QUEUE_ADD, kick);
  // 无双四模式队列变化 push 全订（仅唤醒提示、载荷不入状态，非本场模式的号不会到达，多订无副作用）：
  // 否则 TM/Master/Legend 战场只能等轮询兜底，伤兵入队最长近一分钟才开始修。
  ctx.on.push(PUSH_AVA_HOSPITAL_CHANGE, kick);
  ctx.on.push(PUSH_TM_HOSPITAL_CHANGE, kick);
  ctx.on.push(PUSH_MASTER_HOSPITAL_CHANGE, kick);
  ctx.on.push(PUSH_LEGEND_HOSPITAL_CHANGE, kick);
  goldLedger.ensureLoaded(); // 预热日账，首拍即可按「钻石日上限」扣减（未读回前钻石分支静默一拍，安全优先）
  configureService(MCFG);
  log.info(
    'started. base=%s;csb=%s;ava=%s;autoHeal=%s;goldCap=%d;poll=%ds',
    JSON.stringify(MCFG.repairBase),
    JSON.stringify(MCFG.repairCsb),
    JSON.stringify(MCFG.repairAva),
    autoHealSummary(MCFG),
    MCFG.goldDailyCap,
    MCFG.pollIntervalSec,
  );
  cycle.kick();
}

/**
 * 配置灌入：整体接收 toModuleCfg 产物。运行中改动即热更（引擎清掉旧在途指纹，新开关下一拍生效）。
 * @param {object} partial normalize 产物
 * @returns {object} MCFG
 */
function configure(partial) {
  if (partial) MCFG = partial;
  configureService(MCFG);
  if (aliveFn()) cycle.kick();
  return MCFG;
}

/** @type {object} descriptor 默认配置（全场地所有加速默认不加速；基地/无双默认修普通兵；自动治疗默认全关） */
const DEFAULT_CFG = defaultConfig();

/**
 * 向 reactor 注册本功能说明书：战斗设置类，跟随战斗设置生效（不声明 offInCombat，战斗模式下照常修）。
 * kinds 覆盖本服 + 无双峡谷（AVA/TM/大师赛/传奇小队）+ 天梯三国 + 征服者 + 盟决，跨服战场图内持续自动修理；
 * 秘境（pab）由 world 门控隔离，不放行。places 限 base/world（医院 UI 所在场景）。
 * 面板顶部状态栏：自动治疗运行状态 / 今日修复数量 / 今日治疗数量 / 今日道具消耗 / 今日钻石消耗；
 * 其后「自动治疗」「基地修理厂」「战场抢修车间」「无双修理厂」四段默认折叠并带摘要，加速预算段不折叠。
 * 存档版本 6：v5→v6 新增 autoHealMatrix（默认全 0，不改变旧存档维修行为）。
 */
reactor.register({
  id: 'quickRepair',
  label: '快速修理',
  storageKey: 'pocketcc.feat.quickRepair',
  symbols: ['dataCenter', 'gameTools', 'tableManager'],
  places: ['base', 'world'],
  // csb：跨服天梯（CSB）敌区医院修理，venue 已按 CSB 医院（13006/13007）适配，门控一并放行。
  kinds: ['homeland', 'wushuang', 'kvk', 'sphere', 'adp_war', 'csb'],
  offInCombat: false,
  version: 6,
  migrate: migrateConfig,
  defaults: Object.assign({ enabled: false }, DEFAULT_CFG),
  fields: [
    {
      key: 'autoHealStatus',
      label: '自动治疗',
      type: 'text',
      status: true,
      get: function (c) {
        if (c && c.enabled === false) return '已停用';
        return autoHealStatus(c);
      },
    },
    {
      key: 'todayRepair',
      label: '今日修复数量',
      type: 'text',
      status: true,
      get: function () {
        return ledgerCountText('repaired');
      },
    },
    {
      key: 'todayHealed',
      label: '今日治疗数量',
      type: 'text',
      status: true,
      get: function () {
        return ledgerCountText('healed');
      },
    },
    {
      key: 'todayItems',
      label: '今日道具消耗',
      type: 'text',
      status: true,
      get: function () {
        return ledgerCountText('items');
      },
    },
    {
      key: 'goldUsedToday',
      label: '今日钻石消耗',
      type: 'text',
      status: true,
      get: function (c) {
        // 面板打开兜底读盘：功能未启用时也能看到上次持久化的当日已用；未读回前显 '—'（不谎报 0）
        goldLedger.ensureLoaded();
        if (!goldLedger.loaded()) return '—';
        var spent = Math.max(0, Math.ceil(goldLedger.get('goldSpent') || 0));
        var cap = Number(c && c.goldDailyCap) || 0;
        return cap > 0 ? '已用 ' + Math.min(spent, cap) + '/' + cap : '已用 ' + spent;
      },
    },
    {
      key: 'autoHealMatrix',
      label: '按军种选择',
      section: '自动治疗',
      type: 'matrixselect',
      codes: BASE_MTX.codes,
      matrix: BASE_MTX.matrix,
      rowOptions: [
        [
          { value: 0, label: '不治疗' },
          { value: 1, label: '只降级' },
          { value: 2, label: '降级合成' },
        ],
        [
          { value: 0, label: '不治疗' },
          { value: 1, label: '只降级' },
        ],
      ],
      onCellChange: function (map, code, mode) {
        applyAutoHealCell(map, code, mode);
      },
      hint: '普通行三档、雷神行两档（雷神不可合兵，无「降级合成」）；选中即生效，同军种两行降级联动。',
      secCollapsible: true,
      secCollapsed: true,
      secSummary: autoHealSummary,
    },
    {
      type: 'note',
      section: '自动治疗',
      text: '244 只带军种：同军种普通与雷神伤兵会一起降级，无法只挑一层；降级会改变部队规格，伤兵不再进入普通维修。',
      cls: 'qrd-warn',
    },
    {
      key: 'repairBase',
      label: '维修矩阵',
      section: '基地修理厂',
      type: 'matrixselect',
      codes: BASE_MTX.codes,
      matrix: BASE_MTX.matrix,
      hint: '每格选「不维修/普通维修/道具维修/钻石维修」。普通兵优先扣免费额度、超出扣材料；雷神兵直接扣材料。',
      secCollapsible: true,
      secCollapsed: true,
      secSummary: matrixSummary('repairBase', BASE_MTX.codes),
    },
    {
      key: 'repairCsb',
      label: '维修矩阵（仅雷神）',
      section: '战场抢修车间',
      type: 'matrixselect',
      codes: CSB_MTX.codes,
      matrix: CSB_MTX.matrix,
      hint: '跨服天梯赛战场医院，只收雷神。加速协议为全量，取各格最高档。',
      secCollapsible: true,
      secCollapsed: true,
      secSummary: matrixSummary('repairCsb', CSB_MTX.codes),
    },
    {
      key: 'repairAva',
      label: '维修矩阵',
      section: '无双修理厂',
      type: 'matrixselect',
      codes: AVA_MTX.codes,
      matrix: AVA_MTX.matrix,
      hint: '无双四模式（AVA/TM/大师赛/传奇小队）。修理免费、不耗材料，只按档位排队。',
      secCollapsible: true,
      secCollapsed: true,
      secSummary: matrixSummary('repairAva', AVA_MTX.codes),
    },
    {
      key: 'goldDailyCap',
      label: '钻石日上限',
      section: '加速预算',
      type: 'number',
      min: 0,
      step: 100,
      zeroUnlimited: true,
      placeholder: '不限',
      hint: '与状态栏「今日钻石消耗」对应：所有场地钻石加速共享的当日花销上限；留空或 0 = 不限。按服务器日界每日归零。',
    },
  ],
  // 未启用时 reactor 不会调 configure，但 registry 的「全量重推」每次都经 toModuleCfg：
  // 在此同步给引擎，关闭自动循环后战备坞按需执行仍沿用面板矩阵/加速方式。
  toModuleCfg: function (c) {
    var m = normalize(c);
    configureService(m);
    return m;
  },
  install: install,
  configure: configure,
  run: run,
});
