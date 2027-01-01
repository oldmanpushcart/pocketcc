/**
 * KVK 机械田选地的「锚点源」：1453 联盟领地建筑列表 → 电站/堡垒坐标 → 吸附全局格点的 901 窗队列。
 *
 * 为什么不用 1083 领地多边形铺窗（2027-01-01 实机探针实证，aid=400917391 / 服 30639）：
 *   · 1083 本盟只有 7 个多边形，其中 2 个装下全部 102 座站（**一个 190 顶点的环里塞了 92 座**）——
 *     返回的是「相邻菱形合并后的轮廓」，既不是单站菱形，也没有任何字段能反查某块菱形属于谁。
 *     于是「一失效站剔一个环」做不到（剔掉就是丢掉 92 座站的覆盖），这才是旧代码必须用**逐边灰边**
 *     反推存活的根因；
 *   · 1453 一次空体请求给出全部建筑的 pt{x,y}（实测 102 条 = 100 电站 bid=6001901 + 2 堡垒 bid=6001902），
 *     且单站覆盖本来就是菱形：100 座站铺满 74×387，平均每站 ~17×17，**远小于 110×70 的窗**，
 *     所以「一站一窗」天然覆盖完整，不需要知道精确菱形尺寸；
 *   · 1083 的环几何还**严格小于真实地权**（实测一个窗里 35 个本盟田点有 16 个落在所有环之外），
 *     所以「用几何筛点」本来就不成立——筛点权威始终是 901 应答的 r.allianceAreaOwner（见 mech-build.isFreeField）。
 *
 * 结论：锚点用 1453 的站坐标，布窗用全局格点吸附去重，1083 与全部灰区几何不再参与选地。
 *   纯函数（parseAnchors / anchorWindows）与发包（fetchAnchors）分离，便于离线单测。
 */

/** @type {number} RequestId.KVK_ALLIANCE_BUILDING：联盟领地建筑列表（请求空体，应答 {list:[...]}，一次全量无分页） */
export const CMD_KVK_ALLIANCE_BUILDING = 1453;

/** @type {number} kvk_building.build_type=1 电力站（实测 bid 6001901） */
export const BID_POWER_STATION = 6001901;
/** @type {number} kvk_building.build_type=2 联盟堡垒（实测 bid 6001902） */
export const BID_ALLIANCE_FORT = 6001902;

/**
 * @type {number} KVKAllianceTerritoryBuildStatus.NO_ACTIVE（静态源码口径：NORMAL=0/FIREING=1/FIXING=2/NO_ACTIVE=3）。
 * 实机 102 条全是 0，即「无失效站」，故本轮只验证了「无假阳性」，没验证过它替代灰边的能力。
 */
export const ST2_NO_ACTIVE = 3;

/**
 * 1453 应答 → 可用锚点（纯函数）。
 *   只收 电力站 / 联盟堡垒 两类 bid；坐标取 `pt{x,y}`（实测存在，部分版本可能摊平到顶层 x/y）。
 *   **存活只剔 `st2 === NO_ACTIVE`**：多扫一个无效站只白花一次 901（池满即停的语境下最多 15s），
 *   误剔一座活站会整天选不到田；且 st2 语义未经实机校准，按 `!== NORMAL 就剔` 会把语义漂移放大成全灭。
 * @param {Array<object>} list 1453 应答的 list
 * @param {number} myAid 本人联盟 Aid（缺失/≤0 时不做归属过滤）
 * @returns {{items: Array<{x:number,y:number,bid:number,id:string}>, dropped: {otherAid:number, otherBid:number, inactive:number, badCoord:number}}}
 */
export function parseAnchors(list, myAid) {
  const items = [];
  const dropped = { otherAid: 0, otherBid: 0, inactive: 0, badCoord: 0 };
  const aid = myAid | 0;
  const arr = Array.isArray(list) ? list : [];
  for (let i = 0; i < arr.length; i++) {
    const e = arr[i];
    if (!e) {
      dropped.badCoord++;
      continue;
    }
    if (aid > 0 && e.aid != null && Number(e.aid) !== aid) {
      dropped.otherAid++;
      continue;
    }
    const bid = Number(e.bid) | 0;
    if (bid !== BID_POWER_STATION && bid !== BID_ALLIANCE_FORT) {
      dropped.otherBid++;
      continue;
    }
    if ((Number(e.st2) | 0) === ST2_NO_ACTIVE) {
      dropped.inactive++;
      continue;
    }
    const pt =
      e.pt && e.pt.x != null && e.pt.y != null ? e.pt : e.x != null && e.y != null ? e : null;
    if (!pt) {
      dropped.badCoord++;
      continue;
    }
    items.push({ x: pt.x | 0, y: pt.y | 0, bid: bid, id: e.id == null ? '' : String(e.id) });
  }
  return { items: items, dropped: dropped };
}

/**
 * 坐标 → 全局格点中心（901 的 x/y 是窗口中心）。
 *   吸附到固定格点而不是「以每个站心各开一窗」，是省请求的全部来源：站间隔只有 10~14 格，
 *   一站一窗时相邻窗心互不重合、去重永远不命中；吸附后一格只发一次 901。
 * @param {number} x @param {number} y @param {number} w @param {number} h
 * @returns {{x:number, y:number}}
 */
export function anchorCell(x, y, w, h) {
  return {
    x: Math.floor((x | 0) / w) * w + w / 2,
    y: Math.floor((y | 0) / h) * h + h / 2,
  };
}

/**
 * 锚点集 → 901 窗中心队列（纯几何、零报文）：逐锚点吸附格点、跨锚点去重，
 * 按到主城距离升序（由近及远：建造行军短，核心区先出候选）；缺主城坐标时按 y、x 定序保证确定。
 * @param {Array<{x:number,y:number}>} anchors
 * @param {{x:number,y:number}|null} home 主城坐标
 * @param {number} w 窗宽（格）
 * @param {number} h 窗高（格）
 * @returns {Array<{x:number,y:number}>} 窗中心序列
 */
export function anchorWindows(anchors, home, w, h) {
  const arr = Array.isArray(anchors) ? anchors : [];
  const seen = {};
  const list = [];
  for (let i = 0; i < arr.length; i++) {
    const a = arr[i];
    if (!a) continue;
    const c = anchorCell(a.x, a.y, w, h);
    if (c.x < 0 || c.y < 0 || c.x < w / 2 || c.y < h / 2) continue;
    const key = c.x + ',' + c.y;
    if (seen[key]) continue;
    seen[key] = 1;
    list.push(c);
  }
  const hx = home && Number.isFinite(home.x) ? home.x : null;
  const hy = home && Number.isFinite(home.y) ? home.y : null;
  list.sort(function (a, b) {
    if (hx != null) {
      const da = (a.x - hx) * (a.x - hx) + (a.y - hy) * (a.y - hy);
      const db = (b.x - hx) * (b.x - hx) + (b.y - hy) * (b.y - hy);
      if (da !== db) return da - db;
    }
    return a.y - b.y || a.x - b.x;
  });
  return list;
}

/**
 * 只读拉一次 1453。永不 reject。
 * @param {{send:Function, isSending?:Function}} net
 * @returns {Promise<{ok:boolean, list:object[], code:*, sent:boolean, err?:*}>} list 为原始应答条目（未过滤）
 */
export async function fetchAnchors(net) {
  const empty = { ok: false, list: [], code: null, sent: false };
  if (!net || typeof net.send !== 'function') return empty;
  if (net.isSending && net.isSending(CMD_KVK_ALLIANCE_BUILDING))
    return { ok: false, list: [], code: null, sent: false };
  let ret;
  try {
    ret = await net.send(CMD_KVK_ALLIANCE_BUILDING, {});
  } catch (err) {
    return { ok: false, list: [], code: null, sent: false, err: err };
  }
  if (!ret || !ret.ok) return { ok: false, list: [], code: ret && ret.code, sent: true };
  const d = parseMaybe(ret.data);
  const list = d && Array.isArray(d.list) ? d.list : [];
  return { ok: true, list: list, code: ret.code, sent: true };
}

/** 应答 data 是 JSON 字符串（多数）或已解析对象（少数） */
function parseMaybe(d) {
  if (d == null) return null;
  if (typeof d === 'object') return d;
  try {
    return JSON.parse(d);
  } catch (e) {
    return null;
  }
}
