// 快捷战斗 · CQ26 冰原巨熊（挑战巨兽）面板接入。
// 动机：冰原巨熊面板（CQ26WLWorldChallengeBossPop）原生「攻打」不是 902 行军——组兵面板出征后
//   RealNBattleModel 把 marchType 327 拦下来，改发一条 2125 即时结算 PVE（伤害计入个人/全区进度）。
//   注册表原先没有任何条目认得这个面板，面板一开按 1-8 / 点触屏快捷条全无反应。
// 该模块 import 即 reactor.register（有副作用），故与 quick-attack-kvk-alliance-build 同口径走源码切片。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = readFileSync(
  path.join(root, 'extension/src/feats/battle/quick-attack/index.js'),
  'utf8',
);
const constants = readFileSync(
  path.join(root, 'extension/src/feats/battle/quick-attack/constants.js'),
  'utf8',
);
const coreBattle = readFileSync(path.join(root, 'extension/src/core/battle.js'), 'utf8');
const beastSrc = readFileSync(
  path.join(root, 'extension/src/feats/cq26/wl-beast/index.js'),
  'utf8',
);
const beastConstants = readFileSync(
  path.join(root, 'extension/src/feats/cq26/wl-beast/constants.js'),
  'utf8',
);

/** 取一段源码做断言（找不到起点/终点即失败，避免切片静默为空） */
function slice(text, from, to) {
  const at = text.indexOf(from);
  assert.ok(at >= 0, from + ' not found');
  const end = text.indexOf(to, at + from.length);
  assert.ok(end > at, to + ' not found after ' + from);
  return text.slice(at, end);
}

test('注册表：冰原巨熊面板已登记为「直发」场景（无 902 marchTypes、不参与三连）', () => {
  const spec = slice(src, "key: 'cq26Beast'", "key: 'mine'").replace(/\s+/g, ' ');
  assert.match(spec, /cls: 'CQ26WLWorldChallengeBossPop'/);
  // 面板 onShow 首参落在 _tileInfo（写成 tileInfo 会读不到目标、快捷键静默失灵）
  assert.match(spec, /field: '_tileInfo'/);
  assert.match(spec, /direct: true/);
  assert.match(spec, /gate: cq26BeastGate/);
  // 2125 不是行军：不配 marchTypes / marchMembers（attackFlow 根本不进这条场景）
  assert.equal(/marchTypes/.test(spec), false);
  assert.equal(/marchMembers/.test(spec), false);
  // 直发没有 902 在途语义，切皮/同地块在途闸/容量闸一概不挂
  assert.equal(/uniqueTarget/.test(spec), false);
  assert.equal(/capacity/.test(spec), false);
  assert.equal(/stay/.test(spec), false);
});

test('协议常量：2125 进 constants.js（与 cq26/wl-beast 同一契约号）', () => {
  assert.match(constants, /export const CMD_CQ26_BEAST_ACTIVATE = 2125;/);
  // 契约号单一真相：feat 侧同名常量必须是 2125（两边各写一个数字时靠这条锁住漂移）
  assert.match(beastConstants, /export const CMD_ATTACK = 2125;/);
});

test('前置闸：复刻 onClickAttackBtn 的 FIGHTING(2) + expireTime>ServerTime，缺地块信息放行', () => {
  const gate = slice(src, 'function cq26BeastGate(comp) {', '\n}').replace(/\s+/g, ' ');
  // extData 未落地 → 放行交服务器（与其余闸同口径，不因符号漂移把功能按死）
  assert.match(gate, /if \(!ext\) return null;/);
  assert.match(gate, /type !== CQ26_BOSS_STATUS_FIGHTING/);
  assert.match(gate, /return 'not-fighting type=' \+ type;/);
  assert.match(gate, /expireTime/);
  assert.match(gate, /return 'window-expired';/);
  // 状态位常量与游戏枚举同值（CQ26WLChallengeBossStatus.FIGHTING=2）
  assert.match(src, /const CQ26_BOSS_STATUS_FIGHTING = 2;/);
});

test('wastelandIndex：取 extData.specIndex（与 onClickAttackBtn 组包同源）', () => {
  const get = slice(src, 'function cq26BeastIndex(comp) {', '\n}').replace(/\s+/g, ' ');
  assert.match(get, /comp\._tileInfo\.extData/);
  assert.match(get, /Number\(ext\.specIndex\) \| 0/);
});

test('直发流程：队列名额 → 组兵（校准+空闲口径）→ 2125 两键载荷 → 结果分档', () => {
  const flow = slice(
    src,
    'async function cq26BeastAttack(spec, comp, digit) {',
    '\n}\n\n/**\n * 同面板多实体分流',
  ).replace(/\s+/g, ' ');
  // 原生 CheckMarchNumEnough：2125 占一个行军队列名额
  assert.match(flow, /if \(!march\.canMarch\(\)\)/);
  // 同 cmd 在途频控
  assert.match(flow, /net\.isSending\(CMD_CQ26_BEAST_ACTIVATE\)/);
  // 组兵口径与 cq26/wl-beast 一致：普通派兵（校准 + 只用当前空闲兵力）+ 补位
  assert.match(flow, /new Battle\(\)\.plan\(\)\.preset\(digit\)\.adjust\(\)\.autoFill\(\)/);
  // 英雄闸复检（build 后）+ 重算降级闸（没经实时校准的载荷不发）+ 空兵闸
  assert.match(flow, /plan\.heroStatus\(\)/);
  assert.match(flow, /marchData\.recalcDegraded/);
  assert.match(flow, /marchTroopCount\(marchData\) <= 0/);
  // 载荷逐键（实录口径）：{wastelandIndex, troop}，troop 投影走 core/battle.troopOf
  assert.match(flow, /troopOf\(marchData\)/);
  assert.match(flow, /wastelandIndex: idx, troop: troop/);
  assert.match(flow, /protocol: 'sendPBV2'/);
  // 结果分档：没发出去（CODE_NOT_SENT）/ 服务器拒 / isOk 非真（无增量伤害），成功才记 attacked
  assert.match(flow, /ret\.code === CODE_NOT_SENT/);
  assert.match(flow, /!ret\.ok/);
  assert.match(flow, /!d\.isOk/);
  assert.match(flow, /2125 beast attacked/);
  // 切皮是底层行为：A 相预切（必须在组兵之前，重算器才吃得到出征皮上限）+ 855 节奏闸
  const swapAt = flow.indexOf('await preMarchSwap(');
  const buildAt = flow.indexOf('new Battle().plan().preset(digit)');
  assert.ok(swapAt > 0, 'direct flow must pre-swap city skin');
  assert.ok(buildAt > swapAt, 'preset build must happen after A-phase swap');
  assert.match(flow, /presetIndex: digit/);
  assert.match(flow, /await waitMarchRhythm\(spec\.key, 1\)/);
  // 客户端不发 902，但服务端受理后自建一条 327 出征行军：认领它的 marchId 后相位 C/D 与 902/1205 同规
  assert.match(flow, /var marchId = await beastMarchId\(sendTs\)/);
  assert.match(flow, /await switchToBattleSkin\('direct', marchId\)/);
  // 没打出去（英雄闸/重算降级/空兵）的早退没有「开打」，按待机档收尾
  const restores = (flow.match(/restoreSkinQuietly\(swap, 'direct'\)/g) || []).length;
  assert.ok(restores >= 3, '三条早退都要按待机档收尾，实际 ' + restores + ' 处');
  // 被拒同理：服端不建行军 ⇒ 回待机档（不能停在出征皮）
  assert.match(flow, /restoreSkinQuietly\(swap, 'rejected'\)/);
  assert.equal(/restoreIdleSkin\(/.test(flow), false, '发完不归待机档：钱转给相位 D 收尾');
});

test('认领 327 行军：beastMarchId 取 marchType=327 + 仍在途 + 起始不早于发包前 3s 的最新一条', () => {
  // 实机口径（dashcam 20270101T153029）：2125 应答与 10019 同毫秒推来 marchType=327、state=1，
  // 英雄与本包 troop.heroList 同队，约 9s 后转 state=3 返程——所以「2125 没有行军」是错的。
  const fn = slice(src, 'async function beastMarchId(sinceTs) {', '\n}\n').replace(/\s+/g, ' ');
  assert.match(fn, /marchApi\.typeOf\('cq26WastelandAttackMonster', MARCH_TYPE_CQ26_BEAST\)/);
  assert.match(fn, /m\.type !== want/);
  assert.match(fn, /m\.state !== st\.INIT && m\.state !== st\.MARCHING/);
  assert.match(fn, /m\.marchStartTime \* 1000 < sinceTs - 3000/);
  assert.match(fn, /return best\.id/);
  // 认领走 856 权威读（带退避重试），不靠内存快照碰运气
  assert.match(fn, /await march\.list\(\)/);
  assert.match(fn, /await sleep\(250,/);
});

test('归位判据：already-on-target 也算链在场（A 相零发包，皮仍在出征皮，必须归位）', () => {
  // 实机缺口（uid 14179309129759 / 2027-01-01 19:45~19:48）：玩家本就在出征皮上 → A 相 already 短路，
  // 旧判据 `swap.skipped` 把归位一起吞掉，打完停在防御弱的出征皮，玩家看到的就是「没切城皮」。
  const fn = slice(src, 'async function restoreSkinQuietly(swap, tag) {', '\n}\n').replace(
    /\s+/g,
    ' ',
  );
  assert.match(fn, /swap\.reason !== REASON\.SWITCH && swap\.reason !== REASON\.ALREADY/);
  assert.equal(
    /swap\.skipped/.test(fn),
    false,
    'skipped 是「没发包」，already 也走 skipped，不能拿它当在场判据',
  );
});

test('战斗皮相位：直发「开打即穿」复用 afterMarchSwap，并把认领到的 327 行军登记进在途账本', () => {
  const fn = slice(src, 'async function switchToBattleSkin(tag, marchId) {', '\n}\n').replace(
    /\s+/g,
    ' ',
  );
  assert.match(fn, /await afterMarchSwap\(/);
  // 认领到的 marchId 透传 → trackMarch 入账 → 327 返程边沿触发相位 D（回待机档）
  assert.match(fn, /marchId: marchId == null \? null : marchId/);
  assert.equal(/restoreIdleSkin\(/.test(fn), false, '开打落点是战斗皮，不是待机档');
});

test('分派：spec.direct 在 planList/attackFlow 之前分流（不白建三连计划、不走英雄预检）', () => {
  const at = src.indexOf('function dispatchFire(');
  assert.ok(at > 0, 'dispatchFire not found');
  const body = src.slice(at, src.indexOf('attackFlow(spec, target, planList, branch, comp)', at));
  const directAt = body.indexOf('if (spec.direct)');
  const planAt = body.indexOf("var planList = [{ kind: 'preset', index: digit }];");
  assert.ok(directAt > 0, 'direct branch missing');
  assert.ok(planAt > directAt, 'direct branch must be before planList assembly');
  assert.match(body.slice(directAt), /cq26BeastAttack\(spec, comp, digit\)/);
});

test('载荷投影单一真相：troopOf 下沉 core/battle.js，wl-beast 只 import 不再本地定义', () => {
  assert.match(coreBattle, /function troopOf\(plan\) \{/);
  assert.match(coreBattle, /marchTroopCount, troopOf \};/);
  // 冰原巨熊自动攻打腿走同一份投影（两边各写一套会漂移，判据与 feat 分叉红线）
  assert.match(
    beastSrc,
    /import \{ Battle, marchTroopCount, troopOf \} from '\.\.\/\.\.\/\.\.\/core\/battle\.js';/,
  );
  assert.match(beastSrc, /return troopOf\(plan\);/);
  assert.equal(/function toTroop\(/.test(beastSrc), false);
});
