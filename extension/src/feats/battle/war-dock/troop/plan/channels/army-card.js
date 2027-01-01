/**
 * 渠道：背包部队 / 兵卡（直接补保有量，无成本、即时）。
 *
 * 三行，顺序为「限时兵卡 → 先合后开」：
 *   - armyCardLimit 限时兵卡：会过期的自选兵种宝箱（815 使用道具，士兵由服务端直落仓库/地面），
 *                  产出规格随兵种科技走，仅当产出 == 本槽目标时才算兵源，排在最前优先消耗。
 *   - armyBoxMerge 下级兵源：先合驻兵仓里已有的同仓下级对（218，腾格且立刻计入），
 *                  再按剩余对数开箱放置下级兵卡（232）并逐对合成（218）。
 *                  闸门与合兵渠道一致（同军种下一级、srcLevel<max_level、非雷神）。
 *   - armyBox      同规格兵卡，用前一行合兵腾出的格子和剩余缺口开箱放置（232，仓库优先）。
 * 放置空位由执行侧 137 现查；计划只按库存/同仓实例与缺口计数，执行按空位分批收短。
 */
import { channel, emptyCost } from '../shared.js';

export const ROUTE = 'armyCard';
export const KEY = 'armyBox';
export const KEY_MERGE = 'armyBoxMerge';
export const KEY_LIMIT = 'armyCardLimit';

/** @type {number} 单次开箱合兵对数上限（与 205 单批上限同口径；剩余缺口下次执行再补） */
export const CARD_MERGE_MAX = 50;

/**
 * 限时兵卡行：先于普通兵卡消耗，避免活动结束被清掉。
 * 产出规格 != 本槽目标时不消耗（开出来的是别的规格，补不了这个槽）。
 * @param {object} ctx 计划上下文
 * @param {object[]} out 渠道行收集器
 */
function limitedRows(ctx, out) {
  var card = (ctx.snap && ctx.snap.card) || null;
  var list = card && Array.isArray(card.limit) ? card.limit : [];
  var target = Number(ctx.slot && ctx.slot.ref) || 0;
  var targetName = (ctx.snap && ctx.snap.name) || '';
  for (var i = 0; i < list.length; i++) {
    var e = list[i];
    if (!e || !(Number(e.stock) > 0)) continue;
    var take = 0;
    var why = '';
    var armyId = Number(e.armyId) || 0;
    if (!(armyId > 0)) why = '限时兵卡产出未就绪（兵种科技读数缺失）';
    else if (armyId !== target) {
      why = '限时兵卡产出「' + (e.name || armyId) + '」，与本槽「' + targetName + '」不符';
    } else if (!(Math.max(0, ctx.need - ctx.covered) > 0)) why = '缺口已被前序渠道覆盖';
    else take = Math.min(ctx.need - ctx.covered, Number(e.stock) || 0);
    var ch = channel(KEY_LIMIT, take > 0 ? 'use' : 'skip', 'exact', take > 0 ? '' : why);
    ch.take = take;
    ch.cost = emptyCost();
    ch.itemId = Number(e.itemId) || 0;
    if (take > 0) {
      ch.exec = {
        openCard: {
          itemId: Number(e.itemId) || 0,
          armyId: armyId,
          typeIndex: Number(e.typeIndex) || 0,
          num: take,
        },
      };
      ctx.covered += take;
    }
    out.push(ch);
  }
}

/**
 * 下级兵卡合兵闸门（与 merge 渠道同口径）。
 * @param {object|null} mg 快照 merge 段
 * @param {string} tier 槽位等级 tier
 * @returns {string} 不可合原因；'' = 可合
 */
function mergeGate(mg, tier) {
  if (!mg || !(Number(mg.srcArmyId) > 0)) return '无低一级规格';
  if (tier === 'thor' || mg.srcTier === 'thor' || mg.targetTier === 'thor') {
    return '雷神规格不可合兵';
  }
  if (!(Number(mg.srcMaxLevel) > 0)) return '合兵上限未知';
  if (!(Number(mg.srcLevel) < Number(mg.srcMaxLevel))) return '已达合兵上限';
  return '';
}

/**
 * @param {object} ctx 计划上下文
 * @returns {object[]} 渠道行
 */
export function evaluate(ctx) {
  var out = [];
  var mg = ctx.snap.merge;

  // 0) 限时兵卡优先：会过期的兵源先花，排在本渠道最前
  limitedRows(ctx, out);

  // 1) 先合仓内已有的同仓下级对：腾格且立刻计入覆盖；图上的实例留给 merge 渠道
  if (mg && Number(mg.srcArmyId) > 0) {
    var srcBoxed = Math.max(0, Number(mg.srcBoxed) || 0);
    var basePairs =
      mg.srcStorePairs != null
        ? Math.max(0, Math.floor(Number(mg.srcStorePairs) || 0))
        : Math.floor(Math.max(0, Number(mg.srcWarehouse) || 0) / 2);
    // 前序合兵/训练下级已计划消耗的仓内对扣掉，避免同一批实例被两个渠道重复计覆盖
    var consumed = Math.max(0, Number(ctx.mergeConsumed) || 0);
    var pairsExisting = Math.max(0, basePairs - consumed);
    var pairsCards = Math.floor(srcBoxed / 2);
    var remain = Math.max(0, ctx.need - ctx.covered);
    var why = mergeGate(mg, ctx.tier);
    var kPairs = 0;
    var kExisting = 0;
    if (!why) {
      if (pairsExisting + pairsCards <= 0) why = '下级兵卡/同仓兵不足 2 张';
      else if (!(remain > 0)) why = '缺口已被前序渠道覆盖';
      else {
        kPairs = Math.min(remain, pairsExisting + pairsCards, CARD_MERGE_MAX);
        // 仓内已有的下级对先合（腾格且不用等开箱），其余对再开箱补齐
        kExisting = Math.min(kPairs, pairsExisting);
      }
    }
    var mc = channel(KEY_MERGE, kPairs > 0 ? 'use' : 'skip', 'exact', kPairs > 0 ? '' : why);
    mc.take = kPairs;
    mc.cost = emptyCost();
    if (kPairs > 0) {
      var kCards = Math.min(kPairs, pairsCards);
      mc.exec = {
        card: {
          armyId: mg.srcArmyId,
          num: kCards * 2,
          merge: { srcArmyId: mg.srcArmyId, pairs: kPairs, existing: kExisting },
        },
      };
      ctx.covered += kPairs;
      // 合兵渠道只看实例：仓内对被本行计划消耗后要扣掉，避免同一批料被两个渠道重复计
      ctx.mergeConsumed = (Number(ctx.mergeConsumed) || 0) + kExisting;
    }
    out.push(mc);
  }

  // 2) 同规格兵卡补剩余缺口（合兵行已计入 covered）
  var kBox = Math.min(Math.max(0, ctx.need - ctx.covered), ctx.counters.boxed);
  var bc = channel(KEY, kBox > 0 ? 'use' : 'skip', 'exact', kBox > 0 ? '' : '兵箱无库存');
  bc.take = kBox;
  bc.cost = emptyCost();
  if (kBox > 0) {
    bc.exec = { card: { armyId: Number(ctx.slot && ctx.slot.ref) || 0, num: kBox } };
    ctx.covered += kBox;
  }
  out.push(bc);
  return out;
}
