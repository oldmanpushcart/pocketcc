// 协议注册表 · shared 域 —— 机械抽取 + 人工标注（dir/note/src/fields 重跑保留，usages 重跑重建）。
// 生成：node scripts/protocol/extract.mjs；闸门：tests/protocol-registry.test.js（npm test）。
// 条目键 = 协议号；名字是 feat 局部别名（同名异号是局部命名，非漂移）。src 为人工标注的出处说明，渐进补充。
export default [
  {
    cmd: 124,
    dir: null,
    note: '',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_ORDER_QUEUE_SPEED_UP',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 151,
    dir: 'C2S',
    note: '钻石加速本地全部在修队列',
    src: '',
    fields: 'req {} 全部在修 | {id} 单条（V1 send）',
    usages: [
      {
        name: 'CMD_ORDER_QUEUE_ING_DONE',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 205,
    dir: null,
    note: '同规格批量合兵 {armyIds}（单批 ≤50，服务器两两配对，无目标字段）',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_ARMY_BATCH_MERGE',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
      {
        name: 'CMD_ARMY_BATCH_MERGE',
        feat: 'war-dock',
        file: 'feats/battle/war-dock/constants.js',
      },
    ],
  },
  {
    cmd: 218,
    dir: 'C2S',
    note: '仓库内同规格逐对合兵（WarehouseId 下 delId 被消耗、targetId 升阶保留；资格 CanBattle=State0 且 March0，与仓库内外无关）。批量版另有 219 按仓库 / 224 按兵种全合',
    src: '逆向源码 WareHouseNPanelCell.onFMessage_MVC_WareHouseCell_Move → SUBPACK_WARE_HOUSE{name:"ARMY_WAREHOUSE_MERGE",args:[WarehouseId,Id,targetId]}；WareHouseController.ARMY_WAREHOUSE_MERGE',
    fields: 'req {buildId,delId,targetId} → resp {res:"suc",armyId,targetId}',
    usages: [
      {
        name: 'CMD_ARMY_WAREHOUSE_MERGE',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
      {
        name: 'CMD_ARMY_WAREHOUSE_MERGE',
        feat: 'war-dock',
        file: 'feats/battle/war-dock/constants.js',
      },
    ],
  },
  {
    cmd: 220,
    dir: 'C2S',
    note: '本地批量修理（服务器自动优先扣免费额度）',
    src: '',
    fields: 'req {ids:非空字符串数组}（V1 send；服务器自动优先扣免费额度）',
    usages: [
      {
        name: 'CMD_ARMY_HEAL_LIST',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 244,
    dir: 'C2S',
    note: '一键治疗重伤（降级合成）：按军种全量，把该军种全部 State=1 重伤各降 1 级；无 ids/数量参数，客户端弹窗计数也只用于提示。必须走 sendPBV2，V1 send 会被服务器当坏包断链（dashcam 20261213）',
    src: '逆向源码 HospitalComponentNew.onClickDownBtn → NET.sendPBV2(NRequestIdV2.AUTO_DOWN_ALL_ARMY,{armyType})；可用闸 updateOneClickDownActive（DataConfig 45001004/45001005 等级与区服白名单 + FunctionOn(quick_downgrade_synthesis)）；回执字段对照 dashcam 20261207',
    fields:
      'req {armyType}（101/201/301，0=全部）→ resp {downInfos:[…]}（降级明细；HospitalComponentNew 忽略，世界地图回调只判 header.s）',
    usages: [
      {
        name: 'CMD_AUTO_DOWN_ALL_ARMY',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
      {
        name: 'CMD_AUTO_DOWN_ALL_ARMY',
        feat: 'war-dock',
        file: 'feats/battle/war-dock/constants.js',
      },
    ],
  },
  {
    cmd: 630,
    dir: 'C2S',
    note: '按 uid 查玩家基础信息（顶层 x/y 主城坐标/power/level/allianceName，视口无关 Home 可查）',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_PLAYER_INFO',
        feat: 'auto-defense',
        file: 'feats/battle/auto-defense/constants.js',
      },
      {
        name: 'CMD_PLAYER_INFO',
        feat: 'chat',
        file: 'feats/system/chat/constants.js',
      },
      {
        name: 'CMD_PLAYER_INFO',
        feat: 'cs-hunt',
        file: 'feats/activity/cs-hunt/constants.js',
      },
      {
        name: 'CMD_PLAYER_INFO',
        feat: 'secret-realm',
        file: 'feats/activity/secret-realm/team.js',
      },
      {
        name: 'CMD_PLAYER_INFO',
        feat: 'ui/field-types/uid-core',
        file: 'core/ui/field-types/uid-core.js',
      },
    ],
  },
  {
    cmd: 815,
    dir: 'C2S',
    note: '使用背包道具（JSON send 非 PB，{itemid,amount}；补充体力等）',
    src: '',
    fields:
      "req {itemid,amount[,param]}（JSON send；医院加速带 param='1|…'/数字串）→ resp {amount,itemId} 剩余持有；夺宝体力药仅 {amount,itemid}",
    usages: [
      {
        name: 'CMD_ITEM_USE',
        feat: 'auto-hunt',
        file: 'feats/player/auto-hunt/constants.js',
      },
      {
        name: 'CMD_ITEM_USE',
        feat: 'cs-hunt',
        file: 'feats/activity/cs-hunt/constants.js',
      },
      {
        name: 'CMD_ITEM_USE',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
      {
        name: 'CMD_ITEM_USE',
        feat: 'war-dock',
        file: 'feats/battle/war-dock/constants.js',
      },
    ],
  },
  {
    cmd: 841,
    dir: 'C2S',
    note: '活动数据总查询（GET_ACTIVITY_DATA，req {}；resp {alist:[{type,id,alMonsterSiege,atarget,…}]}，type26=联盟保卫战，.id=活动 aid）',
    src: '',
    fields: 'alist',
    usages: [
      {
        name: 'CMD_GET_ACTIVITY_DATA',
        feat: 'activity-hub',
        file: 'core/activity-hub.js',
      },
    ],
  },
  {
    cmd: 856,
    dir: 'C2S',
    note: '全量本人行军（视口无关 Home 亦有）——行军列表权威源',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_GET_ALL_MY_MARCH_INFO',
        feat: 'march',
        file: 'core/march.js',
      },
      {
        name: 'CMD_GET_ALL_MY_MARCH_INFO',
        feat: 'war-dock',
        file: 'feats/battle/war-dock/constants.js',
      },
    ],
  },
  {
    cmd: 901,
    dir: 'C2S',
    note: '视口地块拉取（客户端自报 x/y/width/height）；315/310 地块 m.specIndex/leftTimes 唯一通道',
    src: '',
    fields:
      'req {x,y,k,rid,width,height,marchInfo,viewLevel}（x,y=回点区中心，窗口硬上限≈117×78）→ resp {pointList[],iceList[]}（仅 resp 带，req:send 不带）；315/310 行 m.specIndex/leftTimes，iceList[].initSid 老家服，p.shieldTime 秒级',
    usages: [
      {
        name: 'CMD_WORLD_INFO',
        feat: 'cb-chest',
        file: 'feats/cq26/cb-chest/constants.js',
      },
      {
        name: 'CMD_WORLD_INFO',
        feat: 'feast',
        file: 'feats/cq26/feast/constants.js',
      },
      {
        name: 'CMD_GET_WORLD_INFO',
        feat: 'kvk-gather',
        file: 'feats/kvk/kvk-gather/constants.js',
      },
      {
        name: 'CMD_GET_WORLD_INFO',
        feat: 'map',
        file: 'core/map.js',
      },
      {
        name: 'CMD_MAP_POINTS',
        feat: 'wl-beast',
        file: 'feats/cq26/wl-beast/constants.js',
      },
      {
        name: 'CMD_WORLD_INFO',
        feat: 'wl-chest',
        file: 'feats/cq26/wl-chest/constants.js',
      },
      {
        name: 'CMD_WORLD_INFO',
        feat: 'wl-mine',
        file: 'feats/cq26/wl-mine/constants.js',
      },
    ],
  },
  {
    cmd: 902,
    dir: 'C2S',
    note: '世界地图行军（攻打机甲 marchType=18、KVK 混乱之源 marchType=73、KVK 联盟建筑入驻 marchType=40；亦作同 cmd 在途频控判据）',
    src: '2026-12-24 C8S2 实机录制：KVK 混乱之源攻击走 902 marchType=73 至 (320,60)，非独立 FR_WORLD_BOSS 包；KVK 堡垒电站入驻 marchType=40 仅客户端静态源码核对，待实机校准',
    fields:
      'req {marchType,x,y,armyList,armyListNew,heroList,…}（机甲 18/雷达族各型；KVK 混乱之源 73：x/y 为 boss_area 坐标、armyList/armyListNew 同构、heroList/trapList/formation:0/formationV2，原生无 break/extraArmy；KVK 堡垒电站 40 由 march.attack 发送，裁剪主阵列待实机确认）→ resp {status,marchInfo}（混乱之源 targetType=83、marchType=73、state=1）',
    usages: [
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'alliance-boss',
        file: 'feats/alliance/alliance-boss/constants.js',
      },
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'auto-defense',
        file: 'feats/battle/auto-defense/constants.js',
      },
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'auto-farm',
        file: 'feats/player/auto-farm/constants.js',
      },
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'auto-hunt',
        file: 'feats/player/auto-hunt/constants.js',
      },
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'cs-hunt',
        file: 'feats/activity/cs-hunt/constants.js',
      },
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'domain-treasure',
        file: 'feats/activity/domain-treasure/constants.js',
      },
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'imperial-decree',
        file: 'feats/battle/imperial-decree/constants.js',
      },
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'kvk-alliance-tower',
        file: 'feats/kvk/kvk-alliance-tower/constants.js',
      },
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'kvk-ark-fight',
        file: 'feats/kvk/kvk-ark-fight/constants.js',
      },
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'kvk-gather',
        file: 'feats/kvk/kvk-gather/constants.js',
      },
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'kvk-world-boss',
        file: 'feats/kvk/kvk-world-boss/constants.js',
      },
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'launch-silo',
        file: 'feats/activity/launch-silo/constants.js',
      },
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'march',
        file: 'core/march.js',
      },
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'mecha-treasure',
        file: 'feats/activity/mecha-treasure/constants.js',
      },
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'quick-attack',
        file: 'feats/battle/quick-attack/constants.js',
      },
      {
        name: 'CMD_MARCH_POINT',
        feat: 'radar-task',
        file: 'feats/player/radar-task/constants.js',
      },
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'sea-treasure',
        file: 'feats/activity/sea-treasure/constants.js',
      },
      {
        name: 'CMD_MARCH_WORLD_POINT',
        feat: 'source-of-war',
        file: 'feats/player/source-of-war/constants.js',
      },
    ],
  },
  {
    cmd: 904,
    dir: 'C2S',
    note: '撤回单条行军（{marchId}；撤回不立即释放名额，需返程 state=4）',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_RECALL_MARCH',
        feat: 'kvk-ark-fight',
        file: 'feats/kvk/kvk-ark-fight/constants.js',
      },
      {
        name: 'CMD_RECALL_MARCH',
        feat: 'kvk-gather',
        file: 'feats/kvk/kvk-gather/constants.js',
      },
      {
        name: 'CMD_RECALL_MARCH',
        feat: 'march',
        file: 'core/march.js',
      },
    ],
  },
  {
    cmd: 906,
    dir: 'C2S',
    note: '世界搜索可交互点（按 groupType/等级区间/pointType，视口无关）',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_WORLD_SEARCH',
        feat: 'map',
        file: 'core/map.js',
      },
    ],
  },
  {
    cmd: 920,
    dir: 'C2S',
    note: '对一条在途行军使用加速道具（{marchId,itemId}）',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_MARCH_SPEED_UP',
        feat: 'kvk-gather',
        file: 'feats/kvk/kvk-gather/constants.js',
      },
      {
        name: 'CMD_MARCH_SPEED_UP',
        feat: 'march',
        file: 'core/march.js',
      },
    ],
  },
  {
    cmd: 1029,
    dir: 'C2S',
    note: '查战锤集结可搜最高等级（req {}，应答 d 为 JSON {level,rallyMixBossMaxLevel,aprilLevel,rsMinLevel}）',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_SEARCH_HAMMER_MAXLEVEL',
        feat: 'acl/kvk',
        file: 'core/acl/kvk.js',
      },
      {
        name: 'CMD_SEARCH_HAMMER_MAXLEVEL',
        feat: 'auto-farm',
        file: 'feats/player/auto-farm/constants.js',
      },
      {
        name: 'CMD_SEARCH_HAMMER_MAXLEVEL',
        feat: 'auto-hunt',
        file: 'feats/player/auto-hunt/constants.js',
      },
      {
        name: 'CMD_SEARCH_HAMMER_MAXLEVEL',
        feat: 'kvk-gather',
        file: 'feats/kvk/kvk-gather/constants.js',
      },
    ],
  },
  {
    cmd: 1205,
    dir: null,
    note: '',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_ALLIANCE_DEFEND',
        feat: 'march',
        file: 'core/march.js',
      },
      {
        name: 'CMD_ALLIANCE_DEFEND',
        feat: 'quick-attack',
        file: 'feats/battle/quick-attack/constants.js',
      },
    ],
  },
  {
    cmd: 1426,
    dir: 'C2S',
    note: '跨服战场医院队列权威读',
    src: '',
    fields: 'req {}（V1 send）→ resp {queues:[{id,st}]} st 0=待修',
    usages: [
      {
        name: 'CMD_GET_CROSS_HOSPITAL_QUEUES',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 1427,
    dir: 'C2S',
    note: '跨服/雷神修理（消耗材料）',
    src: '',
    fields: 'req {ids:非空字符串数组}（V1 send，消耗材料）',
    usages: [
      {
        name: 'CMD_ARMY_CROSS_HEAL',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 1428,
    dir: 'C2S',
    note: '钻石加速跨服医院队列（SPEEDUP_CROSS_HOSPITAL_QUEUE_BY_GOLD）',
    src: '',
    fields: 'req {} 全部 | {id} 单条（V1 send）',
    usages: [
      {
        name: 'CMD_SPEEDUP_CROSS_GOLD',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 1453,
    dir: 'C2S',
    note: 'KVK 联盟领地建筑列表（请求空体 {} → 一次全量 {list}，无分页；游戏按 kvk_building.build_type 拆分 2=联盟堡垒 / 1=电力站；只读用于候选，不调用 1454/1455/1456/1457）。auto-farm 用它当 KVK 选地锚点源，kvk-alliance-tower 用它当塔候选源',
    src: '实机探针 2027-01-01（tools/kvk-cover-probe.devtools.js，aid=400917391 / 服 30639）：resp 102 条 = 100 条 bid=6001901(电力站) + 2 条 bid=6001902(堡垒)，全部 st=3 / st2=0 / pt 齐备，该批**无 b_end**（客户端 cpnUpdate1000MS 只在 st===Building 时读 b_end，故 b_end 应是「建造中才有」而非协议缺字段，待建造中样本校准）；静态源码核对来源 EightCountryAllianceTerritoryData / EightCountryAllianceTerritoryMainPanel / WorldSiteDetailPanel.kvk_Assembly（st2 全 0，无失效站样本，NO_ACTIVE 语义尚未实机校准）',
    fields:
      'req {} → resp {list:[{id,bid,st,st2,pt:{x,y},rpt,aid,a_name,a_tag,ct,dur,cd,fix_cd,army_size,march_size,serverId,sid}]}（实机实测字段集；b_end 仅在 st=2 建造中出现）；st 枚举 AllianceTerritoryBuildStatus Locked=0/CanBuild=1/Building=2/CanGarrison=3（建成站实测 st=3=CanGarrison）；st2 枚举 KVKAllianceTerritoryBuildStatus NORMAL=0/FIREING=1/FIXING=2/NO_ACTIVE=3，面板文案依次 正常/燃烧中/维修中/未激活（实测全 0）；容量读 kvk_building.force_capacity（严格 season_id+bid 唯一匹配，缺表/不可读兜底 1200）',
    usages: [
      {
        name: 'CMD_KVK_ALLIANCE_BUILDING',
        feat: 'auto-farm',
        file: 'feats/player/auto-farm/kvk-anchor.js',
      },
      {
        name: 'CMD_KVK_ALLIANCE_BUILDING',
        feat: 'kvk-alliance-tower',
        file: 'feats/kvk/kvk-alliance-tower/constants.js',
      },
    ],
  },
  {
    cmd: 1463,
    dir: null,
    note: '',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_KVK_JUDGE_CITY_IS_CONNECT',
        feat: 'acl/kvk',
        file: 'core/acl/kvk.js',
      },
      {
        name: 'CMD_KVK_JUDGE_CITY_IS_CONNECT',
        feat: 'auto-farm',
        file: 'feats/player/auto-farm/constants.js',
      },
      {
        name: 'CMD_KVK_JUDGE_CITY_IS_CONNECT',
        feat: 'kvk-gather',
        file: 'feats/kvk/kvk-gather/constants.js',
      },
    ],
  },
  {
    cmd: 1752,
    dir: 'C2S',
    note: '拉城市皮肤技能冷却数据（{} → d.skinSkills[]）',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_GET_CITY_SKILL_DATA',
        feat: 'city-skill',
        file: 'feats/player/city-skill/constants.js',
      },
      {
        name: 'CMD_GET_CITY_SKILL_DATA',
        feat: 'war-dock',
        file: 'feats/battle/war-dock/constants.js',
      },
    ],
  },
  {
    cmd: 1753,
    dir: 'C2S',
    note: '使用/赠送城市皮肤技能（{skinId,targetUid}）',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_USE_CITY_SKILL',
        feat: 'city-skill',
        file: 'feats/player/city-skill/constants.js',
      },
      {
        name: 'CMD_USE_CITY_SKILL_SELF',
        feat: 'war-dock',
        file: 'feats/battle/war-dock/constants.js',
      },
      {
        name: 'CMD_USE_CITY_SKILL',
        feat: 'war-dock',
        file: 'feats/battle/war-dock/constants.js',
      },
    ],
  },
  {
    cmd: 1785,
    dir: 'C2S',
    note: '快速修理额度权威读（GET_QUICK_REPARE_INFO，V1 send）',
    src: '',
    fields: 'req {}（V1 send）→ resp d.{common_max,common_use,thor_max,thor_use}',
    usages: [
      {
        name: 'CMD_GET_QUICK_REPARE',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 2125,
    dir: 'C2S',
    note: '巨兽攻打——唯一写动作（BEAST_SKILL_ACTIVATE，即时结算）',
    src: '',
    fields:
      'req {wastelandIndex,troop:{armyPosList[],heroList[],formationV2,extraArmyPos}} → resp {isOk,fightValue}（即时结算）',
    usages: [
      {
        name: 'CMD_CQ26_BEAST_ACTIVATE',
        feat: 'quick-attack',
        file: 'feats/battle/quick-attack/constants.js',
      },
      {
        name: 'CMD_ATTACK',
        feat: 'wl-beast',
        file: 'feats/cq26/wl-beast/constants.js',
      },
    ],
  },
  {
    cmd: 3103,
    dir: 'C2S',
    note: '重查单个活动（ACTIVITY_GET_SINGLE_INFO，V1 send，{id}）',
    src: '公开 H5 客户端 subpack2.5c3c4.js RealActivityController.reqUpdateActivityDataById',
    fields: 'req {id} → resp 单个活动对象',
    usages: [
      {
        name: 'CMD_GET_ACTIVITY_SINGLE_INFO',
        feat: 'activity-hub',
        file: 'core/activity-hub.js',
      },
    ],
  },
  {
    cmd: 4169,
    dir: 'C2S',
    note: '查秘密武器特技次数/冷却（CD_SKILL_INFO，PB V1；发 4170 前的权威闸门）',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_SKILL_INFO',
        feat: 'secret-weapon-drop',
        file: 'feats/player/secret-weapon-drop/constants.js',
      },
      {
        name: 'CMD_CD_SKILL_INFO',
        feat: 'war-dock',
        file: 'feats/battle/war-dock/constants.js',
      },
    ],
  },
  {
    cmd: 4170,
    dir: 'C2S',
    note: '使用秘密武器特技（CD_SKILL_USE，PB V1，{header,cdSkillUse:{id,param:[x,y]}}）',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_USE_SKILL',
        feat: 'secret-weapon-drop',
        file: 'feats/player/secret-weapon-drop/constants.js',
      },
      {
        name: 'CMD_CD_SKILL_USE',
        feat: 'war-dock',
        file: 'feats/battle/war-dock/constants.js',
      },
    ],
  },
  {
    cmd: 6310,
    dir: 'C2S',
    note: '普通无双医院权威读（AVA_ASK_HOSPITAL_DATA，请求体恒 null）',
    src: '',
    fields:
      "req 体恒 null（V1 send）→ resp {list:[{id,orderId,state}]} state 0=待修 1=在修，orderId='0' 无效行",
    usages: [
      {
        name: 'CMD_AVA_ASK',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 6311,
    dir: 'C2S',
    note: '无双批量修待修（AVA_CURE_ALL_ARMYS_DATA，{ids}）',
    src: '',
    fields: 'req {ids:非空字符串数组}（目标 ∈ state0 集）',
    usages: [
      {
        name: 'CMD_AVA_CURE',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 6312,
    dir: 'C2S',
    note: '无双加速在修（AVA_SPEED_CURE，钻石/道具同一命令两种 body）',
    src: '',
    fields: 'req {ids,useGold:0|1} 钻石 | {ids,itemId,num,useGold} 道具（目标 ∈ state0∪state1）',
    usages: [
      {
        name: 'CMD_AVA_SPEED',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 6356,
    dir: 'C2S',
    note: 'TM 战场医院权威读（TEAM_MATCH_ASK_HOSPITAL_DATA）',
    src: '',
    fields: 'req 体恒 null（V1 send）→ resp {list:[{id,orderId,state}]}（TM 同 6310 族）',
    usages: [
      {
        name: 'CMD_TM_ASK',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 6357,
    dir: 'C2S',
    note: 'TM 批量修待修（TEAM_MATCH_CURE_ALL_ARMYS_DATA）',
    src: '',
    fields: 'req {ids:非空字符串数组}（TM 同 6311 族）',
    usages: [
      {
        name: 'CMD_TM_CURE',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 6358,
    dir: 'C2S',
    note: 'TM 加速在修（TEAM_MATCH_SPEED_CURE）',
    src: '',
    fields: 'req {ids,useGold:0|1} | {ids,itemId,num,useGold}（TM 同 6312 族）',
    usages: [
      {
        name: 'CMD_TM_SPEED',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 8403,
    dir: 'C2S',
    note: 'Master 战场医院权威读（MASTER_MATCH_ASK_HOSPITAL_DATA）',
    src: '',
    fields: 'req 体恒 null（V1 send）→ resp {list:[{id,orderId,state}]}（Master 同 6310 族）',
    usages: [
      {
        name: 'CMD_MASTER_ASK',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 8404,
    dir: 'C2S',
    note: 'Master 批量修待修（MASTER_MATCH_CURE_ALL_ARMYS_DATA）',
    src: '',
    fields: 'req {ids:非空字符串数组}（Master 同 6311 族）',
    usages: [
      {
        name: 'CMD_MASTER_CURE',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 8405,
    dir: 'C2S',
    note: 'Master 加速在修（MASTER_MATCH_SPEED_CURE）',
    src: '',
    fields: 'req {ids,useGold:0|1} | {ids,itemId,num,useGold}（Master 同 6312 族）',
    usages: [
      {
        name: 'CMD_MASTER_SPEED',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 9055,
    dir: 'C2S',
    note: 'Legend 战场医院权威读（TEAM_LEGEND_ASK_HOSPITAL_DATA）',
    src: '',
    fields: 'req 体恒 null（V1 send）→ resp {list:[{id,orderId,state}]}（Legend 同 6310 族）',
    usages: [
      {
        name: 'CMD_LEGEND_ASK',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 9056,
    dir: 'C2S',
    note: 'Legend 批量修待修（TEAM_LEGEND_CURE_ALL_ARMYS_DATA）',
    src: '',
    fields: 'req {ids:非空字符串数组}（Legend 同 6311 族）',
    usages: [
      {
        name: 'CMD_LEGEND_CURE',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 9057,
    dir: 'C2S',
    note: 'Legend 加速在修（TEAM_LEGEND_SPEED_CURE）',
    src: '',
    fields: 'req {ids,useGold:0|1} | {ids,itemId,num,useGold}（Legend 同 6312 族）',
    usages: [
      {
        name: 'CMD_LEGEND_SPEED',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 10007,
    dir: 'S2C',
    note: 'push 行军信息（state 1 行军/2 到达/12 交战；marchId 字符串，target.targetType=目标 pointType）',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_PUSH_MARCH_INFO',
        feat: 'alliance-defender',
        file: 'feats/alliance/alliance-defender/constants.js',
      },
      {
        name: 'CMD_MARCH_INFO',
        feat: 'auto-defense',
        file: 'feats/battle/auto-defense/constants.js',
      },
      {
        name: 'PUSH_MARCH_INFO',
        feat: 'secret-realm',
        file: 'feats/activity/secret-realm/constants.js',
      },
      {
        name: 'PUSH_MARCH',
        feat: 'wl-mine',
        file: 'feats/cq26/wl-mine/constants.js',
      },
    ],
  },
  {
    cmd: 10018,
    dir: 'S2C',
    note: 'push 瓦片增量（315 宝箱行 + 310 巨熊宝藏行；玩家城 p.cityReward 挂 pointType=1；m.state 口径 PabFightStageState）',
    src: '',
    fields:
      'push {pointInfos[],iceList[]}（315 宝箱行+310 巨熊宝藏行；玩家城 p.cityReward 挂 pointType=1；m.state 口径 PabFightStageState；iceList[].initSid）',
    usages: [
      {
        name: 'PUSH_TILEINFO',
        feat: 'auto-hunt',
        file: 'feats/player/auto-hunt/constants.js',
      },
      {
        name: 'PUSH_TILE',
        feat: 'cb-chest',
        file: 'feats/cq26/cb-chest/constants.js',
      },
      {
        name: 'PUSH_TILE',
        feat: 'feast',
        file: 'feats/cq26/feast/constants.js',
      },
      {
        name: 'PUSH_TILEINFO',
        feat: 'mask-dance',
        file: 'feats/activity/mask-dance/constants.js',
      },
      {
        name: 'PUSH_TILE_INFO',
        feat: 'secret-realm',
        file: 'feats/activity/secret-realm/constants.js',
      },
      {
        name: 'PUSH_TILE',
        feat: 'wl-beast',
        file: 'feats/cq26/wl-beast/constants.js',
      },
      {
        name: 'PUSH_TILE',
        feat: 'wl-chest',
        file: 'feats/cq26/wl-chest/constants.js',
      },
    ],
  },
  {
    cmd: 10019,
    dir: 'S2C',
    note: 'push 本人行军状态（生命周期唤醒源；到家 state=4 即补扫一轮）',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_USER_MARCH_INFO',
        feat: 'alliance-rally',
        file: 'feats/alliance/alliance-rally/constants.js',
      },
      {
        name: 'CMD_USER_MARCH_INFO',
        feat: 'march',
        file: 'core/march.js',
      },
      {
        name: 'CMD_USER_MARCH_INFO',
        feat: 'mecha-treasure',
        file: 'feats/activity/mecha-treasure/constants.js',
      },
      {
        name: 'PUSH_USER_MARCH_INFO',
        feat: 'war-dock',
        file: 'feats/battle/war-dock/constants.js',
      },
    ],
  },
  {
    cmd: 10021,
    dir: 'S2C',
    note: 'push 能量池变更（只认捐赠池 type 且点数回升时触发；KVK 混乱之源攻击消耗 Action 也推 10021）',
    src: '2026-12-24 C8S2 实机录制：902 混乱之源攻击后推 10021 {type:1,point:70,pointMax:75,reason:"WORLD_BOSS_KVK"}',
    fields:
      'push {type,point,reason,restoreSec}（只认捐赠池 type 且点数回升时触发；KVK 混乱之源 reason="WORLD_BOSS_KVK"，附带 pointMax）',
    usages: [
      {
        name: 'CMD_PUSH_ENERGY',
        feat: 'alliance-behemoth',
        file: 'feats/alliance/alliance-behemoth/constants.js',
      },
      {
        name: 'CMD_PUSH_ENERGY',
        feat: 'alliance-science',
        file: 'feats/alliance/alliance-science/constants.js',
      },
      {
        name: 'PUSH_ENERGY',
        feat: 'auto-hunt',
        file: 'feats/player/auto-hunt/constants.js',
      },
      {
        name: 'PUSH_ENERGY',
        feat: 'fear-star-rally',
        file: 'feats/player/fear-star-rally/constants.js',
      },
      {
        name: 'PUSH_ENERGY',
        feat: 'kvk-world-boss',
        file: 'feats/kvk/kvk-world-boss/constants.js',
      },
      {
        name: 'PUSH_ENERGY',
        feat: 'radar-task',
        file: 'feats/player/radar-task/constants.js',
      },
    ],
  },
  {
    cmd: 10053,
    dir: 'S2C',
    note: 'push 用户通用数据增量（danceRec/myReceiveDance、choose_hero_daily_reward、kvkWBAN 等权威值）',
    src: '2026-12-24 C8S2 实机录制：KVK 混乱之源攻击后先推 {kvkWBAN:"1"}（早于 902 响应），同秒另有 {user_day_cost_energy:"5"}',
    fields:
      'push {danceRec?,myReceiveDance?,choose_hero_daily_reward?,kvkWBAN?,user_day_cost_energy?,…} 增量键（未出现键不覆盖；kvkWBAN 为每日已攻击次数字符串）',
    usages: [
      {
        name: 'PUSH_USER_DATA_COMMON',
        feat: 'daily-deal',
        file: 'feats/player/daily-deal/constants.js',
      },
      {
        name: 'PUSH_USER_DATA_COMMON',
        feat: 'kvk-world-boss',
        file: 'feats/kvk/kvk-world-boss/constants.js',
      },
      {
        name: 'PUSH_USER_DATA_COMMON',
        feat: 'limited-time-offer',
        file: 'feats/player/limited-time-offer/constants.js',
      },
      {
        name: 'PUSH_USER_DATA_COMMON',
        feat: 'mask-dance',
        file: 'feats/activity/mask-dance/constants.js',
      },
    ],
  },
  {
    cmd: 10120,
    dir: 'S2C',
    note: 'push 本地伤兵队列入队/改态（ORDER_QUEUES_BATCH_INFO）',
    src: '',
    fields:
      "push {orderQueues:[{id,orderId,type,state}]}（只取 type=治疗且 orderId≠'0'；state 0=待修）",
    usages: [
      {
        name: 'PUSH_ORDER_QUEUES',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 10264,
    dir: 'S2C',
    note: 'push 单封新邮件到达：载荷是邮件本体（mailType/title/sendTime…）。既当「有新邮件」唤醒信号（邮件自动已读），也当「遗迹区域刷新」开田信号（auto-farm）',
    src: '',
    fields: '',
    usages: [
      {
        name: 'PUSH_SINGLE_MAIL',
        feat: 'auto-farm',
        file: 'feats/player/auto-farm/constants.js',
      },
      {
        name: 'PUSH_SINGLE_MAIL',
        feat: 'domain-treasure',
        file: 'feats/activity/domain-treasure/constants.js',
      },
      {
        name: 'PUSH_SINGLE_MAIL',
        feat: 'mail-auto-read',
        file: 'feats/player/mail-auto-read/constants.js',
      },
      {
        name: 'PUSH_SINGLE_MAIL',
        feat: 'mecha-treasure',
        file: 'feats/activity/mecha-treasure/constants.js',
      },
      {
        name: 'PUSH_SINGLE_MAIL',
        feat: 'sea-treasure',
        file: 'feats/activity/sea-treasure/constants.js',
      },
    ],
  },
  {
    cmd: 10401,
    dir: 'S2C',
    note: '',
    src: '',
    fields: '',
    usages: [
      {
        name: 'PUSH_TOOL',
        feat: 'auto-farm',
        file: 'feats/player/auto-farm/constants.js',
      },
      {
        name: 'CMD_PUSH_TOOL',
        feat: 'bargain-shop',
        file: 'feats/activity/bargain-shop/constants.js',
      },
      {
        name: 'PUSH_TOOL',
        feat: 'war-dock',
        file: 'feats/battle/war-dock/constants.js',
      },
    ],
  },
  {
    cmd: 10452,
    dir: 'S2C',
    note: 'push 联盟记录增量（建塔/毁塔事件；1031 重拉 kick 源 + 新机械田即时并入活表；KVK 堡垒电站仅作为只读重扫触发信号，不解析载荷）',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_PUSH_ALLIANCE_RECORD',
        feat: 'auto-farm',
        file: 'feats/player/auto-farm/constants.js',
      },
      {
        name: 'PUSH_ALLIANCE_RECORD',
        feat: 'auto-farm',
        file: 'feats/player/auto-farm/constants.js',
      },
      {
        name: 'PUSH_ALLIANCE_RECORD',
        feat: 'kvk-alliance-tower',
        file: 'feats/kvk/kvk-alliance-tower/constants.js',
      },
    ],
  },
  {
    cmd: 10904,
    dir: 'S2C',
    note: 'push 整条活动（PUSH_ONE_ACTIVITY，载荷含 type/extra/id）',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_PUSH_ONE_ACTIVITY',
        feat: 'activity-hub',
        file: 'core/activity-hub.js',
      },
    ],
  },
  {
    cmd: 10912,
    dir: 'S2C',
    note: 'push 活动 extra 更新（{aid,extra}；新矿脉诞生时推它）',
    src: '',
    fields: '',
    usages: [
      {
        name: 'CMD_PUSH_ONE_ACTIVITY_EXTRA',
        feat: 'activity-hub',
        file: 'core/activity-hub.js',
      },
    ],
  },
  {
    cmd: 13006,
    dir: 'S2C',
    note: 'push 跨服战场医院队列入队（CSB_HOSPITAL_QUEUE_ADD）',
    src: '',
    fields: 'push {queues:[{id,st}]}（st 0=待修入队）',
    usages: [
      {
        name: 'PUSH_CROSS_QUEUE_ADD',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 21203,
    dir: 'S2C',
    note: 'push 无双医院队列变化（只当唤醒，载荷不入状态）',
    src: '',
    fields: 'push 只当唤醒，载荷不入状态（无双医院队列变化）',
    usages: [
      {
        name: 'PUSH_AVA_HOSPITAL_CHANGE',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 21211,
    dir: 'S2C',
    note: 'push TM 战场医院队列变化',
    src: '',
    fields: 'push 只当唤醒，载荷不入状态（TM 医院队列变化）',
    usages: [
      {
        name: 'PUSH_TM_HOSPITAL_CHANGE',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 21465,
    dir: 'S2C',
    note: 'push Master 战场医院队列变化',
    src: '',
    fields: 'push 只当唤醒，载荷不入状态（Master 医院队列变化）',
    usages: [
      {
        name: 'PUSH_MASTER_HOSPITAL_CHANGE',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
  {
    cmd: 21562,
    dir: 'S2C',
    note: 'push Legend 战场医院队列变化（成员名无 CAB 段但指向同族 handler）',
    src: '',
    fields: 'push 只当唤醒，载荷不入状态（Legend 医院队列变化）',
    usages: [
      {
        name: 'PUSH_LEGEND_HOSPITAL_CHANGE',
        feat: 'repair/constants',
        file: 'core/repair/constants.js',
      },
    ],
  },
];
