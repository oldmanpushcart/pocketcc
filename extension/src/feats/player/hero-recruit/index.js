/**
 * 英雄招募每日自动化（普通/高级/技能研究三池免费领取 + 高级池券消耗补足，reactor 说明书形态，直发不碰 UI）
 *
 * 玩法：每个游戏日内，普通招募按「当日剩余免费次数」、高级招募按「免费冷却到点」、技能研究按
 *   「当日已用次数 < 每日上限」判定有免费即发一次免费领取，循环排空到当日无可领；免费排空后，
 *   若高级池当日总抽数（hero2Today，含玩家手抽/免费抽）不足 2，再发券消耗单抽补足（每次发前现检
 *   高级招募券 2100002 余额≥1，券不足绝不发包——游戏侧券不足会弹钻石购买窗，脚本不复刻）。
 *   不花钻石（useDiamond 恒 false）。
 *
 * 协议（免费领取报文实证 dashcam rec/11819197501063/dashcam-rec-20261204T181949-英雄招募.ndjson；
 *   券消耗抽报文实证 dashcam rec/14179309129759/dashcam-rec-20261227T222810-14179309129759-1798381690843.part.ndjson）：
 *   861 HERO_GET_DATA，V1 send（dir=req:send），请求体恒 {} → 应答（JSON）携全部免费态字段 + hero2Today；
 *   862 HERO_RECRUIT，V1 send，免费领取体 {extractId,num:1,useDiamond:false,isFree:true,useHaveNum:false}
 *     → 应答 {rewards:[…]}（三池各领一次，全 isFree:true）；
 *   券消耗单抽体 {extractId:2,num:1,useDiamond:false,isFree:false,useHaveNum:false} → s:0 成功，
 *     +39ms 10401 PUSH_TOOL 推 2100002 余额 2421→2420（券足够时服务器收包自动扣券）；
 *     useHaveNum:true 是游戏面板底部「强制 isFree」的另一分支，与券消耗单抽无关，不用。
 *   池号 extractId：普通=1、高级=2、技能研究=4（doRecruit 第一参，即 EXTRACT 表主键）。
 *   发包池号非裸池号：游戏客户端 heroRecruit 发 UserData.getHeroPickConfig(池号)——该区若收到
 *     10921 PUSH_HERO_PICK_CONFIG 特殊池替换（实证 4402 区 1→111/2→121/4→131，itemId 不变），
 *     裸池号被服务器判 system_131823「数据错误」；本 feat 发前现读映射（pickSendId），无替换区原样。
 *   客户端限频：MsgIdSettings 对 862 配 cdTime=200ms，同命令连发不足间隔 NET.send 直接返回 false
 *     （4402 区实录 35ms 连发全被拦）；claimOnce 统一按 RECRUIT_SEND_GAP_MS  pacing。
 *   军级免费连抽（HeroController.getIsCanHeroFreeRecuitSweep）：task_relax_recruit 开关开启且
 *     UserData.VipLevel >= DATACONFIG[79088] 时，普通(1)/技能(4) 的剩余免费次数恰为 5 且 t=1，
 *     游戏把一次免费单抽改成一次 num:5,isFree:true（同一个 862，extractId 仍走 getHeroPickConfig）。
 *     资格不满足或剩余不为 5 → 原逐次 num:1；高级(2) 不参与。
 *     服务端五连口径未实证：num=5 的包一旦没成功，本游戏日该池降级回逐次 num:1（`sweepDown`），
 *     不拿未证实的形态硬闯，也不影响当日额度（剩余 5 时单抽恒合法）。
 *
 * 可领判据（逐字复刻游戏 HeroController.doRecruit 的 r=免费可用 分支，num=1 口径）：
 *   普通(1/200)：hero1FreeTodayNum>0 && hero1FreeEndTime<ServerTime；
 *   高级(2)：hero2FreeEndTime<ServerTime；
 *   技能(4)：DATACONFIG["20009"].value - heroSkillFreeTodayNum>0 && heroSkillFreeEndTime<ServerTime。
 *   三个 EndTime 均为 epoch 秒（客户端 `_heroSkillFreeEndTime=getProperty(e,…)` 直接与 ServerTime 比较，
 *   无 ×1000）。录制实证（rec/11981629951662，11-11 连领）：每领一次该池服务器把 EndTime 推到
 *   now+300s（普通/技能 5 分钟冷却）、now+86400s（高级）；无冷却时为哨兵 300（远小于 epoch，恒判已过点）。
 *
 * 「关闭领取界面」：本 feat 经 pocketcc.net 直发，target=null、不带游戏 per-request 回调，
 *   游戏不会打开招募面板 / 结果弹窗（弹窗由打开面板那次请求的回调触发，我们没走那条路），
 *   因此无需额外关窗；这是最干净的合规路径（只读 + 发包，不 OpenUI、不改写游戏本地数据）。
 *
 * 调度（A 族 createCycle，全本地可重放读 + 每拍先查 861 再领）：
 *   - 每轮先 861 现读权威免费态（服务端为准，手动领/冷却回写都自然反映），据此排空；
 *     现读后即 pokePanel，把含冷却态的快照刷进面板，不因「无领可排」的轮次停在旧快照；
 *   - 本轮领到/被拒 → CLAIM_GAP_MS 短间隔再读续领（旧快照可能已过时，以新 861 认冷却）；
 *     领取成功后先再现读一次 861 取「领后权威态」刷新状态行，再排下一拍；
 *   - 无可领 → 睡到「三池冷却到点」与「本地日界」最早者：普通/技能每次领取后 5 分钟冷却，
 *     余量未用完时按各自 EndTime 逐拍唤醒（当日 5 次 / 上限内逐次领完），高级 24h，日界兜底；
 *     某池仍有额度却读不到未来冷却点（epoch 缺失/漂移）→ IDLE 巡检兜底，绝不睡成整天空转；
 *   - 免费排空后接高级券补：hero2Today<2 且券余≥1 则发一抽（每拍至多一抽），成功走 CLAIM_GAP 续拍；
 *     被拒连拒 ≥3 退 IDLE×2；券不足/计数缺字段 → 本拍不补，随巡检/日界重读纠偏；
 *   - 861 读不到（数据未就绪 / 被拒）→ IDLE 巡检；连续被拒 3 次 → 退 IDLE×2；
 *     861 在途（含玩家手点开招募面板时游戏自发）→ BUSY_RETRY_MS 短重试，不与读取失败同待遇。
 *   不行军不参战，offInCombat:false（领免费是商店侧动作，战斗语义无需下线）。
 *
 * 已知边界：技能研究每日上限取 DATACONFIG["20009"]；若该配置缺读（cap=0）则技能池判「不可判定」不自动领
 *   （宁可不领，绝不误发），其余两池不受影响。v1 只覆盖普通/高级/技能研究三池，PK 池/优先池（extractId 9/200/…）不领。
 *   高级券补口径=服务器 hero2Today（含手抽），缺字段判「不可判定」当拍不补（券误耗不可回）；每拍至多一抽，
 *   下一拍重读 861 + 现检券余再补（同拍连发时背包 10401 推送未必落账，防超耗）。
 *   当日累计「已领 N」为内存态、跨 reload 清零，仅作面板反馈；真正是否还有免费以每轮 861 服务端权威为准。
 */
import { CODE_NOT_SENT, rejectText, safeParse, sleep, todayStr } from '../../../core/util.js';
import { createLog } from '../../../core/log.js';
import { gameData, gameConf } from '../../../core/game-api.js';
import { userData } from '../../../core/acl-engine.js';
import { reactor } from '../../../core/reactor.js';
import { createCycle } from '../../../core/cycle.js';
import { bus, EVT } from '../../../core/bus.js';
import { item } from '../../../core/item.js';
import {
  CMD_HERO_GET_DATA,
  CMD_HERO_RECRUIT,
  EXTRACT_NORMAL,
  EXTRACT_ADVANCED,
  EXTRACT_SKILL,
  CONFIG_SKILL_FREE_CAP,
  CONFIG_FREE_SWEEP_VIP,
  FUNCTION_TASK_RELAX_RECRUIT,
  FREE_SWEEP_DRAWS,
  SUPPORTED_EXTRACTS,
  ITEM_ADVANCED_TICKET,
  ADV_DAILY_TARGET,
} from './constants.js';

/** @type {ReturnType<createLog>} 模块日志器（tag=HERO-RECRUIT） */
const log = createLog('HERO-RECRUIT');

/** @type {number} 本轮领到后的续领短间隔（毫秒）：留给服务端回写今日剩余，再现读排空 */
const CLAIM_GAP_MS = 1000 * 5;

/** @type {number} 数据未就绪 / 无可领兜底时的巡检间隔（毫秒） */
const IDLE_TICK_MS = 1000 * 60 * 15;

/** @type {number} 861 在途时的短重试间隔（毫秒）：等在手请求收尾，不当作数据未就绪大睡 */
const BUSY_RETRY_MS = 1000 * 30;

/** @type {number} 池冷却到点后额外缓冲（毫秒），避开服务器结算时序 */
const COOLDOWN_BUFFER_MS = 1000 * 20;

/** @type {number} 相邻两次 862 发包最小间隔（毫秒）：游戏 MsgIdSettings 对 862 配 cdTime=200，
 *   同命令间隔不足时 NetMgr.send 直接返回 false（报文不上线），4402 区实录实证 35ms 连发全被拦 */
const RECRUIT_SEND_GAP_MS = 260;

/** @type {number} 日切唤醒缓冲（毫秒），对齐矿洞/每日补给的日界留白口径 */
const DAY_ROLL_BUFFER_MS = 1000 * 60 * 5;

/** @type {number} 日界兜底的最小睡眠（毫秒）：正常算出的日界延迟恒 ≥ DAY_ROLL_BUFFER_MS，
 *   此下限只兜时钟漂移导致的退化值，防相邻两拍狂打 861。绝不拿 IDLE_TICK_MS 当下限——
 *   那样「零点前十几分钟的那一拍」会把日界唤醒推到上一拍+15min（实证 23:54 拍 → 00:09:11 才醒，
 *   用户 00:08:51 手动领完，免费额度被抢跑）。 */
const DAY_ROLL_MIN_MS = 1000 * 60;

/** @type {number} 普通招募每日免费总次数（hero1FreeTodayNum 满值口径；竞品 doRecruit 以 M==5 判满，实证 5 次/日） */
const NORMAL_FREE_DAILY = 5;

/** @type {number} 单睡上界（毫秒）：长冷却/长日界切成多拍，每拍只做一次 861 权威复核（读接口、零写操作），防超长定时器漂移 */
const WAIT_CAP_MS = IDLE_TICK_MS * 8;

/** @type {object|null} 网络底座（promise 封装 pocketcc.net） */
var net = null;

/** @type {object|null} reactor 上下文；alive() 反映运行态 */
var ctxRef = null;

/** @type {{normal:boolean,advanced:boolean,skill:boolean}} 运行态模块配置（configure 灌入 toModuleCfg 产物） */
var mcfg = { normal: true, advanced: true, skill: true };

/** @type {number} 连续被服务器拒绝次数，达阈值后退巡检；任一成功即清零 */
var rejectStreak = 0;

/** @type {Object<number,number>} 各池连续被服务器拒绝次数（key=extractId），仅用于日志降噪；任一成功即清该池计数 */
var rejectByPool = {};

/** @type {Object<number,boolean>} 军级免费五连降级标记（key=extractId，跨日清零）：num=5 的包一旦没成功就退回逐次单抽，
 *   不拿「服务端五连口径未实证」的分支硬闯。剩余免费仍是 5 时单抽恒合法，降级不影响当日额度。 */
var sweepDown = {};

/** @type {number} 高级券抽连续被拒次数（与免费领 rejectStreak 分账），达阈值后退巡检；任一成功即清零 */
var advRejectStreak = 0;

/** @type {number} 单池连拒超过此数后，被拒日志降为 debug（不再 info 刷屏；排程不靠它，冷却 epoch 已精确唤醒） */
const REJECT_LOG_ESCALATE = 3;

/** @type {{day:string,n:number}} 本游戏日累计成功领取抽数（免费五连一次计 5；内存态，仅反馈，跨 reload 清零） */
var claimed = { day: '', n: 0 };

/** @type {object|null} 最近一次 861 应答解析结果（供面板只读行现算，零额外发包） */
var lastInfo = null;

/**
 * 功能是否仍在运行（cycle 与在飞流程的存活判定）
 * @returns {boolean}
 */
function aliveFn() {
  return ctxRef ? ctxRef.alive() : false;
}

/** 面板只读行就地重算（不带 rebuild；面板关着时早退，零开销，口径同 mine-cave pokePanel） */
function pokePanel() {
  bus.emit(EVT.UI_REFRESH);
}

// ── 纯判据（无副作用，可单测；now=服务器秒、cap=技能每日上限）─────────────
/**
 * 数值安全取（缺字段/NaN → 0）。
 * @param {*} v 原值
 * @returns {number}
 */
function num(v) {
  var n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * 向下取整并夹进 [lo, hi]（NaN 按 lo 处理）。
 * @param {*} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
function clampInt(v, lo, hi) {
  var n = Math.floor(num(v));
  return n < lo ? lo : n > hi ? hi : n;
}

/**
 * 军级免费五连资格（纯函数）。逐字对齐游戏 HeroController.getIsCanHeroFreeRecuitSweep：
 *   FunctionKey.task_relax_recruit 开关打开，且 UserData.VipLevel >= DATACONFIG 79088。
 * 字段缺失/非数字时返回 false（不拿缺字段推断成「已经满足」）。
 * @param {boolean} featureOn 功能开关 task_relax_recruit
 * @param {*} vipLevel UserData.VipLevel 原值
 * @param {*} thresholdRaw DATACONFIG 79088 原值
 * @returns {boolean}
 */
export function canFreeSweep(featureOn, vipLevel, thresholdRaw) {
  if (!featureOn) return false;
  if (vipLevel == null || String(vipLevel).trim() === '') return false;
  if (thresholdRaw == null || String(thresholdRaw).trim() === '') return false;
  var vip = Number(vipLevel);
  var need = Number(thresholdRaw);
  return Number.isFinite(vip) && Number.isFinite(need) && vip >= need;
}

/**
 * 技能研究剩余免费次数；字段缺失/非法或每日上限无效时回 null（不是 0）。
 * @param {object|null} d 861 应答
 * @param {*} cap DATACONFIG 20009 每日免费上限
 * @returns {number|null}
 */
function skillFreeRemain(d, cap) {
  if (!d) return null;
  var c = Number(cap);
  if (!Number.isFinite(c) || c <= 0) return null;
  var raw = d.heroSkillFreeTodayNum;
  if (raw == null || raw === '') return null;
  var used = Number(raw);
  return Number.isFinite(used) ? c - used : null;
}

/**
 * 该池本次免费领取的抽数：资格满足且剩余免费次数恰为 5 → 5；否则一律 1。
 *   普通=hero1FreeTodayNum；技能=cap(20009)-heroSkillFreeTodayNum；高级不在军级连抽分支内。
 * @param {number} extractId 池号（1 普通 / 2 高级 / 4 技能）
 * @param {object|null} d 861 应答
 * @param {*} cap DATACONFIG 20009 每日免费上限
 * @param {boolean} eligible 军级免费五连资格
 * @returns {number}
 */
export function freeRecruitNum(extractId, d, cap, eligible) {
  if (!eligible) return 1;
  if (extractId === EXTRACT_NORMAL) {
    return d && num(d.hero1FreeTodayNum) === FREE_SWEEP_DRAWS ? FREE_SWEEP_DRAWS : 1;
  }
  if (extractId === EXTRACT_SKILL && skillFreeRemain(d, cap) === FREE_SWEEP_DRAWS) {
    return FREE_SWEEP_DRAWS;
  }
  return 1;
}

/**
 * 面板原始配置 → 归一化运行时配置（toModuleCfg 产出；configure 只整体赋值、绝不二次归一）。
 * 三池默认开（缺键/非法回落 true，与 defaults 一致）；enabled 由 registry 追加、此处不读。
 * @param {object} [raw] 面板 cfg
 * @returns {{normal:boolean,advanced:boolean,skill:boolean}}
 */
function normalize(raw) {
  var c = raw || {};
  return {
    normal: c.normal !== false,
    advanced: c.advanced !== false,
    skill: c.skill !== false,
  };
}

/**
 * 组装一次免费领取请求体——逐键对齐录制（键序 extractId,num,useDiamond,isFree,useHaveNum；isFree 恒 true）。
 * num 默认 1（原录制）；军级免费连抽资格满足时由调用方传 5（游戏同样只改 num）。
 * @param {number} extractId 池号
 * @param {number} [draws] 抽数（默认 1）
 * @returns {{extractId:number,num:number,useDiamond:boolean,isFree:boolean,useHaveNum:boolean}}
 */
function recruitBody(extractId, draws) {
  return {
    extractId: extractId,
    num: draws === FREE_SWEEP_DRAWS ? FREE_SWEEP_DRAWS : 1,
    useDiamond: false,
    isFree: true,
    useHaveNum: false,
  };
}

/**
 * 组装一次高级池券消耗单抽请求体——逐键对齐录制（isFree/useHaveNum/useDiamond 恒 false、num 恒 1；
 *   num:2 的扣券/上限语义未实证，只按录制发单抽）。
 * @returns {{extractId:number,num:number,useDiamond:boolean,isFree:boolean,useHaveNum:boolean}}
 */
export function paidRecruitBody() {
  return {
    extractId: EXTRACT_ADVANCED,
    num: 1,
    useDiamond: false,
    isFree: false,
    useHaveNum: false,
  };
}

/**
 * 高级池券补还差几抽（纯函数）：目标 - hero2Today（含手抽/免费抽）。
 *   hero2Today 缺字段/空串 = 不可判定返 null（宁可不发，券误耗不可回）；达标/超额返 ≤0。
 * @param {object|null} d 861 应答
 * @param {number} target 每日目标总抽数
 * @returns {number|null}
 */
export function advNeed(d, target) {
  if (!d || d.hero2Today == null || d.hero2Today === '') return null;
  return target - num(d.hero2Today);
}

/**
 * 面板高级段文案「已抽/目标」（纯函数，单测直驱）：hero2Today 超目标按目标钳位；缺快照/缺字段 → '—'。
 * @param {object|null} d 861 应答
 * @param {number} target 每日目标总抽数
 * @returns {string}
 */
export function advText(d, target) {
  var need = advNeed(d, target);
  if (need === null) return '—';
  return Math.min(target, Math.max(0, target - need)) + '/' + target;
}

/**
 * 普通招募有免费：当日剩余次数>0 且（复刻游戏）免费时刻已过。
 * 军级免费连抽资格满足且剩余恰为 5 时，游戏 doRecruit/UI 会直接按免费五抽点亮（不看 EndTime）。
 * @param {object} d 861 应答
 * @param {number} now 服务器秒
 * @param {boolean} [sweepEligible] 军级免费五连资格
 * @returns {boolean}
 */
function normalReady(d, now, sweepEligible) {
  if (sweepEligible && freeRecruitNum(EXTRACT_NORMAL, d, 0, true) === FREE_SWEEP_DRAWS) return true;
  return num(d.hero1FreeTodayNum) > 0 && num(d.hero1FreeEndTime) < now;
}

/**
 * 高级招募有免费：hero2FreeEndTime（epoch 秒）落在过去 → 冷却已过。
 * 要求 >0：缺字段/0 视作不可判定，宁可不领。
 * @param {object} d 861 应答
 * @param {number} now 服务器秒
 * @returns {boolean}
 */
function advancedReady(d, now) {
  var v = num(d.hero2FreeEndTime);
  return v > 0 && v < now;
}

/**
 * 技能研究有免费：cap>0 且 今日已用 < 上限 且（复刻游戏）免费时刻已过。
 * 军级免费连抽资格满足且剩余恰为 5 时，游戏 doRecruit/UI 会直接按免费五抽点亮（不看 EndTime）。
 * @param {object} d 861 应答
 * @param {number} now 服务器秒
 * @param {number} cap DATACONFIG 20009 每日上限
 * @param {boolean} [sweepEligible] 军级免费五连资格
 * @returns {boolean}
 */
function skillReady(d, now, cap, sweepEligible) {
  if (sweepEligible && freeRecruitNum(EXTRACT_SKILL, d, cap, true) === FREE_SWEEP_DRAWS) {
    return true;
  }
  return cap > 0 && num(d.heroSkillFreeTodayNum) < cap && num(d.heroSkillFreeEndTime) < now;
}

/**
 * 池行为表：extractId → 面板开关键/标签/可领判据。遍历顺序走 constants 的 SUPPORTED_EXTRACTS，
 * 单点维护池覆盖集，避免「加池只补常量忘加判据」或两处顺序漂移。
 * @type {Object<number, {key:string, label:string, ready:function}>}
 *   （normalReady/advancedReady 接 (d,now,sweepEligible)；skillReady 接 (d,now,cap,sweepEligible)，由 planPools 分派）
 */
const POOL_BEHAVIOR = {
  [EXTRACT_NORMAL]: { key: 'normal', label: '普通', ready: normalReady },
  [EXTRACT_ADVANCED]: { key: 'advanced', label: '高级', ready: advancedReady },
  [EXTRACT_SKILL]: { key: 'skill', label: '技能研究', ready: skillReady },
};

/**
 * 明日 0 点 epoch 秒（服务器时钟按本地日历取整）；高级「今日已领」判据的日界锚。
 * @returns {number}
 */
function nextDayStartSec() {
  var d = new Date(gameData.serverTime() * 1000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0).getTime() / 1000;
}

/**
 * 今日「已领/应领」额度文案（纯函数，单测直驱）。
 *   应领 = 普通 NORMAL_FREE_DAILY + 技能 cap + 高级 1（冷却制一天至多一次）；只计启用中的池。
 *   已领 = 普通 (满值-剩余) + 技能已用 + 高级（下次免费时刻落在明日 0 点后 ⇒ 今日的 1 次已用掉）。
 *   快照未到 / 技能上限缺读 → '—'（不拿 0 冒充进度）。
 * @param {object} d 861 应答
 * @param {number} cap 技能每日上限（DATACONFIG 20009）
 * @param {number} nextDaySec 明日 0 点 epoch 秒
 * @param {{normal:boolean, advanced:boolean, skill:boolean}} enabled 启用中的池
 * @returns {string}
 */
export function claimQuota(d, cap, nextDaySec, enabled) {
  if (!d) return '—';
  if (enabled.skill && cap <= 0) return '—'; // 技能上限读不到：分母不可信，整行不出数
  var total = 0;
  var done = 0;
  if (enabled.normal) {
    total += NORMAL_FREE_DAILY;
    done += clampInt(NORMAL_FREE_DAILY - num(d.hero1FreeTodayNum), 0, NORMAL_FREE_DAILY);
  }
  if (enabled.skill) {
    total += cap;
    done += clampInt(num(d.heroSkillFreeTodayNum), 0, cap);
  }
  if (enabled.advanced) {
    total += 1;
    var end = num(d.hero2FreeEndTime);
    if (end > 0 && end >= nextDaySec) done += 1; // 冷却推到明日的免费：今日的 1 次已用
  }
  return done + '/' + total;
}

/**
 * 据模块配置 + 权威免费态，按 SUPPORTED_EXTRACTS 顺序列出本轮该领的池（已开且判可领）。
 * @param {{normal:boolean, advanced:boolean, skill:boolean}} cfg 模块配置
 * @param {object} d 861 应答
 * @param {number} now 服务器秒
 * @param {number} cap 技能每日上限
 * @param {boolean} [sweepEligible] 军级免费五连资格（true 且剩余恰 5 时 num=5）
 * @returns {Array<{extractId:number,label:string,num:number}>}
 */
function planPools(cfg, d, now, cap, sweepEligible) {
  var out = [];
  if (!d) return out;
  SUPPORTED_EXTRACTS.forEach(function (id) {
    var def = POOL_BEHAVIOR[id];
    var ready =
      id === EXTRACT_SKILL
        ? skillReady(d, now, cap, sweepEligible)
        : def && def.ready(d, now, sweepEligible);
    if (def && cfg[def.key] && ready)
      out.push({
        extractId: id,
        label: def.label,
        num: freeRecruitNum(id, d, cap, sweepEligible),
      });
  });
  return out;
}

/**
 * 指定池的冷却剩余毫秒（供择时；无冷却/不可判定/余量已领完 → 0 不参与）。
 *   录制实证：每次领取后服务器把该池 EndTime 推到 now+300s（普通/技能）或 now+86400s（高级）。
 *   normal 还要求当日剩余次数>0、skill 要求已用<上限——余量领完只等日界，不再空醒。
 * @param {object} d 861 应答
 * @param {number} now 服务器秒
 * @param {number} cap 技能每日上限
 * @param {'normal'|'advanced'|'skill'} key 池键
 * @returns {number} 毫秒
 */
function poolCooldownMs(d, now, cap, key) {
  var v;
  if (key === 'normal') {
    if (num(d && d.hero1FreeTodayNum) <= 0) return 0;
    v = num(d.hero1FreeEndTime);
  } else if (key === 'skill') {
    if (cap <= 0 || num(d && d.heroSkillFreeTodayNum) >= cap) return 0;
    v = num(d.heroSkillFreeEndTime);
  } else {
    v = num(d && d.hero2FreeEndTime);
  }
  return v > now ? (v - now) * 1000 + COOLDOWN_BUFFER_MS : 0;
}

/**
 * 是否「已开池仍有今日额度，却读不到未来冷却点」（epoch 缺失/0/漂移）→ 须 IDLE 巡检兜底而非长睡。
 * 高级不在此列：到点即领、无次数列，缺数据交由日界重读自然反映。
 * 仅在 idleDelay 无任何冷却候选时调用：此时仍有额度 ⇒ 该池 epoch 必不在未来，属缺读。
 * @param {{normal:boolean,advanced:boolean,skill:boolean}} cfg 模块配置
 * @param {object} d 861 应答
 * @param {number} cap 技能每日上限
 * @returns {boolean}
 */
function hasQuotaButNoEpoch(cfg, d, cap) {
  if (!d) return false;
  if (cfg.normal && num(d.hero1FreeTodayNum) > 0) return true;
  if (cfg.skill && cap > 0 && num(d.heroSkillFreeTodayNum) < cap) return true;
  return false;
}

/**
 * 睡到下一个日界 + 缓冲（普通/技能的日切重置点）；封顶 26h 防时钟异常超睡、下限 DAY_ROLL_MIN_MS 防抖动。
 *   与 claimed.day（todayStr(serverTime)）、nextDayStartSec 同锚：服务器时钟按本地日历取整，
 *   不读本地墙钟——本机时钟偏差时三者不会错位。
 * @param {number} [nowSec] 服务器秒（缺省现读 gameData.serverTime；idleDelay 传入本拍已取的 now，口径同源）
 * @returns {number} 毫秒
 */
function dayRollDelay(nowSec) {
  var now = (nowSec == null ? gameData.serverTime() : nowSec) * 1000;
  var d = new Date(now);
  var next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0);
  var ms = next.getTime() - now + DAY_ROLL_BUFFER_MS;
  return Math.min(Math.max(ms, DAY_ROLL_MIN_MS), 1000 * 60 * 60 * 26);
}

/**
 * 无可领时的择时：取「三池冷却到点」与「本地日界」最早者，封顶 WAIT_CAP_MS（纯本地读零发包）。
 *   普通/技能余量未用完时按各自 EndTime 唤醒（≈5min/次逐拍领完），高级按 24h 冷却，日界兜底重置；
 *   读不到任何未来冷却点但仍有额度的池（epoch 缺失/漂移）→ IDLE 巡检兜底，不睡成整天空转。
 * @param {{normal:boolean,advanced:boolean,skill:boolean}} cfg 模块配置
 * @param {object} d 861 应答
 * @param {number} now 服务器秒
 * @param {number} cap 技能每日上限
 * @returns {number} 毫秒
 */
function idleDelay(cfg, d, now, cap) {
  var cands = [];
  ['normal', 'advanced', 'skill'].forEach(function (key) {
    if (!cfg[key]) return;
    var cd = poolCooldownMs(d, now, cap, key);
    if (cd > 0) cands.push(cd);
  });
  if (cands.length) {
    cands.push(dayRollDelay(now));
    return Math.min(Math.min.apply(null, cands), WAIT_CAP_MS);
  }
  var probe = hasQuotaButNoEpoch(cfg, d, cap) ? IDLE_TICK_MS : dayRollDelay(now);
  return Math.min(probe, WAIT_CAP_MS);
}

// ── 配置读 ────────────────────────────────────────────────────────────
/**
 * 读技能研究每日免费上限（DATACONFIG["20009"]，兼容 "N"/"N|…" 串）；缺读返 0（判不可判定，不领）。
 * @returns {number}
 */
function readSkillCap() {
  var raw;
  try {
    raw = gameConf.dataConfig(CONFIG_SKILL_FREE_CAP);
  } catch (e) {
    return 0;
  }
  var s = String(raw == null ? '' : raw)
    .split(/[|,]/)[0]
    .trim();
  var n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * 当前账户是否具备军级免费连抽资格（每轮现读，不缓存）：
 *   gameData.functionOn('task_relax_recruit') 且 UserData.VipLevel >= DATACONFIG 79088。
 * 任一读取异常/缺字段 → false（保持原来的逐次单抽路径，绝不误发五抽）。
 * @returns {boolean}
 */
function readFreeSweepEligible() {
  try {
    var u = userData();
    return canFreeSweep(
      gameData.functionOn(FUNCTION_TASK_RELAX_RECRUIT),
      u && u.VipLevel,
      gameConf.dataConfig(CONFIG_FREE_SWEEP_VIP),
    );
  } catch (e) {
    return false;
  }
}

// ── 发包 ──────────────────────────────────────────────────────────────
/**
 * 现读一次 861 权威免费态。V1 send 应答 data 可能是 JSON 串，自行解析；不可得返 null。
 *   861 在途（含玩家手点开招募面板时游戏自发）→ 返回 {__busy:true}：这是「等对方收尾」而非
 *   「数据未就绪」，cycleRun 短重试，不得与读取失败一起走 15 分钟巡检。
 * @returns {Promise<object|null>} 业务应答；{__busy:true} 表示在途；null 读不到
 */
async function fetchFreeInfo() {
  if (net.isSending(CMD_HERO_GET_DATA)) return { __busy: true };
  var ret;
  try {
    ret = await net.send(CMD_HERO_GET_DATA, {});
  } catch (e) {
    log.warn('cmd 861 send threw: %s', e && e.message);
    return null;
  }
  if (!ret || !ret.ok) {
    if (ret) log.debug('861 not ok code=%s reason=%s', ret.code, rejectText(ret) || '-');
    return null;
  }
  var d = typeof ret.data === 'string' ? safeParse(ret.data) : ret.data;
  return d && typeof d === 'object' ? d : null;
}

/**
 * 特殊替换期的发包池号：服务器经 10921 PUSH_HERO_PICK_CONFIG 下发池替换表（EXTRACT.type → spId，
 *   实证 4402 区 1→111/2→121/4(type3)→131）后，游戏客户端 heroRecruit 一律发 getHeroPickConfig(池号)；
 *   发裸池号服务器判 system_131823「数据错误」。无替换区 getHeroPickConfig 原样回池号，天然兼容。
 *   现读不缓存：替换表随推送热更，且跨区迁城时 UserData 整对象替换。取不到/异常回落裸池号。
 * @param {number} extractId 本地池号（1/2/4）
 * @returns {number} 实际应上线的池号
 */
function pickSendId(extractId) {
  try {
    var u = userData();
    if (u && typeof u.getHeroPickConfig === 'function') {
      var v = Number(u.getHeroPickConfig(extractId));
      if (Number.isFinite(v) && v > 0) return v;
    }
  } catch (e) {
    /* 业务模块未就位：回落裸池号 */
  }
  return extractId;
}

/** @type {number} 上一次 862 发包后允许再发的时刻（Date.now 毫秒，见 RECRUIT_SEND_GAP_MS） */
var nextSendAt = 0;

/**
 * 发一次 862 单抽（免费领取 / 券消耗抽共用发包骨架）。永不 reject；ret.ok 即服务器接受本次领取。
 *   池号经 pickSendId 现映射；相邻两包按 RECRUIT_SEND_GAP_MS 限速（sleep 被 pause 打断则不发包）。
 * @param {object} body 请求体（recruitBody/paidRecruitBody 产物）
 * @returns {Promise<{claimed:boolean, code:number, reason?:string}>}
 */
async function claimOnce(body) {
  var wait = nextSendAt - Date.now();
  if (wait > 0) await sleep(wait, ctxRef && ctxRef.signal);
  if (!aliveFn()) return { claimed: false, code: CODE_NOT_SENT };
  var sendBody = body;
  var sid = pickSendId(body.extractId);
  if (sid !== body.extractId) {
    sendBody = Object.assign({}, body);
    sendBody.extractId = sid; // 键位/键序不变，仅池号换成替换生效后的 spId
  }
  nextSendAt = Date.now() + RECRUIT_SEND_GAP_MS;
  var ret;
  try {
    ret = await net.send(CMD_HERO_RECRUIT, sendBody);
  } catch (e) {
    log.warn('cmd 862 send threw (extractId=%d): %s', sendBody.extractId, e && e.message);
    return { claimed: false, code: CODE_NOT_SENT };
  }
  if (!ret) return { claimed: false, code: CODE_NOT_SENT };
  var d = typeof ret.data === 'string' ? safeParse(ret.data) : ret.data;
  var ok = !!ret.ok && !!d;
  return { claimed: ok, code: ret.code, reason: ret.reason };
}

/**
 * 军级免费五连降级：num=5 的包一旦没成功（服务器拒收/未上线）就置本日该池退回逐次单抽。
 *   为何必须降级：sweep 判据按游戏源码绕过了 `*FreeEndTime`，若五连口径在服务端不成立，
 *   「剩余仍 5 且冷却未到」的窗口里会按 CLAIM_GAP 反复重发；降成 num=1 后这一包必然合法
 *   （剩余免费恰 5，单抽一定领得到），861 剩余数随之下移，窗口自然关闭。
 * @param {number} extractId 池号
 */
function degradeSweep(extractId) {
  if (sweepDown[extractId]) return;
  sweepDown[extractId] = true;
  log.info(
    'hero-recruit extractId=%d 军级免费五连未成功，本游戏日退回逐次单抽（剩余免费仍以 861 服务端为准）。',
    extractId,
  );
}

/**
 * 高级池券补：hero2Today（含手抽/免费抽）未达目标时发一次券消耗单抽。每拍至多一抽——
 *   发后 10401 券余推送未必落账，同拍连发有超耗风险，下一拍重读 861 + 现检券余再补。
 * @param {object} d 本轮最新 861 快照
 * @returns {Promise<boolean>} 本拍是否发成一次券抽
 */
async function topUpAdvanced(d) {
  var need = advNeed(d, ADV_DAILY_TARGET);
  if (need === null) {
    log.debug('861 resp missing hero2Today, advanced top-up indeterminate, skip this tick.');
    return false;
  }
  if (need <= 0) {
    advRejectStreak = 0;
    return false;
  }
  var tickets = item.amount(ITEM_ADVANCED_TICKET);
  if (tickets < 1) {
    log.debug(
      'advanced top-up skipped: ticket %d amount=%d, probe next cycle.',
      ITEM_ADVANCED_TICKET,
      tickets,
    );
    return false;
  }
  if (net.isSending(CMD_HERO_RECRUIT)) {
    log.debug('862 in flight (manual recruit?), defer advanced top-up.');
    return false;
  }
  var r = await claimOnce(paidRecruitBody());
  if (!aliveFn()) return false;
  if (r.claimed) {
    advRejectStreak = 0;
    log.info(
      'hero-recruit 高级券抽成功（今日 %d/%d，发前券余 %d）。',
      num(d.hero2Today) + 1,
      ADV_DAILY_TARGET,
      tickets,
    );
    return true;
  }
  if (r.code === CODE_NOT_SENT) {
    log.debug('hero-recruit 高级券抽本拍未发包（限速/在途），不计连拒。');
    return false;
  }
  advRejectStreak++;
  var msg = 'hero-recruit 高级券抽被拒(连拒 #%d). code=%s;reason=%s';
  if (advRejectStreak >= REJECT_LOG_ESCALATE)
    log.debug(msg, advRejectStreak, r.code, rejectText(r) || '-');
  else log.info(msg, advRejectStreak, r.code, rejectText(r) || '-');
  return false;
}

// ── 主流程 ────────────────────────────────────────────────────────────
/** cycle 单轮：现读 861 → 排空本轮所有判可领的免费池（每池一次）→ 高级券补至多一抽 → 按新态/冷却排下拍。 */
async function cycleRun() {
  if (!aliveFn()) return 0;
  var now = gameData.serverTime();
  var day = todayStr(now);
  if (day !== claimed.day) {
    claimed.day = day;
    claimed.n = 0;
    rejectByPool = {};
    sweepDown = {};
  }
  var cap = readSkillCap();
  var d = await fetchFreeInfo();
  if (!aliveFn()) return 0;
  if (d && d.__busy) {
    log.debug('861 in flight, retry in %ds.', BUSY_RETRY_MS / 1000);
    return BUSY_RETRY_MS;
  }
  if (!d) {
    lastInfo = null;
    return rejectStreak >= 3 ? IDLE_TICK_MS * 2 : IDLE_TICK_MS;
  }
  lastInfo = d;
  pokePanel(); // 每轮现读后即把权威免费态（含各池冷却 epoch）刷进面板，避免「无领可排」的轮次里状态停在旧快照

  var sweepEligible = readFreeSweepEligible();
  var pools = planPools(mcfg, d, now, cap, sweepEligible);
  var claimedAny = false;
  for (var i = 0; i < pools.length; i++) {
    var p = pools[i];
    var draws = sweepDown[p.extractId] ? 1 : p.num;
    var r = await claimOnce(recruitBody(p.extractId, draws));
    if (!aliveFn()) return 0;
    if (r.claimed) {
      claimedAny = true;
      delete rejectByPool[p.extractId];
      rejectStreak = 0;
      claimed.n += draws;
      log.info(
        'hero-recruit 领取 %s(extractId=%d,num=%d) 成功，今日累计 %d。',
        p.label,
        p.extractId,
        draws,
        claimed.n,
      );
    } else if (r.code === CODE_NOT_SENT) {
      // 未上线（限速被打断/在途折叠/通道异常）：既非服务器拒绝也不该计连拒，下拍自然重试
      if (draws > 1) degradeSweep(p.extractId);
      log.debug('hero-recruit %s(extractId=%d) 本拍未发包，不计连拒。', p.label, p.extractId);
    } else {
      if (draws > 1) degradeSweep(p.extractId);
      rejectStreak++;
      var rk = (rejectByPool[p.extractId] = (rejectByPool[p.extractId] || 0) + 1);
      var rejectMsg = 'hero-recruit %s(extractId=%d) 免费被拒(本池连拒 #%d). code=%s;reason=%s';
      if (rk >= REJECT_LOG_ESCALATE)
        log.debug(rejectMsg, p.label, p.extractId, rk, r.code, rejectText(r) || '-');
      else log.info(rejectMsg, p.label, p.extractId, rk, r.code, rejectText(r) || '-');
    }
  }

  // 领取后即时刷新：再现读一次 861 取「领后权威态」（剩余次数已减、*FreeEndTime 已推到未来冷却点），
  //   让状态行从「领前快照」当场翻成领后口径，不必等下一拍。读不到（在飞/结算时序）保留旧快照，
  //   由下方 CLAIM_GAP 续拍再读纠偏；同时高级券补必须以领后 hero2Today 为准——旧值判需补会多耗券。
  var advInfo = d;
  var advAllowed = true;
  if (claimedAny) {
    var fresh = await fetchFreeInfo();
    if (!aliveFn()) return 0;
    if (fresh && !fresh.__busy) {
      lastInfo = fresh;
      advInfo = fresh;
    } else {
      advAllowed = false;
    }
    pokePanel();
  }
  var advDone = advAllowed ? await topUpAdvanced(advInfo) : false;
  if (!aliveFn()) return 0;

  if (claimedAny || advDone) return CLAIM_GAP_MS; // 本轮有动作 → 短间隔重读权威态续拍
  if (pools.length) {
    // 本轮无成功、有池被拒（旧快照可能已过时）→ 短间隔再读 861 认冷却；
    // 连续被拒 3 次视为口径不明，退 30min 巡检。
    if (rejectStreak < 3) return CLAIM_GAP_MS;
    return IDLE_TICK_MS * 2;
  }
  if (advRejectStreak >= REJECT_LOG_ESCALATE) return IDLE_TICK_MS * 2; // 券补连拒（限额/风控类）→ 退巡检
  var idle = idleDelay(mcfg, d, now, cap);
  // 高级仍缺额而券不足 → 长睡不得越过巡检档（券会经邮件/兑换中途回补）
  if (advNeed(d, ADV_DAILY_TARGET) > 0 && item.amount(ITEM_ADVANCED_TICKET) < 1)
    idle = Math.min(idle, IDLE_TICK_MS);
  return idle;
}

const cycle = createCycle({ log: log, alive: aliveFn, run: cycleRun, fallback: IDLE_TICK_MS });

/**
 * 安装：取网络底座。缺失即失败（reactor 不会激活）。
 * @param {object} ctx reactor 上下文
 * @returns {boolean}
 */
function install(ctx) {
  ctxRef = ctx;
  net = ctx.net;
  if (!net || !net.install()) {
    log.warn('install failed: pocketcc.net unavailable');
    net = null;
    return false;
  }
  log.info('installed.');
  return true;
}

/**
 * 配置灌入：整体接收 toModuleCfg 归一化产物（绝不二次归一）；运行中即时唤醒一轮重判范围。
 * @param {object} cfg 模块配置
 */
function configure(cfg) {
  mcfg = normalize(cfg);
  log.debug('configured: normal=%s advanced=%s skill=%s', mcfg.normal, mcfg.advanced, mcfg.skill);
  if (ctxRef && ctxRef.alive()) cycle.kick();
}

/**
 * 运行：复位在飞态 → 立即判一拍。日切/手动领取均靠每轮现读 861 反映，无需订阅推送。
 * @param {object} ctx reactor 上下文
 */
function run(ctx) {
  ctxRef = ctx;
  rejectStreak = 0;
  rejectByPool = {};
  advRejectStreak = 0;
  lastInfo = null;
  log.info('started.');
  cycle.kick();
}

/** 暂停：清在飞只读快照（下轮 run 重新现读），无托管定时器/弹窗需额外收。 */
function pause() {
  lastInfo = null;
}

/**
 * 向 reactor 注册本功能说明书：地图限定 base/world；领免费/券补属商店动作不参战故不设战斗门控；
 * 面板形态 = 玩家「基础设置」组内子项（menu.js inlineStatus）：行内开关 + 一个只读 text
 * （今日行「免费 x/y · 高级 a/2」，纯读最近一次 861 快照现算，零额外发包）。
 */
reactor.register({
  id: 'heroRecruit',
  label: '英雄招募',
  storageKey: 'pocketcc.feat.heroRecruit',
  symbols: ['dataCenter', 'tableManager', 'tableUtils'],
  places: ['base', 'world'],
  kinds: ['homeland', 'kvk'],
  offInCombat: false,
  // 三池开关保留在配置形态里（旧存档兼容/将来可恢复面板），组内子项不展示 fields，恒按全开领取
  defaults: { enabled: false, normal: true, advanced: true, skill: true },
  fields: [
    {
      key: 'quota',
      label: '今日',
      type: 'text',
      get: function () {
        if (!lastInfo) return '—';
        return (
          '免费 ' +
          claimQuota(lastInfo, readSkillCap(), nextDayStartSec(), mcfg) +
          ' · 高级 ' +
          advText(lastInfo, ADV_DAILY_TARGET)
        );
      },
    },
  ],
  toModuleCfg: normalize,
  install: install,
  configure: configure,
  run: run,
  pause: pause,
});

// 单测导出（仅供 tests/feats/hero-recruit.test.js 断言判据；运行期无消费方）
export {
  normalize,
  recruitBody,
  normalReady,
  advancedReady,
  skillReady,
  planPools,
  poolCooldownMs,
  idleDelay,
  dayRollDelay,
};
