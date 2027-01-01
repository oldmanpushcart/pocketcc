/* global __require */
/**
 * 印石 · 保卫能量（蓄能塔）驻守玩家列表导出 CSV（游戏页控制台只读片段，纯游戏 API，不依赖 pocketcc）
 *
 * 用法：游戏页控制台整段粘贴运行 → 自动下载 CSV。**不需要先打开保卫能量面板/驻守列表**。
 * 数据源（实录 12-30 录制 14179309129759/20261230）：
 *   2335 SERIES_FROST_ARK_TRIAL_MARCH_LIST_GET，req `{cid}`，应答 `infos[]` 一条 = 一名驻守玩家
 *     （playerInfo JSON 串含 username/level、uid、power 战力原值、serverId）；
 *   2334 SERIES_FROST_ARK_TRIAL_MARCH_DETAIL，req `{cid, uid}`（uid 字符串），应答 `armys[]`
 *     （pos/armyId/num）——出征数 = 各槽 num 求和，逐人串行补取（只读协议，约 100ms/人间隔）。
 * 游戏原生件：__require('NetMgr').NET.sendPBV2、__require('NRequestIdV2') 取协议号、
 *   __require('NumUtils').NumUtils.getLargeNumberShow 战力缩写（面板「97M」同款换算）、
 *   __require('CQ26Controller').getInstance() 取赛季 cid 与区号来源、
 *   __require('DataCenter').DATA.UserData.ServerId 取区号。
 *
 * cid 取数（2335/2334 唯一必需参数，按序回退，任一命中即用）：
 *   1 CQ26Controller.arkData.cid —— 22007 状态推送写入（源码 CQ26ArkData.updateData 逐字 `this.cid=e.cid`）；
 *   2 CQ26Controller.status.cid —— 22000 印石状态推送写入（源码 updateStatusData 逐字 `this.status=r`，构造默认 cid:0）；
 *     实录 12-30 两条推送同为 cid=3，同一赛季场次号；
 *   3 localStorage 备忘 —— 上一次成功导出落下的 cid（键 `cq26-ark-cid:<区号>`），页面刷新后仍可用；
 *   4 cid=0 —— 服务端按当前场次兜底（实录存在整场无 22007 帧、2335 仍带 cid=3 成功的先例，
 *     故 0 只作最后兜底：被拒就原样报错，绝不静默出空表）。
 * 成功导出后把本次命中的 cid 写回备忘；备忘被服务端拒（换季 cid 递进）时自动清除。
 * 口径：每玩家一行，按战力降序；列 = 日期时间(取数时刻)/分组/UID/玩家名/队列战力/出征数。
 *   只发 2335 + 逐人 2334 两类读协议，不触碰写动作。
 *   分组取自 tools/cq26/cq26-groups.devtools.js 装载的 window.CQ26_GROUPS（按玩家名精确匹配），未装载或查不到则留空。
 * 文件名：<区号>-保卫能量-<YYYYMMDD_HHMMSS>.csv
 */
(() => {
  if (typeof __require !== 'function') {
    console.error('游戏模块注册表 __require 不在场：等游戏加载完再跑');
    return;
  }

  const NET = __require('NetMgr') && __require('NetMgr').NET;
  if (!NET || typeof NET.sendPBV2 !== 'function') {
    console.error('NetMgr.NET 不可用');
    return;
  }
  const REQ = __require('NRequestIdV2').NRequestIdV2;
  const CMD_LIST = REQ.SERIES_FROST_ARK_TRIAL_MARCH_LIST_GET || 2335;
  const CMD_DETAIL = REQ.SERIES_FROST_ARK_TRIAL_MARCH_DETAIL || 2334;
  const fmtLarge = (v) => __require('NumUtils').NumUtils.getLargeNumberShow(v);

  let ctrl = null;
  try {
    const m = __require('CQ26Controller');
    const C = m && (m.CQ26Controller || m.default);
    ctrl = C && (C.getInstance ? C.getInstance() : C.Instance);
  } catch (e) {
    /* 控制器不可用时下方按「无 cid 来源」处理 */
  }

  let serverId = 0;
  try {
    const dc = __require('DataCenter');
    serverId = (dc && dc.DATA && dc.DATA.UserData && dc.DATA.UserData.ServerId) | 0;
  } catch (e) {
    /* 取不到区号时文件名落 unknown */
  }

  const LS_KEY = 'cq26-ark-cid:' + (serverId || 'unknown');
  const memoGet = () => {
    try {
      const v = Number(localStorage.getItem(LS_KEY));
      return v > 0 ? v : 0;
    } catch (e) {
      return 0;
    }
  };
  const memoSet = (v) => {
    try {
      localStorage.setItem(LS_KEY, String(v));
    } catch (e) {
      /* 备忘写不进（隐私模式/配额）不影响本次导出 */
    }
  };
  const memoDel = () => {
    try {
      localStorage.removeItem(LS_KEY);
    } catch (e) {
      /* 同上 */
    }
  };

  /** 内存里的 cid 候选：22007 → 22000（两路同为赛季场次号，实录 12-30 均 cid=3） */
  const liveCids = () => {
    const out = [];
    const ad = ctrl && ctrl.arkData;
    if (ad && Number(ad.cid) > 0) out.push({ cid: Number(ad.cid), from: 'arkData(22007)' });
    const st = ctrl && ctrl.status;
    const sc = st && Number(st.cid);
    if (sc > 0 && !out.some((c) => c.cid === sc)) out.push({ cid: sc, from: 'status(22000)' });
    return out;
  };

  /** 发一条只读 PBV2，回 Promise<应答 data>；被拒/解析失败 reject */
  const ask = (cmd, body) =>
    new Promise((resolve, reject) => {
      NET.sendPBV2(cmd, body, null, (t) => {
        const ack = t && t.pbAckV2;
        const header = (ack && ack.header) || {};
        if (!ack || header.s !== 0) {
          reject(new Error(cmd + ' 被拒 s=' + header.s + ' reason=' + header.d));
          return;
        }
        let data = ack.data;
        if (typeof data === 'string') {
          try {
            data = JSON.parse(data);
          } catch (e) {
            data = null;
          }
        }
        if (!data) reject(new Error(cmd + ' 应答不可解析'));
        else resolve(data);
      });
    });

  /** Int64 三形态（number/string/{_low,_high}）→ 十进制字符串 */
  const i64 = (v) => {
    if (v == null) return '';
    if (typeof v === 'number' || typeof v === 'string') return String(v);
    return String((BigInt(v._high) << 32n) | (BigInt(v._low) & 0xffffffffn));
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** cid 候选队列：内存两路 → 备忘 → 0 兜底 */
  const candidates = () => {
    const list = liveCids();
    const memo = memoGet();
    if (memo > 0 && !list.some((c) => c.cid === memo))
      list.push({ cid: memo, from: 'localStorage 备忘' });
    list.push({ cid: 0, from: 'cid=0 服务端兜底' });
    return list;
  };

  const download = (rows, cid, from) => {
    const pad = (x) => String(x).padStart(2, '0');
    const d = new Date();
    const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    const fileStamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

    const GROUPS = window.CQ26_GROUPS || {};
    rows.sort((a, b) => b.power - a.power);
    const table = rows.map((r) => [
      dateStr,
      GROUPS[r.name] ?? '',
      r.uid,
      r.name,
      fmtLarge(r.power),
      r.troops,
    ]);

    const esc = (x) => {
      const s = String(x);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const header = ['日期时间', '分组', 'UID', '玩家名', '队列战力', '出征数'];
    const csv = '\uFEFF' + [header, ...table].map((r) => r.map(esc).join(',')).join('\r\n');

    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${serverId || 'unknown'}-保卫能量-${fileStamp}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    const hit = table.filter((r) => r[1] !== '').length;
    console.log(
      `已下载 ${a.download}：驻守玩家 ${rows.length} 人 / 命中分组 ${hit} 人 / cid=${cid}（${from}）${Object.keys(GROUPS).length ? '' : '（分组字典未装载，先跑 cq26-groups.devtools.js）'}`,
    );
  };

  (async () => {
    const cands = candidates();
    let rows = null;
    let used = null;
    for (const c of cands) {
      try {
        const data = await ask(CMD_LIST, { cid: c.cid });
        rows = data.infos || [];
        used = c;
        break;
      } catch (err) {
        if (c.from === 'localStorage 备忘') memoDel();
        console.warn('cid=%d（%s）取驻守列表失败：%s', c.cid, c.from, err.message);
      }
    }
    if (!used) {
      console.error(
        '导出失败：所有 cid 来源都取不到驻守列表。等下一次印石轮次/阶段切换（22007/22000 推送会自动到）再跑一次即可。',
      );
      return;
    }
    if (used.cid > 0) memoSet(used.cid);

    if (!rows.length) {
      console.error(
        '导出失败：cid=%d（%s）应答无 infos（当前无驻守或不在场次期）',
        used.cid,
        used.from,
      );
      return;
    }
    console.log(
      '驻守列表 %d 人（cid=%d / %s），逐人取 2334 出征数…',
      rows.length,
      used.cid,
      used.from,
    );

    const players = rows.map((e) => {
      let info = {};
      try {
        info = typeof e.playerInfo === 'string' ? JSON.parse(e.playerInfo) : e.playerInfo || {};
      } catch (err) {
        /* 保留空 info */
      }
      return {
        uid: i64(e.uid),
        name: info.username || '玩家' + i64(e.uid),
        power: Number(e.power) || 0,
        troops: 0,
      };
    });

    // 逐人串行补出征数，单人失败只记 0 不中断
    await players.reduce(
      (chain, row) =>
        chain
          .then(() => ask(CMD_DETAIL, { cid: used.cid, uid: row.uid }))
          .then((d) => {
            for (const a of d.armys || []) row.troops += Number(a.num) || 0;
          })
          .catch(() => {})
          .then(() => sleep(100)),
      Promise.resolve(),
    );

    download(players, used.cid, used.from);
  })();
})();
