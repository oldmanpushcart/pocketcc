/**
 * ACL 域切片 · 自选兵种宝箱（兵卡）只读面（core/acl/army-card.js）
 *
 * 逐行对拍游戏源码 `subpack/itemGetArmyPanel`：
 *   - 开箱参数：`onUseClick` 组装 `{itemid, amount, param: selectIndex}`，
 *     `selectIndex` 由 `Math.floor(armyId/10000)-1` 得来 —— 陆军 0 / 海军 1 / 空军 2，
 *     与 `GameDefine.ArmyType`（NULL 0 / Land 101 / Sea 201 / Air 301）同序。dashcam 实证：
 *     815 param "0"→10101、"1"→20101、"2"→30101。
 *   - 产出兵种由 `getArmyId` 算，**不是固定值**：
 *     科技等级 ≤5 → 基础兵种 10005/20005/30005 + ITEM.para2 首段偏移；
 *     科技等级 >5 → 该军种科技表（group_id 320000/321000/322000）中
 *     level=min(当前等级, para2 次段上限) 那行的 `para`，再加偏移与 Buff 941313（兵种科技 +N）。
 *     （`para1` 是要展示的可选 ArmyType 列表，`para2` = "偏移|等级上限"。）
 *   - 当前科技行取自 `UserData.getScienceByGroupId(groupId)` 的 ScienceId 命中行（= 控制器
 *     `GetCurScienceDataByGroupId` 同款），表名随版本走 `UserData.scienceTableName`。
 *
 * 合规：读面只读配置表与 UserData 标量，不发包、不写游戏态；取不到的项返回 0（未知），
 * 由调用方按「不猜」处理，绝不拿基础兵种去冒充高科结果。
 * 唯一写口 writeItemAmount 只把 815 应答里的余量按游戏 UpdateItem 口径回写 UserData
 * （服务端开箱不推 10402，不回写会让接力轮读到陈旧库存）。
 */
import { userData } from '../acl-engine.js';
import { l10n } from './l10n.js';
import { gameData } from './game-data.js';

/**
 * @type {Object<number,{group:number, base:number}>} ARMY.type → 科技组 / 未学科技时的基础兵种
 * （itemGetArmyPanel.addArmyIcon 硬编码 32e4/10005、321e3/20005、322e3/30005）
 */
const CARD_GROUPS = {
  101: { group: 320000, base: 10005 },
  201: { group: 321000, base: 20005 },
  301: { group: 322000, base: 30005 },
};

/** @type {number} Buff 941313 = 兵种科技 +N（getArmyId 在科技 >5 分支里加它） */
const TECH_BUFF_ID = 941313;

/** @type {number} 科技等级阈值：≤5 走基础兵种，>5 才查科技表（源码同款常量） */
const TECH_TABLE_FROM = 5;

/**
 * ITEM 行投影（只取开箱要用的字段）。
 * @param {number} itemId 道具 id
 * @returns {{itemId:number, type:number, name:string, options:number[], offset:number, cap:number}|null}
 */
function row(itemId) {
  var id = Number(itemId) || 0;
  if (!(id > 0)) return null;
  var r = l10n.tableRow('ITEM', id);
  if (!r) return null;
  var para1 = r.para1 == null ? '' : String(r.para1);
  var para2 = r.para2 == null ? '' : String(r.para2);
  var opts = [];
  var list = para1 ? para1.split('|') : [];
  for (var i = 0; i < list.length; i++) {
    var t = Number(list[i]) || 0;
    if (CARD_GROUPS[t] && opts.indexOf(t) < 0) opts.push(t);
  }
  if (!opts.length) opts = [101, 201, 301];
  var p2 = para2 ? para2.split('|') : [];
  return {
    itemId: id,
    type: Number(r.type) || 0,
    name: l10n.text(r.name || ''),
    options: opts,
    offset: Number(p2[0]) || 0,
    cap: p2.length >= 2 && Number(p2[1]) > 0 ? Number(p2[1]) : Number.MAX_VALUE,
  };
}

/**
 * 科技表全部行（表名随版本走 UserData.scienceTableName）。
 * @returns {Array<object>}
 */
function scienceRows() {
  var u = userData();
  var name = u && u.scienceTableName;
  if (!name) return [];
  return l10n.tableRows(String(name));
}

/**
 * 该军种当前科技行（= ScienceController.GetCurScienceDataByGroupId）。
 * @param {number} groupId 科技组 id
 * @returns {object|null} 科技表行；未学/符号不可用返回 null
 */
function curScience(groupId) {
  var u = userData();
  if (!u || typeof u.getScienceByGroupId !== 'function') return null;
  var cur;
  try {
    cur = u.getScienceByGroupId(Number(groupId));
  } catch (e) {
    return null;
  }
  if (!cur) return null;
  var sid = cur.ScienceId != null ? cur.ScienceId : cur.scienceId;
  var rows = scienceRows();
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (!r) continue;
    if (Number(r.group_id) !== Number(groupId)) continue;
    if (sid != null && String(r.id) === String(sid)) return r;
  }
  return null;
}

/**
 * 某军种的科技表是否可读（区分「没学科技术」与「符号漂移」）。
 * @returns {boolean}
 */
function scienceReady() {
  var u = userData();
  return !!(u && typeof u.getScienceByGroupId === 'function' && u.scienceTableName);
}

/**
 * 开箱产出的 armyId（itemGetArmyPanel.getArmyId 同款）。
 * @param {number} itemId 兵卡道具 id
 * @param {number} armyType 目标军种 ARMY.type（101/201/301）
 * @returns {number} 产出规格 id；0=未知
 */
function yieldArmyId(itemId, armyType) {
  var g = CARD_GROUPS[Number(armyType) || 0];
  var r = row(itemId);
  if (!g || !r) return 0;
  if (r.options.indexOf(Number(armyType)) < 0) return 0;
  if (!scienceReady()) return 0;
  var cur = curScience(g.group);
  var level = Number(cur && cur.level) || 0;
  if (!(level > TECH_TABLE_FROM)) return g.base + r.offset;
  var p = Math.min(level, r.cap);
  var rows = scienceRows();
  var hit = null;
  for (var i = 0; i < rows.length; i++) {
    var s = rows[i];
    if (!s) continue;
    if (Number(s.group_id) !== g.group) continue;
    if (Number(s.level) !== p) continue;
    hit = s;
    break;
  }
  var para = Number(hit ? hit.para : cur && cur.para) || 0;
  if (!(para > 0)) return 0;
  return para + r.offset + gameData.buffValueById(TECH_BUFF_ID);
}

/**
 * 背包持有量（UserData.getItemAmount 同款，与 quickRepair 的道具池同源）。
 * @param {number} itemId 道具 id
 * @returns {number}
 */
function stock(itemId) {
  return Math.max(0, gameData.itemAmount(Number(itemId) || 0));
}

/**
 * 唯一写口：按应答余量回写背包数量（Game 侧 UserData.UpdateItem 同款链路）。
 *
 * 服务端开箱只推 10201 PUSH_ARMY，不推 10402 PUSH_ITEMS，背包余量不会自己更新；
 * 不回写的话接力轮会读到陈旧库存重复开箱。`UpdateItem` 会自己判断增减并补发表事件，
 * 与原生收包回调落到同一处实现，不另造一份数据。
 * @param {number} itemId 道具 id
 * @param {number} amount 应答里的剩余数量
 * @returns {boolean} 是否回写成功
 */
function writeItemAmount(itemId, amount) {
  var id = Number(itemId) || 0;
  var n = Number(amount);
  var u = userData();
  if (!(id > 0) || !Number.isFinite(n) || n < 0) return false;
  if (!u || typeof u.UpdateItem !== 'function') return false;
  try {
    u.UpdateItem({ itemId: id, amount: n });
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * 军种 → 815 的 param 序号。
 * @param {number} armyType ARMY.type（101/201/301）
 * @returns {number} 0/1/2；未知 -1
 */
function typeIndex(armyType) {
  var t = Number(armyType) || 0;
  return CARD_GROUPS[t] ? Math.floor(t / 100) - 1 : -1;
}

export const armyCard = {
  row: row,
  stock: stock,
  /** 该卡可选军种集合（ITEM.para1 的 ArmyType 列表；空则三军种全开） */
  options: function (itemId) {
    var r = row(itemId);
    return r ? r.options.slice() : [];
  },
  yieldArmyId: yieldArmyId,
  typeIndex: typeIndex,
  /** 唯一写口：按 815 应答余量回写背包（游戏 UpdateItem 同款） */
  writeItemAmount: writeItemAmount,
  /** 科技面是否可读（false 时 yieldArmyId 一律 0，调用方按未就绪处理） */
  ready: scienceReady,
};
