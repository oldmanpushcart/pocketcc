/**
 * 限时兵卡（自选兵种宝箱）itemId 登记表 —— 战备坞兵卡补员的优先消耗点。
 *
 * 为什么只能靠白名单：客户端 ITEM 配置里没有可用的到期字段 —— 限时卡实测 end_time 为空，
 * delete_true / delete_data / last_rounds / postpone_time 全 0，清除由服务端在活动结束时下发。
 * 所以「会不会过期」只能按 itemId 认，「谁先过期」也只能由各活动结束时间从外部给，
 * 客户端两个有限时卡之间没有任何可比的时间戳。
 *
 * 认定口径（ITEM 表实测）：
 *   desc 含「活动结束后会（清除|删除）此道具/宝箱」= 限时；
 *   自选兵种家族 17 条命中 6 条，非限时条目 0 条误命中。
 *   type 只能当辅助判据：122/194/136 覆盖 5 条，3951201 与 5200001 同为 type 56，光看 type 分不开。
 *
 * 开箱落点差异（dashcam 录制实证，账号 11981629951662，2027-01-01 会话）：
 *   815 ITEM_USE 连开 3 张 5200011（amount:1），resp 一律只回 {itemId,amount,points:[]}
 *   （包里 20→19→18→17），士兵随即由 10201 PUSH_ARMY 直接落位：
 *     warehouseId 非 0 → 陆军仓库；warehouseId "0" → 地面。
 *   再发一次 {itemid:5200011,amount:4}：resp 仍无 rewardResult，只回剩余量 13，
 *   随后 4 条 10201 PUSH_ARMY 全带 warehouseId "0"（落地）。故 amount 可批量，落点由服务端按
 *   仓库空位分配：有空位进仓，装不下落地，不是裁剪丢兵。
 *   对照：同一会话开 1 张非限时 5200009，resp 带 rewardResult.armys[{itemId:10101,itemCount:1}]，
 *   士兵走 10203 PUSH_ArmyBox {armyNum,armyId,extra:"use_item_5200009"} 进背包（ArmyBoxs）。
 *   所以限时卡不在 ArmyBoxs 计数里，优先消耗点必须放在「使用宝箱」这一步之前，
 *   光靠 plan/channels/army-card.js 现成的 boxed 计数看不到它们。
 *   运行时判据也比静态 desc 硬：resp 有无 rewardResult / 走 10201 还是 10203 就是落点本身。
 *   背包余量只在 815 resp 里可靠（10402 PUSH_ITEMS 不随开箱推送），开箱后读包别等 push。
 *
 * 纪律：本表只收 itemId 与来源证据；活动结束时间、开箱协议留在各自实现处。
 */

/**
 * @typedef {object} LimitedCardSource
 * @property {string} table 商店配置表名
 * @property {number} merit 兑换货币 itemId（几张卡都显示为「军功」，id 不同，只能靠货币 desc 认店）
 * @property {number} limit 该表赛季限购
 */

/**
 * @typedef {object} LimitedCardEntry
 * @property {string} event 清除该道具的活动名（取自 desc 原文）
 * @property {string} name 配置表道具名
 * @property {number} type ITEM.type
 * @property {LimitedCardSource[]} sources 已知兑换来源；[] = 未定位到商店
 */

/** @type {Record<number, LimitedCardEntry>} */
export const LIMITED_CARDS = {
  41109: {
    event: '征服者',
    name: '自选兵种+0宝箱',
    type: 194,
    sources: [{ table: 'eni_conqueror_shop', merit: 41120, limit: 150 }],
  },
  690006: {
    event: '征服者',
    name: '自选兵种+0宝箱',
    type: 136,
    sources: [{ table: 'conqueror_shop', merit: 690002, limit: 100 }],
  },
  41134: {
    event: '印石之乱',
    name: '自选兵种+0宝箱',
    type: 122,
    sources: [{ table: 'conqueror_2025_shop', merit: 41132, limit: 100 }],
  },
  41145: {
    event: '印石之乱',
    name: '自选兵种+0宝箱',
    type: 122,
    sources: [{ table: 'series_frost_shop', merit: 41143, limit: 150 }],
  },
  5200011: {
    // desc 只写「活动结束后会清除此道具」，没点名活动，活动名待补；已实机经 815 开箱 3 次（士兵直落仓库/地面）
    event: '',
    name: '自选兵种+0宝箱',
    type: 122,
    sources: [
      { table: 'kvk_shop', merit: 6200033, limit: 100 },
      { table: 'fr_er_kvk_shop', merit: 5200033, limit: 100 },
    ],
  },
  3951201: {
    event: '永恒之地',
    name: '自选兵种+0宝箱',
    type: 56,
    sources: [],
  },
};

/**
 * @param {*} id
 * @returns {number} 规范化 itemId；非法输入给 0
 */
function norm(id) {
  var n = Number(id);
  return Number.isFinite(n) ? n : 0;
}

/**
 * @param {*} itemId 背包 _itemId / ArmyBoxs ItemId（可能是字符串）
 * @returns {boolean} 是否登记在案的限时兵卡
 */
export function isLimitedCard(itemId) {
  var id = norm(itemId);
  return id > 0 && Object.prototype.hasOwnProperty.call(LIMITED_CARDS, id);
}

/**
 * @param {*} itemId
 * @returns {LimitedCardEntry|null}
 */
export function limitedCardInfo(itemId) {
  return isLimitedCard(itemId) ? LIMITED_CARDS[norm(itemId)] : null;
}

/** @returns {number[]} 已登记的全部限时兵卡 itemId */
export function limitedCardIds() {
  return Object.keys(LIMITED_CARDS).map(Number);
}

/**
 * 兵卡优先消耗排序：限时在前。
 * 两张都限时返回 0 —— 客户端没有过期时间，谁先谁后只能由外部传入的活动结束时间决定。
 * @param {*} a
 * @param {*} b
 * @returns {number}
 */
export function limitedFirst(a, b) {
  return Number(isLimitedCard(b)) - Number(isLimitedCard(a));
}
