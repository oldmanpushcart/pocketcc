# day-window.js — 游戏日「日界结算窗」的公共口径

**一句话**：0 点日界刚过的那 90 秒里，服务器/推送里的「今日已领满、次数用完、配额耗尽」都可能是**昨天的余账**；凡是据此落「今日已解决」日戳的链，必须先睡出结算窗再判。

## 1. 事故与根因

2027-01-01 玩家 `14179309129759` 的英雄大满贯钻石特惠礼包整天没领（`dashcam` 实证）：

- 841 快照里 `260824012.extra.diamondBuyCountMap = {0:0}` 是**日界前**发出的那一帧带进来的；
- 真正表示「日界已归零」的 10912 推送 `count=1` 在 267ms 之后才到；
- feat 在这个瞬时用旧字段判「今日配额已耗尽」，落下 `claimed=true` 的日戳；
- 随后到达的正确推送被本地日戳短路 —— 整整一天不领。

这不是单个 feat 的问题，而是同一类「**在数据落定前就把结论写死**」：日额度、日限购、免费领取、广告次数……所有按 0 点刷新的链都有这个窗口。

## 2. 口径（唯一的真相）

`src/core/day-window.js` 只做纯时钟换算，**不自行推算日界**（游戏日界带 UTC 偏移，必须由调用方传 `gameData.nextDailyResetTs(now)` 的结果进来）：

| 导出                    | 语义                                                                |
| ----------------------- | ------------------------------------------------------------------- |
| `DAY_SETTLE_SEC = 90`   | 结算窗时长：日界后这么久内到手的数据不作数                          |
| `dayStartOf(nextReset)` | 由「下一日界」反推当前游戏日 0 点（服务器秒）                       |
| `settleAtSec(dayStart)` | 结算窗结束时刻 = 日界 + 90s                                         |
| `inSettleWindow(now, dayStart)` | 是否仍在窗内                                                |
| `msUntilSettled(now, dayStart)` | 距窗末多少毫秒（窗内唯一合法的「短睡」时长）；服务器钟不明时按窗内处理 |
| `serverSecToLocalMs(sec, nowSec)` | 服务器秒 →「本机 `Date.now()` 基」毫秒（相对位移，抵消 ±2s 偏差）  |
| `authoritySinceMs(dayStart, nowSec)` | 当日权威证据的最早取数时刻：hub 字段取数 ≥ 该值才算当日权威 |

## 3. 四条纪律

1. **判日只认游戏日界**：`gameData.nextDailyResetTs()`，不用本机日历日（`todayStr` 只能做账本键，不能做「今天还能不能领」的闸门）。
2. **窗内不下结论**：`inSettleWindow` 为真时，「已领满 / 已兑满 / 被拒 / 次数为 0」一律按**未知**处理 → 返回 `msUntilSettled()` 睡到窗末再判。
3. **睡到日界的缓冲必须盖住窗**：日界缓冲常量一律由 `DAY_SETTLE_SEC` 推导（常见写法 `DAY_SETTLE_SEC * 1000 + 5000`，多出的 5s 抖动避开秒级漂移）。
4. **当日归属锚在发起时刻**：应答（成功或被拒）算哪一天，看**请求发出时**的游戏日，不看回执到达时；跨日回执丢弃或记到发起日，不得写进新日的日戳/账本。

## 4. 已接入的链

源码闸见 `tests/feats/day-settle-window-guard.test.js`（新增日额度链时一并登记）：

| 链                              | 文件                                        | 窗内处置                              |
| ------------------------------- | ------------------------------------------- | ------------------------------------- |
| 英雄大满贯礼包                  | `activity/aureole-gift/index.js`            | 窗内次数不作数，睡到窗末              |
| 领域寻宝礼包                    | `activity/domain-treasure-gift/index.js`    | 同上                                  |
| 摇摇机/幸运机                   | `activity/aureole-slot/index.js`            | 影子集 `drawn/rejected` 随日界换新    |
| 花车空投                        | `activity/floatcar/index.js`                | 日额熔断按游戏日归属，窗内不熔断      |
| 假面舞会                        | `activity/mask-dance/index.js`              | 窗内只认本地镜像，领取按发起日入账    |
| 砍价商城兑换(860)               | `activity/bargain-shop/index.js`            | 窗内不判「兑满」，日键锚发起时刻      |
| 免费套装金币(3963/3965)         | `player/decoration-free-gift/index.js`      | 周界窗内读到 0 不落周戳               |
| 限时特惠(742)                   | `player/limited-time-offer/index.js`        | 窗内 742 被拒不落日戳                 |
| 至尊月卡·广告特权(9706/9708)    | `player/monthly-card/ad-rewards.js`         | 窗内全 capped / 被拒都不落戳          |
| 至尊月卡·每日礼包(750)          | `player/monthly-card/gift.js`               | 窗内不发 750                          |
| 军级宝箱(2002)                  | `player/vip-daily-gift/index.js`            | 窗内静置（叠加原有严格大于判据）      |
| 每日特惠(9884)                  | `player/daily-deal/index.js`                | 窗内不发 9884                         |
| 沙盘演习(1661)                  | `player/sandbox-drill/index.js`             | 窗内连查询都不发                      |
| 广告钻石(9706/9707)             | `player/ad-diamond/index.js`                | 窗内不读权威态                        |

**尚未接入（已知残余）**：`fear-star-rally`、`daily-supply` 仍以本机日历日算日界，但各自带 10 分钟满额复检 / 1 小时宽限窗，窗内不会整日锁死；`cq26/*`、`beast-breed`、`mine-cave/steal-pack` 的日键只用于账本与拉黑集合，丢的是单目标而非整日。

## 5. 反模式（review 时直接打回）

```js
// ✗ 日界刚过就信服务器口径
if (count <= 0) { saveStamp(today, true); return sleepToNextDay(); }

// ✗ 睡到日界不抬过结算窗
return (nextReset - now) * 1000 + 30 * 1000;

// ✗ 用本机日历日当「今天还能不能领」的闸门
if (lastDay === todayStr()) return IDLE;

// ✓
var settleLeft = msUntilSettled(nowSec, dayStartOf(gameData.nextDailyResetTs(nowSec)));
if (settleLeft > 0) return settleLeft;
if (count <= 0) { saveStamp(today, true); return sleepToNextDay(); }
```

## 6. 变更记录

- 2027-01-01：首版。因英雄大满贯漏领事故建立统一口径（结算窗 90s），并把 13 条日额度链一次性接入；同日补 `msUntilSettled` 的「服务器钟不明按窗内」语义，避免时钟缺失被误判成已出窗。
