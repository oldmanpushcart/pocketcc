# 英雄招募（heroRecruit）每日免费领取

日常 feat，实现体：[`src/feats/player/hero-recruit/index.js`](../src/feats/player/hero-recruit/index.js) + [`constants.js`](../src/feats/player/hero-recruit/constants.js)。
协议与判据的实录出处：英雄招募真人实录 `dashcam/store/rec/11819197501063/dashcam-rec-20261204T181949-英雄招募.ndjson`（录制文件不入库，仅存于本机 dashcam/store）（1×861 现读 + 3×862 免费单抽，全部成功）。
判据逆向出处：游戏 bundle `HeroController.doRecruit(e,t,o)`（`.tools/game-subpack2.js`，免费可用位 `r` 的分支）。

## 1. 玩法口径（用户定稿）

- 每个游戏日内，**普通招募 / 高级招募 / 技能研究** 三池只要「有免费」就自动领一次；**普通每日 5 次、每领一次约 5 分钟冷却（到点再领）**，高级/技能按各自冷却到点领，循环排空到当日无可领；领完即止，不碰付费档。
- 「有免费领取就自动执行领取，并关闭领取界面」：本 feat 经 `pocketcc.net` 直发，**不打开游戏招募面板**，结果弹窗（由打开面板那次请求的回调触发）因此不会出现——「关窗」天然满足（详见 §4）。
- 三池默认全开，可各自勾选停用；v1 不覆盖 PK 池 / 优先池（extractId 9/200/…）。

## 2. 协议表（全部 V1 `send` 通道，无 PBV2）

| cmd | 名称          | req                                                                                                  | resp 关键载荷                                                                                                                                                    | 实证                                                              |
| --- | ------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 861 | HERO_GET_DATA | `{}` 恒空体                                                                                          | 扁平对象，含 `hero1FreeTodayNum` `hero1FreeEndTime` `hero2FreeEndTime` `heroSkillFreeTodayNum` `heroSkillFreeEndTime` 等（V1 应答 data 直接是本体，无 `header`） | 录制 1 次；ts=1796379594322ms，各字段原值见 §3                    |
| 862 | HERO_RECRUIT  | `{extractId,num:1,useDiamond:false,isFree:true,useHaveNum:false}`（军级免费五连时 `num:5`，见 §3.1） | `{rewards:[{chips,resource,hero:[],items:[{itemId,itemCount}],…}]}`                                                                                              | 录制 3 次（extractId 4→2→1），全部 `data.rewards` 非空 = 受理成功 |

**池号 extractId**：普通=1、高级=2、技能研究=4（`doRecruit` 第一参，即 EXTRACT 表主键）。
**通道纪律**：861/862 录制 `dir=req:send`（V1 旧 JSON 链路），feat 用 `net.send`，**不是 `sendPBV2`**（NRequestIdV2 枚举曾误导，已按录制 `dir` 字段定死）。
**应答配对注意**：V1 应答 `rt` 是请求内部 MsgID（实测与 `req.ts` 差 ~1ms，非相等），故对拍不靠 `rt===ts` 配对，逐笔按应答体 `rewards` 独立判定。

## 3. 免费可领判据（逐字复刻 `doRecruit` 的 `r` 分支，`num=1` 口径，now = `gameData.serverTime()` 服务器秒）

| 池      | 判据（同时满足才可领）                                                                              | 录制实值（now≈1796379594s）                                                               |
| ------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 普通(1) | `hero1FreeTodayNum > 0 && hero1FreeEndTime < now`                                                   | 5 > 0 且 300 < now ⇒ 可领（当日 5 次；领后 `hero1FreeEndTime` 推到 now+5min，逐次到点领） |
| 高级(2) | `hero2FreeEndTime > 0 && hero2FreeEndTime < now`（该字段是 epoch 秒，过点即落过去）                 | 1796020734 < now ⇒ 可领                                                                   |
| 技能(4) | `cap > 0 && heroSkillFreeTodayNum < cap && heroSkillFreeEndTime < now`（cap=`DATACONFIG["20009"]`） | 0 < cap 且 300 < now ⇒ 可领（cap 见 §5 边界）                                             |

字段单位实证（本 feat 关键纠偏）：三池的 `*FreeEndTime` **都是「下次可领」的 epoch 服务器秒**，客户端直接读进比较位（`_heroSkillFreeEndTime = getProperty(resp,'heroSkillFreeEndTime',0)`，无 ×1000），与 `ServerTime`（秒）同口径比较，判据即 `< now`。录制里 `hero1FreeEndTime=300` / `heroSkillFreeEndTime=300` 是「早已就绪」的小/旧 epoch（恒 < now ⇒ 首轮可领），**并非「剩余秒」常量**；每领一次，服务器会把对应 `*FreeEndTime` 推到未来（普通约 +5 分钟、高级/技能按各自冷却），届时 `< now` 不成立即处于冷却中。`hero1FreeTodayNum`（剩余次数）/ `heroSkillFreeTodayNum`（已用次数）则是「当日额度」维度，与冷却 epoch 共同决定可领（任一不满足即不领）。

> **首版 bug 与本版修复**：误以为普通/技能的 EndTime 恒小、只由次数闸门控制，`idleDelay` 便只把「高级冷却到点」纳入唤醒，结果普通领一次后被推到的 now+5min 冷却点没人管 → 睡到日界，当日只领 1 次。本版按「各池冷却到点」精确排程唤醒，根治漏领。

### 3.1 军级免费五连（Free Sweep，2026-12-31 补）

游戏源码（主 bundle `HeroController`，只读分析素材不入库）：

```js
// getIsCanHeroFreeRecuitSweep()
if (!UserData.FunctionOn(FunctionKey.task_relax_recruit)) return false;
var e = Number(getDataConfigData(79088));
return !(UserData.VipLevel < e);

// doRecruit(e, t, o) 单抽流程后追加（e=池号、t=抽数、r=免费可用）
if ([1, 4, 200].indexOf(e) !== -1 && this.getIsCanHeroFreeRecuitSweep()) {
  var s =
    e === 1 || e === 200
      ? HeroController.hero1FreeTodayNum
      : Number(getDataConfigData(20009)) - HeroController.skillRecruitLeastTimes;
  if (t === 1 && s === 5) {
    r = true;
    t = 5;
  }
}
```

即「功能位 `task_relax_recruit` 开 + 军级 ≥ 配置表 `79088` + 剩余免费恰 5」时，`[1,4,200]` 池的单抽请求被改成
`t=5, r=true`；`heroRecruit` 拼的仍是同一条 862，只把 `num` 换成 5。feat 覆盖其中普通 `1` 与技能 `4`（`200` 不在支持池）：

- 判据：普通 `hero1FreeTodayNum === 5`；技能 `DATACONFIG 20009` 上限 − `heroSkillFreeTodayNum === 5`（**严格等于**，不是 ≥5）；
- 资格满足且剩余恰 5：发 `862 {extractId:getHeroPickConfig(e),num:5,useDiamond:false,isFree:true,useHaveNum:false}`，一次免费五抽；
- 资格不满足 / 剩余 1–4：仍逐次 `num:1`；高级 `2` 与券补不参与；
- 复刻游戏：该分支满足时即使 `*FreeEndTime` 还在未来，`normalReady` / `skillReady` 也视为可领（游戏 `doRecruit` 在本分支直接把 `r` 置 true，UI 免费按钮同样不看冷却）；
- 资格每轮现读：`gameData.functionOn('task_relax_recruit')` + `userData().VipLevel` + `gameConf.dataConfig(79088)`；缺字段/异常按 false（fail closed，不误发五抽）；
- **降级兜底**：`num=5` 的包一旦没成功（服务器拒收或未上线），本游戏日该池退回逐次 `num:1`（`sweepDown`）。剩余免费仍是 5 时单抽恒合法，降级不影响当日额度；不降级则因 sweep 绕过 `*FreeEndTime`，会在「剩余仍 5 但冷却未到」的窗口里按 `CLAIM_GAP_MS` 反复重发；
- 无新命令、无新协议字段、无新配置/存档键；`extractId` 仍走既有 `getHeroPickConfig` 替换链。

> 证据分级：**客户端源码确认；尚无实际 `num=5` 抓包**。实机验收点见 §6；若服务端拒收 `num=5` 或 861 字段口径不同，降级路径会自动回到逐次单抽，无需改配置。

## 4. feat 实现要点

- **控制模式**：A 族 [`createCycle`](../src/core/cycle.js) 电平调和；全部触发（kick/唤醒/续领）汇入 `cycleRun`，无独立常驻定时器。
- **直发即「不弹窗」**：`net.send(862, body)` 不传 `nativeTarget`/`nativeCallback`，游戏 per-request 回调链不触发 → 不打开招募/奖励面板，无需 `ui.close`（区别于 [`daily-supply`](../src/feats/player/daily-supply/api.js) 的原生捕获：那条要重放游戏回调才能正确回写商城红点，本池的奖励以 861/推送为准，无需重放）。
- **每拍先读后领 + 按池冷却唤醒**：`cycleRun` 开头发一次 861 现读权威免费态（服务端为准，手动领取/冷却回写自然反映），据此 `planPools` 列出本轮该领的池；本轮领到 → `CLAIM_GAP_MS`(5s) 再现读排空，无可领 → `idleDelay` 取「各池冷却到点 `nextReadyMs`」与「本地日界」较早者——`nextReadyMs` 遍历「已开 + 今日仍有额度 + 当前不可领」的池，按其 `*FreeEndTime` 未来 epoch 取最早唤醒点（普通 5 分钟到点即领、高级/技能到点领），封顶 `WAIT_CAP`；读不到任何未来冷却点但仍有额度（缺读/漂移）退 `IDLE`(15min) 巡检；全部领空睡到日界。各池连续被拒只做日志降噪（`REJECT_LOG_ESCALATE`），排程交给冷却 epoch 不靠全局退避。
- **领取后即时刷新状态**：每轮现读 861 后即 `pokePanel()`（含各池冷却态，避免「无领可排」的轮次里面板停在领前旧快照）；本轮领到东西再即时现读一次 861 刷新，使状态行当场从「剩 N·可领」翻成「剩 N-1·冷却 M 分」，不等下一拍。
- **配置契约**：`toModuleCfg = normalize`（产出 `{normal,advanced,skill}`，三池默认开，仅显式 `false` 才关，`enabled` 由 registry 追加不读）；`configure` 整体接收归一化产物、运行中 `cycle.kick()` 即时重判范围。
- **只读 + 发包**：不改写游戏本地数据、不 OpenUI、不模拟点击；`offInCombat:false`（领免费属商店侧动作，无战斗语义）。
- **面板**：`领取范围` 三 checkbox（普通/高级/技能，默认开）；`当前状态` 四只读 text 行（今日 `已领 x/y` / 普通剩 N·可领|冷却 M 分 / 高级可领|冷却剩 M 分 / 技能 x/cap·可领|冷却 M 分），值随 `EVT.UI_REFRESH` 与开面板就地重算，纯读最近一次 861 快照，零额外发包。冷却行让用户直观看到 5 分钟间隔而非误判「卡住不领」。

## 5. v1 边界（明确不做）

| 项                        | 原因                                                                                            |
| ------------------------- | ----------------------------------------------------------------------------------------------- |
| PK 池 / 优先池（9/200/…） | 用户诉求仅三池；无对应实录，宁缺不猜 body                                                       |
| 钻石 / 连抽 / 用券        | `useDiamond` 恒 false、`useHaveNum` 恒 false，只做免费；`num` 除 §3.1 军级免费五连（`5`）外恒 1 |
| 军级五连的资格白名单      | 只按游戏原式现读（功能位 + 军级门槛），不做本地开关、不缓存；`num=5` 一旦没成功即本日退回单抽   |
| 技能每日上限读不到        | `DATACONFIG["20009"]` 缺读返 0 → 技能池判「不可判定」不领（宁可不领绝不误发），其余两池不受影响 |
| 跨 reload 的今日累计      | `claimed.n` 为内存态，仅供面板反馈；真正是否还有免费以每轮 861 服务端权威为准                   |

## 6. 验证

- 单测：[`tests/feats/hero-recruit.test.js`](../../tests/feats/hero-recruit.test.js)（normalize 三池默认开 / recruitBody 逐键序 / normalReady / advancedReady / skillReady / cooldownMs / poolReadyAt / advancedCooldownMs / poolGate 额度口径 / nextReadyMs 最早到点 / planPools 剔除 / idleDelay 日界兜底，**含「普通领后 5 分钟冷却须精确唤醒（idleDelay≈5min 而非日界）」回归**；判据字段值取自录制原样）。
- 录制对拍：[`scripts/verify-manifests/hero-recruit.mjs`](../../scripts/verify-manifests/hero-recruit.mjs)，`npm run verify:hero-recruit`。HARD：D1 写请求载荷逐键形态（免费 `num∈{1,5}`、`num=5` 仅普通/技能、券抽仅高级池单抽）、D2 发送通道恒 `req:send`、D3 861 免费态三键齐全；观察：D4 862 应答 rewards、D5 三池覆盖、D6 领取时机复核（军级五连样本单独跳过，旧镜像不含该分支）。协议字典直接 import feat `constants.js`，判据不另起炉灶。
- 实机验收（需满足军级的账号）：① 当日普通剩余免费 5 → 只发一笔 `num:5,isFree:true`，下一次 861 普通剩余归 0；② 技能剩余免费 5（`cap-已用=5`）同上，`extractId` 仍为 `getHeroPickConfig(4)` 的映射值；③ 剩余 1–4 或功能位关闭 → 仍逐次 `num:1`；④ 高级池/券补恒 `num:1`、无 `isFree:true`。
- 结构性改动需重跑 `npm run build` / `npm test` / `npm run lint` / `npm run arch` / `npm run ui-snapshot`（新增 feature 卡片，UI 基线需 `npm run ui-snapshot:baseline` 后复核）。

## 7. 变更记录

- 2026-12-31 补军级免费五连（Free Sweep）：`task_relax_recruit` 开启且 `VipLevel >= DATACONFIG 79088`、普通/技能剩余免费恰为 5 时，同一条 862 改 `num:5,isFree:true`；新增 `canFreeSweep` / `freeRecruitNum` 纯函数与 `readFreeSweepEligible` 现读，资格不满足仍逐次单抽；同步单测与 §3.1（游戏源码摘录随文档入库，分析素材本身不入库）。
- 2026-12-31 上条的评审整改：① 对拍 manifest D1 放行 `num:5` 形态（原规则写死 `num===1`，会把将来的真机五连录制判成 HARD 违例），D6 对五连样本单独跳过；② 五连包未成功即本日该池降级回 `num:1`（`sweepDown`），堵住「sweep 绕过 `*FreeEndTime` → 冷却窗口内按 `CLAIM_GAP` 重发」的空转；③ 计划稿 `<plan-hero-recruit-free-sweep.md>` 并入本篇后删除（含作者本机缓存绝对路径，按「分析素材不入库」口径不应提交）。
- 2026-12-04 首版：861 现读 + 862 免费单抽直发；三池（普通 1 / 高级 2 / 技能 4）可领判据逐字复刻 `doRecruit`；createCycle 续领排空 + 冷却/日界择时 + 被拒退避；面板三勾选 + 四只读状态行；单测 + 对拍 manifest + 菜单挂载（player 组，`showFields:true`）+ `remote.entry.js` import。
- 2026-12-04 修复「普通只领 1 次、5 分钟冷却后不续领」：定位首版把 `hero1FreeEndTime`/`heroSkillFreeEndTime` 误读为「剩余秒」常量，`idleDelay` 只盯高级冷却、未把普通/技能领后被推到的未来 epoch（约 now+5min）纳入排程 → 首轮领后睡成日界漏领。新增 `cooldownMs`/`poolReadyAt`/`poolGate`/`nextReadyMs`，`idleDelay` 改按「各池冷却到点」精确唤醒（仍有额度却读不到 epoch 退 15min 巡检、领空睡日界），被拒退避改为按池日志降噪；面板状态行加冷却显示；补 6 条单测含 5 分钟冷却唤醒回归。可领判据本身不变（`< now` 一直正确）。
