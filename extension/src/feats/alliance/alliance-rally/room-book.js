/**
 * alliance/alliance-rally · 集结余位账本（延迟加入的复查源）
 *
 * 为什么要有它：12003（创建）只给一份创建瞬间的快照，joinDelayMs 到点才发 1204。这段窗口里服务器推的
 *   12000（整行更新）/ 12002（发车，整行 + arriveTime）/ 12001（删除，只有 teamId）才是真值；
 *   离开它，延迟加入只能拿创建时的余位去发车 —— 抢手目标必然撞「已发车 / 已满」，还要被 breaker 记成故障。
 *
 * 只维护三项会挡住 1204 的判据（marchState / 成员数 / 实占）：
 *   容量闸口径与游戏 getAllianceAssemlRedNum 一致，是「实占 >= 容量」，不是「余位 >= 本次派兵数」。
 *   语料 50.7 万条整行推送里 21 条越界，其中 5 条可见前后跳：进队前实占 < 容量、进队后越界（容量列全程不变），
 *   证明服务器允许整队顶穿上限（它卡的是「加入那一刻还占得下」）。按「余位 >= 派兵数」做闸会误杀本来能上的集结，
 *   所以这里不存兵力、也不裁剪队伍。
 *
 * 维护口径逐条对齐游戏客户端 UserData：12000/12002/12003 整行替换，12001 只带 teamId。
 *   删除留成墓碑而不是直接删表 —— 「从没听说过」和「已经没了」对唤醒方是两种结论。
 *   账本只记可能加入的 teamId（在池者及其唤醒后的在飞者），joinFlow 结束由调用方 drop，规模恒等于在途条目。
 *
 * 陈旧性：快照只可能比真值旧。三项判据在语料里都单调（marchState 只 0→1、成员只增、实占只增），
 *   于是旧快照只会「乐观漏判」（放一条注定被拒的 1204 出去 = 没有本账本时的原行为），不会误杀。
 *   这就是这里既不发 1200 回查、也不做世代失效的原因。
 */

/** @type {number} 召集态（游戏 MARCH_STATE_INIT）：只有它还允许加入 */
export const MARCH_STATE_INIT = 0;

/** @type {Object<number,number>} 成员数上限实证兜底（data_config 8005/61057 读不到时用）：8 普通集结=5、10 超级集结=10 */
export const MEMBER_CAP_FALLBACK = { 8: 5, 10: 10 };

/**
 * 该集结房间现在还能不能上（纯判定，无副作用）。
 * @param {object|null} room 账本条目（null = 没听说过这个 teamId，放行）
 * @param {number} memberCap 该形态的成员数上限（0 = 不卡这道闸）
 * @returns {string} 拒绝缘由（'' = 可加入）
 */
export function roomRejectReason(room, memberCap) {
  if (!room) return '';
  if (room.deleted) return 'deleted';
  // 游戏 joinAssemlby 的第一道闸：还在召集态（INIT=0）才能加
  if (room.marchState !== MARCH_STATE_INIT) return 'started';
  // 游戏拿 data_config 8005/61057 与 members.length 比；rallyCapacity 是实占容量墙，另一道闸
  if (memberCap > 0 && room.membersCount >= memberCap) return 'members full';
  if (room.rallyCapacity > 0 && room.rallySize >= room.rallyCapacity) return 'occupied';
  return '';
}

/**
 * 创建集结余位账本。
 * @returns {{set:function(string,object):void, markDeleted:function(string):void, get:function(string):object|null, has:function(string):boolean, drop:function(string):void, size:function():number}}
 */
export function createRoomBook() {
  /** @type {Map<string,object>} teamId → 标量快照（不存 members 明细，避免跟着推送持有大对象） */
  const rooms = new Map();

  /**
   * 整行载荷 → 本账本关心的标量。marchState 缺失按召集态处理（与游戏 `Number(...)` 比较同口径，缺失即不拦）。
   * @param {object} d 12000/12002/12003 载荷
   * @returns {object}
   */
  function rowOf(d) {
    const ms = Number(d.marchState);
    return {
      marchType: Number(d.marchType) | 0,
      marchState: Number.isFinite(ms) ? ms : MARCH_STATE_INIT,
      membersCount: Array.isArray(d.members) ? d.members.length : 0,
      rallySize: Number(d.rallySize) | 0,
      rallyCapacity: Number(d.rallyCapacity) | 0,
      expireTime: Number(d.expireTime) | 0,
      deleted: false,
    };
  }

  return {
    /**
     * 整行覆盖（12003 创建入池时播种 / 12000·12002 更新）。
     * @param {string} teamId 集结队伍 id
     * @param {object} d 整行载荷
     */
    set: function (teamId, d) {
      rooms.set(String(teamId), rowOf(d));
    },
    /**
     * 标记删除（12001 只带 teamId）。没听说过的 teamId 不记：账本只服务可能加入的集结。
     * @param {string} teamId 集结队伍 id
     */
    markDeleted: function (teamId) {
      const key = String(teamId);
      const prev = rooms.get(key);
      if (!prev) return;
      rooms.set(key, Object.assign({}, prev, { deleted: true }));
    },
    /**
     * @param {string} teamId 集结队伍 id
     * @returns {object|null} 标量快照（未知回 null）
     */
    get: function (teamId) {
      return rooms.get(String(teamId)) || null;
    },
    /**
     * @param {string} teamId 集结队伍 id
     * @returns {boolean} 是否已登记
     */
    has: function (teamId) {
      return rooms.has(String(teamId));
    },
    /**
     * 出池即清（墓碑同寿命）：账本只为在途延迟条目存在。
     * @param {string} teamId 集结队伍 id
     */
    drop: function (teamId) {
      rooms.delete(String(teamId));
    },
    /**
     * @returns {number} 在册条目数（诊断用）
     */
    size: function () {
      return rooms.size;
    },
  };
}
