// 协议注册表 · kvk 域 —— 机械抽取 + 人工标注（dir/note/src/fields 重跑保留，usages 重跑重建）。
// 生成：node scripts/protocol/extract.mjs；闸门：tests/protocol-registry.test.js（npm test）。
// 条目键 = 协议号；名字是 feat 局部别名（同名异号是局部命名，非漂移）。src 为人工标注的出处说明，渐进补充。
export default [
  {
    cmd: 1461,
    dir: 'C2S',
    note: 'KVK 小地图信息（请求空体 {}；游戏 HUD 小地图同源只读查询；2026-12-27 C8S2 实机三探针校准：building.x/y = 服务器权威 tile，方舟 = kvk_building.coordinate y+14 = 1455 rpt，10/10 全中；ark-fight 派兵 902 目标以此为准，表 coordinate 仅锚点角不可直接当落点）',
    src: '2026-12-27 C8S2 season2 实机 DevTools 探针（tools/ark-coord-probe*.devtools.js：1461 building 全量 + 1455 pt/rpt 对照 + kvk_building 表坐标三方对拍）',
    fields:
      'req {} → resp {alliance, fort, my:{uid,x,y}, mark, building:[{owner,x,y,id,uuid,sid}]}；building 含联盟建筑/堡垒/方舟等（按 id 区分，方舟 id ↔ kvk_ark_resource(type=1).target_id）；x/y 为 tile 坐标（方舟实体实际位 = 表 coordinate +(0,+14)）',
    usages: [
      {
        name: 'CMD_KVK_SMALL_MAP_INFO',
        feat: 'kvk-ark-fight',
        file: 'feats/kvk/kvk-ark-fight/constants.js',
      },
    ],
  },
  {
    cmd: 5131,
    dir: 'C2S',
    note: 'KVK 击败混乱之源面板详情（请求空体 {}；2026-12-24 C8S2 实机录制校准：响应 {boss[],kvkBossCanFight:number,rewards[]}，boss 为平铺行无 extData/坐标；boss.id ↔ kvk_boss_area.area_id 已由攻击帧确认）',
    src: '2026-12-24 C8S2 实机录制（攻击前 5131 请求/应答 + 手动单次攻击 902/10018 确认 boss.id=1 ↔ area_id=1 ↔ 坐标 320,60；FR_WORLD_BOSS 由 902 marchType=73 承载）',
    fields:
      'req {} → resp {boss:[{bossId,monsterId,lv,id,state,endTime,powers:[{p,v,i}],sid}], kvkBossCanFight:number(实机=5，与140007-kvkWBAN一致，>0可攻), rewards:[{rewardId,lv,id,state}]}；boss.id 1..8 与 kvk_boss_area.area_id 1..8 对应（2026-12-24 902 目标 x:320,y:60 + 10018 tile wb.id=1 确认）',
    usages: [
      {
        name: 'CMD_FR_WORLD_BOSS_PANEL',
        feat: 'kvk-world-boss',
        file: 'feats/kvk/kvk-world-boss/constants.js',
      },
    ],
  },
  {
    cmd: 13201,
    dir: 'S2C',
    note: 'KVK 联盟建筑状态变化推送（堡垒电站仅作为只读重扫触发信号，不解析载荷、不写本地状态；实际载荷/时机待实机校准）',
    src: '客户端静态源码核对：PushResponse / WorldMapCommon（非实机录制；待实机校准）',
    fields: 'resp push {…}（载荷结构/时机未实机校准；堡垒电站收到即重查 1453+856，不解析字段）',
    usages: [
      {
        name: 'PUSH_KVK_ALLIANCE_BUILDING_STATUS_CHANGE',
        feat: 'kvk-alliance-tower',
        file: 'feats/kvk/kvk-alliance-tower/constants.js',
      },
    ],
  },
];
