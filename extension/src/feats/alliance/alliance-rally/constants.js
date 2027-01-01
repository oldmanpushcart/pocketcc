/**
 * alliance/alliance-rally · 协议号常量（B6 就近收编：原散在 feat 实现文件的 CMD_/PUSH_ 定义 verbatim 迁入）。
 * 口径纪律：只收「服务器 ↔ 客户端契约」cmd 号；调参与面板项留在实现文件。
 * 注册表：scripts/protocol/（开发期单一真相）；改动后须重跑 npm run protocol:extract。
 */

/** @type {number} ResponseId.PUSH_ALLIANCE_Assembly_Created，联盟集结创建推送 */
export const CMD_PUSH_ASSEMBLY_CREATED = 12003;
/** @type {number} ResponseId.PUSH_ALLIANCE_Assembly，集结成员/实占更新推送（整行载荷） */
export const CMD_PUSH_ASSEMBLY = 12000;
/** @type {number} ResponseId.PUSH_ALLIANCE_Assembly_Success，集结发车推送（整行载荷，marchState 转 1） */
export const CMD_PUSH_ASSEMBLY_STARTED = 12002;
/** @type {number} ResponseId.PUSH_ALLIANCE_Assembly_DEL，集结删除推送（载荷只有 teamId） */
export const CMD_PUSH_ASSEMBLY_DEL = 12001;
/** @type {number} RequestId.ALLIANCE_Assembly_Join，加入集结请求 */
export const CMD_ASSEMBLY_JOIN = 1204;
/** @type {number} ResponseId.USER_MARCH_INFO，本人行军状态推送（集结队伍上限账本实时维护源） */
export const CMD_USER_MARCH_INFO = 10019;

/**
 * 「行军队列已满」的文案 key（真机实证：1204 被拒 status=3，载荷原文即 world_130516）。
 * 语义是**我方自身的瞬态**（队列分钟级回收），与目标无关——train 2367/2370、floatcar 902 同 key 同口径。
 * @type {string}
 */
export const ERR_QUEUE_FULL = 'world_130516';
