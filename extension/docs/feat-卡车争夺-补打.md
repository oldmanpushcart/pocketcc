# 卡车争夺 · 补打清单（次优先级拦截）

> 实现：`src/feats/player/truck-intercept/index.js`（feat 主体内的补打清单增量，非独立 feat）。
> 交互预览：[prototypes/truck-intercept-makeup/index.html](../../../prototypes/truck-intercept-makeup/index.html)。
> 状态：**已落地（2026-12-31 改版）**——原「白天只记不打入池 + 窗口内直发」机制已实证失效并删除（见 §2、§6）。

## 1. 背景与诉求

主拦截清单（`TRUCK_ITEM_POOL`：高级催化剂 820016 / 69359 / 1600029 / 2300003）全天生效，但玩家的次优目标（紫色万能碎片、芯片宝箱等）不值得全天拦截。玩家诉求：一份**补打物品清单**，与主清单**互斥**，作为补充：

- 列表里出现命中补打清单、且不命中主清单的卡车 → **就地攻打**；
- 优先级排全部主清单之后（吃剩余配额），不抢占主清单的名额；
- 与主拦截**共用**当日 `loot_num_max_daily` 配额。

## 2. 协议证据（dashcam 实证）

| 判据 | 出处 | 结论 |
| --- | --- | --- |
| 6476 只认当前随机列表内的车 | 会话 `dashcam-rec-20261231T072032-14179309129759-*.part.ndjson`：攒下的 7 台旧车在 23:00 逐台直发 6476，7/7 业务拒，ack `pbAckV2.header.d = mail_title10011`（`references/字典表.txt:2664` = 「您来晚了」） | **6476 直发列表外 truckId 一律被拒**——攒着晚打没有出路 |
| 被刷走的车会回归列表 | 同日 `march-info` / 列表报文对拍：324 / 594 台被刷走后又刷回，最短 17 分钟、最长 2.7 小时；`1163538585` 于 23:11:43 回归且 `lootNum` 仍为 1 | 「不在当前列表」≠「不可拦截」，只是要**等它回到列表再打**，不能直发 |
| 拒因不是被抢光 | `escort_truck` 表（50336 档 `loot_num_max=5`、`fail_times=2`）与 `lootNum` 快照：被拒 7 台 `lootNum` 为 0~1 | 拒因是**列表成员校验**，不是物资耗尽 |
| 6476 载荷 | `{funcType, truckId, troop}`，不含任何列表成员凭证 | 客户端无法自行构造「合法」请求，唯一合法来源就是列表视图 |
| 攻击后真相来源 | 6476 应答携带 `lootTruckView`（存货 / 已被抢状态） | 不做**发包前**预判：打出去，让应答裁决 |
| truckId 形态 | 雪花 Int64 POJO `{_low,_high}` | 原样透传回发，禁止数值化（精度丢失） |

## 3. 关键决策

- **删掉补打池与补打开始时间**：服务端只认当前列表，入池攒车的价值为零，反而制造「窗口到点 7 连拒」这类假死弹窗。`version` 5 → 6，`migrate` 直接 `delete c.makeupStart`。
- **补打降级为「次优先级清单」**：候选来源、匹配、互斥逻辑全部保留，只是**命中即打**（`buildCandidates` 里 `rank = order.length + 1`），不再有窗口/入池/唤醒钳制/池消费。
- **零发包预判**（沿用）：存货与可打次数不预判，由 6476 应答 `lootTruckView` 裁决；被拒计入列表路径统一的 `rejectStreak`（两连拒停手），不再需要「池拒不连坐」的特例。
- **互斥纪律（双向）**：两份清单共用同一表推导货物池（`truckItemPool`），候选侧互相剔除——`makeupCandidates` = 货物池 − 主清单在列项、`mainCandidates` = 货物池 − 补打在列项；`configure` 侧再以当前 `order` 收敛补打集兜底。同一物品不允许同时挂两份清单。互斥按「当前在列项」动态判（主清单是玩家自组 dynlist 组合档）。

## 4. 数据模型

配置：`makeupItems: []`（id 数组）；`version` 5 → 6，`migrate` 删除 `makeupStart`；`toModuleCfg` 归一为运行时 `makeup.{items}`。无持久化池、无新建存储键（旧键 `truckIntercept.pool` 随机制删除，遗留数据不再读取）。

## 5. 一日节奏

无节奏，全天一致：每轮 `buildCandidates` 扫描列表 → 主清单命中按 rank 排序 → 补打命中（且不命中主清单）的卡车追加为 `rank = order.length + 1` 的候选 → `consume` 按 rank 升序打，配额用尽即停。

## 6. 面板（见预览）

- 状态区三行：`今日拦截` / `今日刷新列表` / `当前刷新频率`（原 `补打池` 行与「补打开始」字段已删除）。
- 设置区四组折叠（默认收起、折叠头带摘要）：`拦截设定`（品级/目标物品/战斗预设）、`补打设定`、`扫描节奏`、`拦截判定`。
- `补打设定` 仅剩一个字段：`补打物品`（dynlist 组合档，候选 = 货物池 − 主清单在列项，与 `目标物品` 同池双向互斥；弹层同款「常用在前 + 展开全部」，常用四项全在主清单时整体退化为全量直列，见 dynlist `splitPool`）。摘要为 `物品 n · 次优先级` / `未配置`。

## 7. 遗留与回退

- 旧存档/旧面板的 `makeupStart` 由 `migrate` 丢弃，无需用户操作。
- 若日后想在补打上提高命中率，方向是**加密列表刷新**（6474 重随机直到出现目标物品，命中即打）而不是攒车直发——后者已被服务端明确拒绝。

## 8. 测试与验收

- `tests/feats/truck-intercept-makeup.test.js`（3 例）：补打命中匹配（空槽不算命中）/ 注册契约（v6 defaults、`makeupStart` 删除、`migrate` 丢弃该键、`toModuleCfg` 只归一 `makeup.items`）/ 面板候选输入形状。
- 全量回归：`node --test`、`npm run build`、`npm run lint`（0 error）、`npm run arch`、`npm run ui-audit -- --check`（320/360 两档 0 FAIL）。
