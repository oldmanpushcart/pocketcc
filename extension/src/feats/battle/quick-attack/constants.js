/**
 * battle/quick-attack · 协议号常量（B6 就近收编：原散在 feat 实现文件的 CMD_/PUSH_ 定义 verbatim 迁入）。
 * 口径纪律：只收「服务器 ↔ 客户端契约」cmd 号；调参与面板项留在实现文件。
 * 注册表：scripts/protocol/（开发期单一真相）；改动后须重跑 npm run protocol:extract。
 */

/** @type {number} RequestId.MARCH_WORLD_POINT：世界地图行军；仅用于发攻前的同 cmd 在途频控（发送走 core/march.attack） */
export const CMD_MARCH_WORLD_POINT = 902;

/**
 * @type {number} RequestId.ALLIANCE_Defend：同盟增援（城市/盟友基地），marchType=ALLIANCE_REINFORCE(6)。
 * 仅用于发兵前的同 cmd 在途频控；发送走 core/march.defend（报文实证 dashcam 20261108T180936 seq=2702）。
 */
export const CMD_ALLIANCE_DEFEND = 1205;

/** @type {number} RequestId.Get_Assistance_Data：同盟玩家城增援容量（{beReinforceUid} → {nowNum,maxNum}，士兵数） */
export const CMD_GET_ASSISTANCE_DATA = 222;

/** @type {number} RequestId.ALLIANCE_GET_A_BUILDING_INFO：联盟保卫战堡垒驻军兵力（{id} → {march.army_size}） */
export const CMD_ALLIANCE_GET_A_BUILDING_INFO = 1156;

/**
 * @type {number} RequestId.SERIES_FROST_NWL_BEAST_SKILL_ACTIVATE：CQ26 冰原巨熊「挑战巨兽」的攻打
 * （{wastelandIndex,troop} → {isOk}）。与 cq26/wl-beast 是同一个契约号：那条玩法里它是自动攻打的主包，
 * 这里只在面板开着时按快捷键手发一条，客户端不发 902（RealNBattleModel 对 marchType 327 的拦截口径）。
 */
export const CMD_CQ26_BEAST_ACTIVATE = 2125;

/**
 * @type {number} MarchType.CQ26_WASTELAND_ATTACK_MONSTER：荒芜冰原攻打巨兽的行军类型。
 * 客户端不发 902，但**服务端在 2125 受理后自建一条该类型的出征行军**（见 constants 上方注释与
 * 报文实证 dashcam 20270101T153029：2125 应答同毫秒 10019 推来一条 marchType=327、state=1 的行军，
 * 英雄与本包 troop.heroList 同队，约 9s 后转 state=3 返程）——直发流程靠它认领 marchId 挂相位 D。
 * 基数兜底用；权威源是游戏 MarchType 枚举（经 march.typeOf 取）。
 */
export const MARCH_TYPE_CQ26_BEAST = 327;
