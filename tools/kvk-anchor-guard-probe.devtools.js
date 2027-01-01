/**
 * KVK 锚点「判据闸」只读探针（控制台整段粘贴）。
 *
 * 用途：机械田在 KVK 图每 30s 打一条 `kvk anchors unusable (1453 not landed / no alliance)`，
 *   说明 refreshAnchors 在**发包前**就返回 false。该 false 有四个来源，日志分不清，本探针把四个都摆出来：
 *     ① `!net`（宿主没给 net） ② `!myAid`（读不到联盟 Aid） ③ `!(k>0)`（selfServerId 为 0）
 *     ④ fetchAnchors 返回 ok:false（1453 发送被拒 / 被在途闸挡住 / 应答非 0）
 *   同时用 myAid 跑一遍 parseAnchors 同口径过滤，看「即使拉到列表会不会全被 otherAid 剔掉」。
 *
 * 用法：游戏页 DevTools Console（top 上下文，dev 构建，已登录且人在 KVK 图）→ 整段粘贴。
 *   输出挂 window.__kvkAnchorGuard，并自动 copy 进剪贴板；把 JSON 整份回贴即可。
 *
 * 只读边界：只发一次 1453（GET 类，与 feat 自己同号），不碰 1033/1032/902 等写号；不改插件状态。
 */
(async () => {
  const P = window.pocketcc;
  const out = { at: new Date().toISOString(), errors: [] };
  window.__kvkAnchorGuard = out;
  if (!P || !P.net || !P.gameApi) {
    console.log('[anchor-guard] window.pocketcc 未就绪：dev 构建 + top 上下文 + 已登录');
    return;
  }
  const GD = P.gameApi.gameData;
  const WM = P.gameApi.worldMap;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const safe = (fn, label) => {
    try {
      return fn();
    } catch (e) {
      out.errors.push(label + ': ' + String((e && e.message) || e));
      return null;
    }
  };

  // ① 宿主 net / ② 联盟 Aid / ③ 本图服号（连读两次，看是不是瞬时 0）
  out.netPresent = !!(P.net && typeof P.net.sendGuarded === 'function');
  out.myAid = safe(() => GD.myAid() | 0, 'myAid');
  out.isSending1453 = safe(() => !!P.net.isSending(1453), 'isSending1453');
  out.isSending1083 = safe(() => !!P.net.isSending(1083), 'isSending1083');
  out.pos = safe(() => GD.myWorldPos(), 'myWorldPos');
  out.k = { first: safe(() => WM.selfServerId() | 0, 'selfServerId1') };
  await sleep(400);
  out.k.second = safe(() => WM.selfServerId() | 0, 'selfServerId2');
  out.viewK = safe(() => (WM.viewServerId ? WM.viewServerId() | 0 : null), 'viewServerId');
  out.userServerId = safe(() => WM.serverId() | 0, 'serverId');
  out.gameBounds = safe(() => WM.gameBounds(), 'gameBounds');

  out.guard = {
    myAidOk: out.myAid > 0,
    kOk: out.k.second > 0,
    netOk: out.netPresent,
    pass: out.netPresent && out.myAid > 0 && out.k.second > 0,
  };

  // ④ 真发一次 1453，走与 feat 相同的通道（send，无 gate）
  const ret = await safe(
    () => P.net.sendGuarded(1453, {}, { protocol: 'send', gate: false }),
    'send1453',
  );
  const pick = (v) => (v && typeof v === 'object' ? v : null);
  const parseMaybe = (d) => {
    if (d == null) return null;
    if (typeof d === 'object') return d;
    try {
      return JSON.parse(d);
    } catch (e) {
      return null;
    }
  };
  const d = parseMaybe(ret && ret.data);
  const list = d && Array.isArray(d.list) ? d.list : [];
  out.send1453 = {
    ok: !!(ret && ret.ok),
    code: (ret && ret.code) || null,
    rawDataType: ret && typeof ret.data,
    listLen: list.length,
  };

  // parseAnchors 同口径（只收 6001901/6001902，只剔 st2=3，按 myAid 归属过滤）
  const st = {
    bid: {},
    aid: {},
    st2: {},
    kept: 0,
    dropped: { otherAid: 0, otherBid: 0, inactive: 0, badCoord: 0 },
  };
  for (const e of list) {
    if (!e) {
      st.dropped.badCoord++;
      continue;
    }
    st.bid[e.bid] = (st.bid[e.bid] || 0) + 1;
    st.aid[e.aid] = (st.aid[e.aid] || 0) + 1;
    st.st2[e.st2] = (st.st2[e.st2] || 0) + 1;
    if (out.myAid > 0 && e.aid != null && Number(e.aid) !== out.myAid) {
      st.dropped.otherAid++;
      continue;
    }
    const bid = Number(e.bid) | 0;
    if (bid !== 6001901 && bid !== 6001902) {
      st.dropped.otherBid++;
      continue;
    }
    if ((Number(e.st2) | 0) === 3) {
      st.dropped.inactive++;
      continue;
    }
    const pt =
      e.pt && e.pt.x != null && e.pt.y != null ? e.pt : e.x != null && e.y != null ? e : null;
    if (!pt) {
      st.dropped.badCoord++;
      continue;
    }
    st.kept++;
  }
  out.anchorsDryRun = st;
  out.sample = list.slice(0, 2).map((e) => pick(e));

  // 45 度方位：四类根因各给一句人话
  out.verdict = !out.netPresent
    ? '① 宿主 net 缺失'
    : !(out.myAid > 0)
      ? '② myAid=0：读不到 UserData.Alliance.Aid'
      : !(out.k.second > 0)
        ? '③ selfServerId=0：NWorldMapData.serverData.selfServerId 未就绪'
        : !out.send1453.ok
          ? '④ 1453 发送失败 code=' + out.send1453.code
          : st.kept === 0
            ? '⑤ 1453 通了但过滤后 0 锚点：看 anchorsDryRun.dropped 哪一项在涨'
            : '判据全过（kept=' + st.kept + '）：此刻应能扫窗，问题在别处';

  const json = JSON.stringify(out, null, 2);
  console.log('[anchor-guard]', out.verdict);
  console.log(json);
  try {
    await navigator.clipboard.writeText(json);
    console.log('[anchor-guard] 已复制到剪贴板');
  } catch (e) {
    console.log('[anchor-guard] 剪贴板不可用，请手动复制上面的 JSON');
  }
})();
