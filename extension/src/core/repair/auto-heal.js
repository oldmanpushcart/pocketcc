/**
 * 快速修理 · 自动治疗（244 一键降级 + 205/218 降级后合成）。
 *
 * 口径与边界：
 *   - 244 AUTO_DOWN_ALL_ARMY 只带军种（101 陆 / 201 海 / 301 空），服务端把该军种全部 State=1
 *     伤兵一起治疗：down=1 降一级、down=0 原级恢复；必须走 sendPBV2（V1 send 会被当坏包断链）。
 *     dashcam 实证 store/rec/11981629951662 20261216/20261218 录制。
 *   - 招式策略来自 autoHealMatrix：只降级（mode=1）发 244 后不再合兵；降级合成（mode=2）在 244
 *     应答落地后按权威 ArmyData 重算该军种普通可合兵部队（ArmyData 推送更新伤兵离队，等待窗口
 *     8s/400ms，超时仍按当前权威态尝试一次）。
 *   - 合成与战备坞同口径：图上实例 205（{armyIds} 偶数切片单批 ≤50，res==='suc' 才记落地）；
 *     仓库实例 218（{buildId,delId,targetId} 两件须同仓，res==='suc' 才记落地，成功且回执带
 *     armyId 时经唯一写口 army.applyMergeUpgrade 回写本地 UserData）。失败/被拒按已合数收短，
 *     不在这里重试下一轮（由 push/心跳触发下一次自动循环）。
 *   - 同军种 244 成功后本地 15s 抑制，避免推送滞后时同军种二次发包。
 *   - 开放闸 gameData.quickDowngradeGate() 不通过时跳过自动治疗且不阻塞普通维修；状态栏可见。
 *   - 只读 + 发包：不改本地队列，除 218 升级回写外无任何本地写操作。
 */
import { CODE_NOT_SENT, parseData, rejectText, sleep } from '../util.js';
import { army, gameData } from '../game-api.js';
import { netApi } from '../net.js';
import { bus, EVT } from '../bus.js';
import { autoHealArms } from './model/schema.js';
import {
  CMD_ARMY_BATCH_MERGE,
  CMD_ARMY_WAREHOUSE_MERGE,
  CMD_AUTO_DOWN_ALL_ARMY,
} from './constants.js';

/** @type {number} 244 治疗后等待伤兵离队（ArmyData 推送落地）的总窗口（毫秒） */
export const AUTO_HEAL_WAIT_MS = 8000;
/** @type {number} 伤兵计数轮询间隔（毫秒） */
export const AUTO_HEAL_POLL_MS = 400;
/** @type {number} 同军种 244 本地抑制窗口（毫秒）：推送滞后时避免重复发包 */
export const AUTO_HEAL_SUPPRESS_MS = 15000;
/** @type {number} 205 单批实例数上限（与战备坞同口径，偶数切片） */
export const AUTO_HEAL_BATCH_MAX = 50;
/** @type {number} 205/218 连发间隔（毫秒） */
export const AUTO_HEAL_MERGE_GAP_MS = 150;

/** @type {Object<string, number>} 军种 → ARMY.type */
export const AUTO_HEAL_ARM_TYPES = { land: 101, navy: 201, air: 301 };

/** @type {Object<string, string>} 开放闸原因 → 状态栏短文案 */
const BLOCKED_TEXT = {
  账号数据未就绪: '数据未就绪',
  等级未达一键治疗门槛: '等级不足',
  当前区服未开放一键治疗: '区服未开',
  一键治疗开关未开启: '功能未开',
};

/** @type {Object<number, number>} 军种 → 最近一次 244 成功发包时间（毫秒） */
var healSentAt = Object.create(null);

/** 运行态（状态栏读取；不落盘） */
var runtime = {
  phase: 'idle',
  blocked: '',
  lastDown: 0,
  lastRestored: 0,
  lastMerged: 0,
  lastAt: 0,
};

function emitRefresh() {
  try {
    bus.emit(EVT.UI_REFRESH);
  } catch (e) {
    // 面板未挂载时无监听者，忽略
  }
}

function setPhase(phase) {
  if (runtime.phase === phase) return;
  runtime.phase = phase;
  emitRefresh();
}

function abortedOf(deps) {
  if (!deps) return false;
  if (typeof deps.alive === 'function' && !deps.alive()) return true;
  var sig = typeof deps.signalOf === 'function' ? deps.signalOf() : null;
  return !!(sig && sig.aborted);
}

function signalOfDeps(deps) {
  return deps && typeof deps.signalOf === 'function' ? deps.signalOf() : null;
}

function quickGate() {
  try {
    if (gameData && typeof gameData.quickDowngradeGate === 'function') {
      var g = gameData.quickDowngradeGate();
      if (g && typeof g === 'object') return g;
    }
  } catch (e) {
    // 数据未就绪按闸门关闭处理
  }
  return { ok: false, reason: '账号数据未就绪' };
}

/**
 * 开放闸拒绝原因 → 状态栏短文案。
 * @param {string} reason quickDowngradeGate().reason
 * @returns {string}
 */
export function autoHealBlockedLabel(reason) {
  return '未开放：' + (BLOCKED_TEXT[reason] || reason || '不可用');
}

/**
 * 自动治疗运行状态文案（状态栏第一行）：
 *   未开启（矩阵全 0）/ 未开放：xxx（闸门关闭）/ 降级中 / 合成中 / 空闲 · 上次降级 N [/ 合成 M 对]。
 * @param {object} cfg 配置
 * @returns {string}
 */
export function autoHealStatus(cfg) {
  var arms = autoHealArms(cfg);
  if (!arms.length) return '未开启';
  var gate = quickGate();
  if (!gate.ok) return autoHealBlockedLabel(gate.reason);
  if (runtime.phase === 'down') return '降级中';
  if (runtime.phase === 'merge') return '合成中';
  if (runtime.phase === 'blocked' && runtime.blocked) return autoHealBlockedLabel(runtime.blocked);
  if (runtime.lastAt > 0) {
    if (runtime.lastDown > 0) {
      var s = '空闲 · 上次降级 ' + runtime.lastDown;
      if (runtime.lastMerged > 0) s += ' / 合成 ' + runtime.lastMerged + ' 对';
      return s;
    }
    if (runtime.lastRestored > 0) return '空闲 · 上次恢复 ' + runtime.lastRestored;
    if (runtime.lastMerged > 0) return '空闲 · 上次合成 ' + runtime.lastMerged + ' 对';
  }
  return '空闲';
}

/**
 * 运行态快照（测试/诊断用）。
 * @returns {{phase:string, blocked:string, lastDown:number, lastRestored:number, lastMerged:number, lastAt:number}}
 */
export function autoHealRuntime() {
  return Object.assign({}, runtime);
}

/**
 * 解析 244 应答 downInfos（down=1 降级 / down=0 原级恢复）。
 * @param {*} raw 应答 data（对象或 JSON 串）
 * @returns {{total:number, down:number, restored:number}}
 */
export function parseDownInfos(raw) {
  var d = parseData(raw);
  var list = d && Array.isArray(d.downInfos) ? d.downInfos : [];
  var down = 0;
  var restored = 0;
  for (var i = 0; i < list.length; i++) {
    var e = list[i];
    if (!e || typeof e !== 'object') continue;
    var v = Number(e.down);
    if (v === 1) down++;
    else if (v === 0) restored++;
  }
  return { total: down + restored, down: down, restored: restored };
}

/**
 * 挑选可合兵普通规格：同军种、非雷神、未满级（level < maxLevel 且 maxLevel>0），按等级升序。
 * @param {number} armyType 军种 101/201/301
 * @param {number[]} ownedIds 已持有规格 id
 * @param {function(number):object|null} specOf 规格查询
 * @returns {number[]}
 */
export function selectMergeSpecIds(armyType, ownedIds, specOf) {
  var type = Number(armyType) || 0;
  var rows = [];
  var seen = Object.create(null);
  var ids = Array.isArray(ownedIds) ? ownedIds : [];
  for (var i = 0; i < ids.length; i++) {
    var aid = Number(ids[i]) || 0;
    if (!(aid > 0) || seen[aid]) continue;
    seen[aid] = 1;
    var sp = typeof specOf === 'function' ? specOf(aid) : null;
    if (!sp) continue;
    if ((Number(sp.type) || 0) !== type) continue;
    if (sp.tier === 'thor') continue;
    var lv = Math.floor(Number(sp.level) || 0);
    var maxLv = Math.floor(Number(sp.maxLevel) || 0);
    if (!(lv > 0) || !(maxLv > 0) || lv >= maxLv) continue;
    rows.push({ id: aid, level: lv });
  }
  rows.sort(function (a, b) {
    return a.level - b.level || a.id - b.id;
  });
  var out = [];
  for (var j = 0; j < rows.length; j++) out.push(rows[j].id);
  return out;
}

function retData(ret) {
  return parseData(ret && ret.data);
}

async function sendCmd(cmd, body, opts, log) {
  if (!netApi || typeof netApi.sendGuarded !== 'function') return null;
  try {
    return await netApi.sendGuarded(
      cmd,
      body,
      Object.assign(
        {
          onError: function (err, c) {
            if (log) log.warn('auto-heal send failed. cmd=%s;err=%s', c || cmd, err && err.message);
          },
        },
        opts || {},
      ),
    );
  } catch (e) {
    if (log) log.warn('auto-heal send threw. cmd=%s;err=%s', cmd, e && e.message);
    return null;
  }
}

function warehousePair(store, used, usedPrefix) {
  var groups = Array.isArray(store) ? store : [];
  for (var g = 0; g < groups.length; g++) {
    var grp = groups[g];
    if (!grp || !Array.isArray(grp.ids)) continue;
    var live = [];
    for (var i = 0; i < grp.ids.length && live.length < 2; i++) {
      var id = String(grp.ids[i]);
      if (id && !used[usedPrefix + id]) live.push(id);
    }
    if (live.length >= 2) {
      return { buildId: String(grp.buildId), delId: live[0], targetId: live[1] };
    }
  }
  return null;
}

function poolMapIds(pool, used, usedPrefix, want) {
  var out = [];
  var map = pool && Array.isArray(pool.map) ? pool.map : [];
  for (var i = 0; i < map.length && out.length < want * 2; i++) {
    var id = String(map[i]);
    if (id && !used[usedPrefix + id]) out.push(id);
  }
  return out;
}

/**
 * 单个规格的合兵：图上 205 批量 → 仓库 218 同仓逐对；任一拒绝/非 suc 按已合数收短。
 * @param {number} src 源规格 id
 * @param {object} pool mergePools 给出的池
 * @param {number} pairs 目标对数
 * @param {object} used 全局实例账本（armyId#id）
 * @param {object} deps 运行依赖
 * @returns {Promise<number>} 实际落地对数
 */
async function mergeSpec(src, pool, pairs, used, deps) {
  var log = deps && deps.log;
  var prefix = src + '#';
  var done = 0;
  while (done < pairs) {
    if (abortedOf(deps)) break;
    var remain = pairs - done;
    var want = Math.min(remain, Math.floor(AUTO_HEAL_BATCH_MAX / 2));
    var mapIds = poolMapIds(pool, used, prefix, want);
    if (mapIds.length >= 2) {
      var even = mapIds.length - (mapIds.length % 2);
      var batch = mapIds.slice(0, even);
      var ret = await sendCmd(CMD_ARMY_BATCH_MERGE, { armyIds: batch }, null, log);
      if (!ret || !ret.ok) {
        if (log) {
          log.warn(
            'auto-heal batch merge refused. army=%s;merged=%s;code=%s',
            src,
            done,
            ret && ret.code,
          );
        }
        return done;
      }
      var rd = retData(ret);
      if (!rd || rd.res !== 'suc') {
        if (log) {
          log.info(
            'auto-heal batch merge not landed. army=%s;sent=%s;res=%s',
            src,
            batch.length,
            rd && rd.res,
          );
        }
        return done;
      }
      var pairsSent = batch.length / 2;
      var tids = Array.isArray(rd.targetIds) ? rd.targetIds : [];
      var got = tids.length > 0 ? Math.min(pairsSent, tids.length) : pairsSent;
      for (var k = 0; k < batch.length; k++) used[prefix + batch[k]] = 1;
      done += got;
      if (done < pairs) await sleep(AUTO_HEAL_MERGE_GAP_MS, signalOfDeps(deps));
      continue;
    }
    var pair = warehousePair(pool.store, used, prefix);
    if (!pair) break;
    var wr = await sendCmd(
      CMD_ARMY_WAREHOUSE_MERGE,
      {
        buildId: String(pair.buildId),
        delId: String(pair.delId),
        targetId: String(pair.targetId),
      },
      null,
      log,
    );
    if (!wr || !wr.ok) {
      if (log) {
        log.info(
          'auto-heal warehouse merge refused. army=%s;pairs=%s;merged=%s;code=%s',
          src,
          pairs,
          done,
          wr && wr.code,
        );
      }
      return done;
    }
    var wd = retData(wr);
    if (!wd || wd.res !== 'suc') {
      if (log) {
        log.info('auto-heal warehouse merge not landed. army=%s;res=%s', src, wd && wd.res);
      }
      return done;
    }
    used[prefix + pair.delId] = 1;
    used[prefix + pair.targetId] = 1;
    done += 1;
    var wTarget = wd.targetId != null ? wd.targetId : pair.targetId;
    var wArmy = Number(wd.armyId) || 0;
    if (!(wArmy > 0)) {
      if (log) {
        log.warn(
          'auto-heal warehouse merge response missing armyId. army=%s;target=%s',
          src,
          String(wTarget),
        );
      }
      return done;
    }
    var wrote =
      army && typeof army.applyMergeUpgrade === 'function'
        ? army.applyMergeUpgrade(wTarget, wArmy)
        : false;
    if (!wrote && log) {
      log.warn(
        'auto-heal warehouse merge write-back failed. army=%s;target=%s;newArmy=%s',
        src,
        String(wTarget),
        wArmy,
      );
    }
    if (done < pairs) await sleep(AUTO_HEAL_MERGE_GAP_MS, signalOfDeps(deps));
  }
  return done;
}

/**
 * 某军种降级后合成：按权威 ArmyData 重算该军种普通可合兵规格，逐规格执行 205/218。
 * @param {number} armyType 军种 101/201/301
 * @param {{alive?:function():boolean, signalOf?:function():AbortSignal|null, log?:object}} deps
 * @returns {Promise<number>} 实际落地对数
 */
export async function runMergeForArm(armyType, deps) {
  if (
    !army ||
    typeof army.ownedIds !== 'function' ||
    typeof army.spec !== 'function' ||
    typeof army.mergePools !== 'function'
  ) {
    return 0;
  }
  var ids = selectMergeSpecIds(armyType, army.ownedIds(), function (id) {
    return army.spec(id);
  });
  if (!ids.length) return 0;
  var pools = army.mergePools(ids);
  var used = Object.create(null);
  var total = 0;
  for (var i = 0; i < ids.length; i++) {
    if (abortedOf(deps)) break;
    var src = ids[i];
    var pool = pools[src];
    if (!pool || !(pool.total >= 2)) continue;
    var pairs = Math.floor(pool.total / 2);
    var merged = await mergeSpec(src, pool, pairs, used, deps);
    total += merged;
  }
  return total;
}

/**
 * 自动治疗一拍（仅自动循环调用；战备坞按需执行不触发）。
 * 按配置军种顺序执行：闸门检查 → 244 治疗 → 等推送落地 → mode=2 时 205/218 合成。
 * @param {{cfg:object, alive?:function():boolean, signal?:function():AbortSignal|null,
 *   log?:object, onHealed?:function(total:number,down:number,restored:number):void}} opts
 * @returns {Promise<{wrote:boolean, healed:number, merged:number, rejected:boolean, aborted:boolean, blocked?:string}>}
 */
export async function stepAutoHeal(opts) {
  opts = opts || {};
  var cfg = opts.cfg || {};
  var alive =
    typeof opts.alive === 'function'
      ? opts.alive
      : function () {
          return true;
        };
  var signalOf =
    typeof opts.signal === 'function'
      ? opts.signal
      : function () {
          return null;
        };
  var log = opts.log || null;
  var onHealed = typeof opts.onHealed === 'function' ? opts.onHealed : null;
  var arms = autoHealArms(cfg);
  if (!arms.length) {
    if (runtime.phase !== 'idle' || runtime.blocked) {
      runtime.phase = 'idle';
      runtime.blocked = '';
      emitRefresh();
    }
    return { wrote: false, healed: 0, merged: 0, rejected: false, aborted: false };
  }
  if (!netApi || typeof netApi.sendGuarded !== 'function') {
    return { wrote: false, healed: 0, merged: 0, rejected: false, aborted: false };
  }
  var gate = quickGate();
  if (!gate.ok) {
    if (runtime.blocked !== gate.reason) {
      runtime.blocked = gate.reason;
      runtime.phase = 'blocked';
      if (log) log.info('auto-heal blocked. reason=%s', gate.reason || '-');
      emitRefresh();
    }
    return {
      wrote: false,
      healed: 0,
      merged: 0,
      rejected: false,
      aborted: false,
      blocked: gate.reason,
    };
  }
  if (runtime.blocked || runtime.phase === 'blocked') {
    runtime.blocked = '';
    if (runtime.phase === 'blocked') runtime.phase = 'idle';
    emitRefresh();
  }
  if (!army || typeof army.injuredByType !== 'function') {
    return { wrote: false, healed: 0, merged: 0, rejected: false, aborted: false };
  }

  var deps = { alive: alive, signalOf: signalOf, log: log };
  var wrote = false;
  var rejected = false;
  var aborted = false;
  var totalDown = 0;
  var totalRestored = 0;
  var totalHealed = 0;
  var totalMerged = 0;

  for (var i = 0; i < arms.length; i++) {
    if (!alive()) {
      aborted = true;
      break;
    }
    var arm = arms[i];
    var type = AUTO_HEAL_ARM_TYPES[arm.arm] || 0;
    if (!(type > 0)) continue;
    var before = Math.max(0, Number(army.injuredByType(type)) || 0);
    if (!(before > 0)) continue;
    var now = Date.now();
    if (healSentAt[type] && now - healSentAt[type] < AUTO_HEAL_SUPPRESS_MS) {
      if (log) log.debug('auto-heal down suppressed. type=%s;arm=%s', type, arm.arm);
      continue;
    }
    setPhase('down');
    var ret = await sendCmd(
      CMD_AUTO_DOWN_ALL_ARMY,
      { armyType: type },
      { protocol: 'sendPBV2' },
      log,
    );
    if (!alive()) {
      aborted = true;
      break;
    }
    if (!ret || !ret.ok) {
      if (log) {
        log.info(
          'auto-heal down rejected. type=%s;arm=%s;code=%s;data=%s',
          type,
          arm.arm,
          ret ? ret.code : CODE_NOT_SENT,
          rejectText(ret) || '-',
        );
      }
      rejected = true;
      continue;
    }
    healSentAt[type] = Date.now();
    wrote = true;
    var parsed = parseDownInfos(ret.data);
    totalDown += parsed.down;
    totalRestored += parsed.restored;
    totalHealed += parsed.total;
    if (parsed.total > 0 && onHealed) onHealed(parsed.total, parsed.down, parsed.restored);
    if (log) {
      log.info(
        'auto-heal down sent. type=%s;arm=%s;mode=%s;before=%s;down=%s;restored=%s;total=%s',
        type,
        arm.arm,
        arm.mode === 2 ? 'merge' : 'down',
        before,
        parsed.down,
        parsed.restored,
        parsed.total,
      );
    }
    // 等推送把伤兵离队写进本地 ArmyData（供降级后合成拿到权威实例）
    var after = before;
    var deadline = Date.now() + AUTO_HEAL_WAIT_MS;
    while (Date.now() < deadline) {
      after = Math.max(0, Number(army.injuredByType(type)) || 0);
      if (after < before) break;
      if (!alive()) {
        aborted = true;
        break;
      }
      var sig = signalOf();
      if (sig && sig.aborted) {
        aborted = true;
        break;
      }
      await sleep(AUTO_HEAL_POLL_MS, sig);
      if (!alive()) {
        aborted = true;
        break;
      }
    }
    if (log) {
      log.info(
        'auto-heal down landed. type=%s;arm=%s;before=%s;after=%s;landed=%s',
        type,
        arm.arm,
        before,
        after,
        after < before,
      );
    }
    if (aborted || !alive()) {
      aborted = true;
      break;
    }
    if (arm.mode === 2) {
      setPhase('merge');
      var merged = await runMergeForArm(type, deps);
      totalMerged += merged;
      if (log) log.info('auto-heal merge done. type=%s;arm=%s;merged=%s', type, arm.arm, merged);
    }
    if (i < arms.length - 1) {
      await sleep(AUTO_HEAL_MERGE_GAP_MS, signalOf());
      if (!alive()) {
        aborted = true;
        break;
      }
    }
  }

  if (wrote) {
    runtime.lastDown = totalDown;
    runtime.lastRestored = totalRestored;
    runtime.lastMerged = totalMerged;
    runtime.lastAt = Date.now();
  }
  runtime.phase = 'idle';
  emitRefresh();
  return {
    wrote: wrote,
    healed: totalHealed,
    merged: totalMerged,
    rejected: rejected,
    aborted: aborted,
  };
}
