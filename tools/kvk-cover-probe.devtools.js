/**
 * KVK 覆盖范围 / 电站配对 只读探针 v1（控制台整段粘贴；只读：只发 1453 / 1083 / 901，绝不写游戏数据）。
 *
 * 用途（为「机械田选地换成 电站/堡垒坐标 当锚点」这个改动取证）：
 *   A. 1453 联盟建筑列表实机形状——有没有 pt{x,y}、st/st2 取值、能否区分 电力站/联盟堡垒/方舟；
 *   B. 1083 全量领地多边形——本盟有几个环、顶点数、bbox 尺寸、灰边数（覆盖范围是不是常数？）；
 *   C. 站坐标 → 环 的包含判定——命中率、是否有站落在环外、是否有一环多站（覆盖块合并）；
 *   D. 主城坐标 → 环 的包含判定——验证「不含任何站的环保留」这条规则是否能认出基地块；
 *   E. 每个环的「所属站 st2」× 「灰边占比」交叉表——决定灰边那套几何推断能否整段删掉；
 *   F. 901 v1 覆盖率——以站心开 110×70 窗，田点是否覆盖整环；v2(240×160) 是否真的 0 田点。
 *
 * 用法：游戏页 DevTools Console（上下文 top，dev 构建，已登录且人在 KVK 图）→ 整段粘贴 → 等 10 秒左右。
 *   输出挂到 window.__kvkCoverProbe，并自动 copy 进剪贴板；把 JSON 整份回贴。
 *
 * ⚠ 跑之前先把插件里的「机械田自动建造」停掉：本探针会主动发一次 1083 time=1 全量，
 *   两路请求同时跑容易把 feat 自己的增量游标链搅乱（不影响服务器数据，只影响它本地判断）。
 *
 * 只读边界：仅 net.sendGuarded 的查询号（1453/1083/901，均为 GET 类只读），不涉 1033/1032/902 等写号，
 *   不写 UserData、不写配置表、不设定时器、不改插件状态。输出一次即止，无后续发包。
 *
 * 判读口径见 docs 里对应结论；本脚本只负责把原始事实摆出来，不做任何结论性判断。
 */
(async () => {
  const P = window.pocketcc;
  if (!P || !P.net || !P.gameApi) {
    console.log(
      '[kvk-cover-probe] window.pocketcc 未就绪：需要 dev 构建 + 游戏页 top 上下文 + 已登录',
    );
    return;
  }
  const GD = P.gameApi.gameData;
  const WM = P.gameApi.worldMap;
  const SEND_GAP_MS = 800; // 发包间隔：901 连着打容易触发服务端频控，探针没必要抢
  const V1_W = 110,
    V1_H = 70; // 机械田 KVK 选地窗（比 901 实际覆盖 120×80 各留 5 格边）
  const V2_W = 240,
    V2_H = 160;

  const out = {
    at: new Date().toISOString(),
    errors: [],
  };
  window.__kvkCoverProbe = out;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const safe = (fn, label) => {
    try {
      return { ok: true, v: fn() };
    } catch (e) {
      out.errors.push(label + ': ' + String((e && e.message) || e));
      return { ok: false, v: null };
    }
  };
  const parseData = (d) => {
    if (d == null) return null;
    if (typeof d === 'object') return d;
    try {
      return JSON.parse(d);
    } catch (e) {
      return null;
    }
  };
  const send = async (cmd, body, tag) => {
    if (P.net.isSending && P.net.isSending(cmd)) {
      await sleep(300);
      if (P.net.isSending(cmd)) {
        out.errors.push(tag + ': cmd ' + cmd + ' already in flight, skipped');
        return null;
      }
    }
    const ret = await P.net.sendGuarded(cmd, body, { protocol: 'send', gate: false });
    const d = parseData(ret && ret.data);
    if (!ret || !ret.ok) {
      out.errors.push(
        tag + ': code=' + (ret ? ret.code : '?') + ' data=' + String(ret && ret.data).slice(0, 200),
      );
      return null;
    }
    if (!d) {
      out.errors.push(tag + ': ok but data unparsable');
      return null;
    }
    return d;
  };
  /** 只留前若干字段做样本，看清楚线上真实字段名（别按静态源码猜） */
  const sample = (obj, n) => {
    if (!obj || typeof obj !== 'object') return obj;
    const o = {};
    Object.keys(obj)
      .slice(0, n || 40)
      .forEach((k) => {
        const v = obj[k];
        if (v && typeof v === 'object')
          o[k] = Array.isArray(v)
            ? '[' + v.length + ' items]'
            : '{' + Object.keys(v).slice(0, 12).join(',') + '}';
        else o[k] = v;
      });
    return o;
  };

  // ── 0) 场景上下文 ────────────────────────────────────────────────────────
  const aid = safe(() => GD.myAid() | 0, 'myAid').v | 0;
  const city = safe(() => GD.myWorldPos(), 'myWorldPos').v;
  const k = safe(() => WM.selfServerId() | 0, 'selfServerId').v | 0;
  out.ctx = { aid, city, k };
  if (!aid || !(k > 0)) {
    out.errors.push('ctx: aid/k 不可用（未入盟 / 世界数据未就绪 / 不在 KVK 图？），后续大概率全空');
    console.log('[kvk-cover-probe] 上下文缺 aid 或服号，先确认在 KVK 图且已入盟。', out.ctx);
    return;
  }

  // ── 1) 1083 全量领地多边形 ───────────────────────────────────────────────
  //   顶点串 l：game x = floor((l%1e6)/100) - 100，game y = floor(l/1e6) - 100，
  //   灰边标记 = floor((l%100)/10) !== 0（非 0 即这条边渲染成灰 = 电站失效）。
  //   与 extension/src/core/map.js decodeTerritoryPolys 同源，此处内联以免依赖未导出的 core 模块。
  const decodePoly = (ringArr) => {
    if (!Array.isArray(ringArr) || ringArr.length < 3) return null;
    const pts = [];
    const grey = [];
    for (let i = 0; i < ringArr.length; i++) {
      const l = Number(ringArr[i]);
      if (!Number.isFinite(l) || l <= 0) continue;
      pts.push({ x: Math.floor((l % 1e6) / 100) - 100, y: Math.floor(l / 1e6) - 100 });
      grey.push(Math.floor((l % 100) / 10) ? 1 : 0);
    }
    if (pts.length < 3) return null;
    return { pts, grey };
  };
  const bboxOf = (pts) => {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const p of pts) {
      if (p.x < x0) x0 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.x > x1) x1 = p.x;
      if (p.y > y1) y1 = p.y;
    }
    return { x0, y0, x1, y1 };
  };
  const inPoly = (x, y, pts) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x,
        yi = pts[i].y,
        xj = pts[j].x,
        yj = pts[j].y;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  /** 点到环的最近边距离（判「站坐标压在菱形边上」这种边界情形） */
  const distToRing = (x, y, pts) => {
    let best = Infinity;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const ax = pts[j].x,
        ay = pts[j].y,
        bx = pts[i].x,
        by = pts[i].y;
      const dx = bx - ax,
        dy = by - ay;
      const len2 = dx * dx + dy * dy;
      let t = len2 ? ((x - ax) * dx + (y - ay) * dy) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = ax + t * dx,
        py = ay + t * dy;
      const d = Math.hypot(x - px, y - py);
      if (d < best) best = d;
    }
    return best;
  };

  await sleep(SEND_GAP_MS);
  const t1083 = await send(1083, { time: 1, k }, '1083');
  const rings = [];
  out.territory = { ok: !!t1083, topKeys: t1083 ? Object.keys(t1083) : [], rawSample: null };
  if (t1083) {
    const list = Array.isArray(t1083.territory) ? t1083.territory : [];
    out.territory.total = list.length;
    out.territory.sample = list.length ? sample(list[0], 12) : null;
    for (const e of list) {
      if (!e || Number(e.aid) !== aid) continue;
      const polys = Array.isArray(e.points) ? e.points : [];
      for (let pi = 0; pi < polys.length; pi++) {
        const dec = decodePoly(polys[pi]);
        if (!dec) continue;
        const bb = bboxOf(dec.pts);
        rings.push({
          sid: String(Number(e.sid) | 0),
          polyIdx: pi,
          n: dec.pts.length,
          pts: dec.pts,
          grey: dec.grey.reduce((a, b) => a + b, 0),
          bbox: bb,
          w: bb.x1 - bb.x0,
          h: bb.y1 - bb.y0,
        });
      }
    }
    out.territory.mine = rings.length;
    out.territory.rings = rings.map((r) => ({
      sid: r.sid,
      polyIdx: r.polyIdx,
      n: r.n,
      w: r.w,
      h: r.h,
      grey: r.grey,
      bbox: [r.bbox.x0, r.bbox.y0, r.bbox.x1, r.bbox.y1],
    }));
    // 尺寸直方图：电站 / 堡垒 / 基地 各是什么尺寸，一眼看出来是不是常数
    const hist = {};
    for (const r of rings) {
      const key = r.w + 'x' + r.h;
      hist[key] = (hist[key] || 0) + 1;
    }
    out.territory.sizeHistogram = hist;
  }

  // ── 2) 1453 联盟建筑列表（电站 / 堡垒 / 方舟）────────────────────────────
  await sleep(SEND_GAP_MS);
  const t1453 = await send(1453, {}, '1453');
  const stations = [];
  out.kvkAllianceBuilding = {
    ok: !!t1453,
    topKeys: t1453 ? Object.keys(t1453) : [],
    rawSample: null,
    coordSource: null,
  };
  if (t1453) {
    const list = Array.isArray(t1453.list)
      ? t1453.list
      : Array.isArray(t1453.infos)
        ? t1453.infos
        : Array.isArray(t1453.buildings)
          ? t1453.buildings
          : [];
    out.kvkAllianceBuilding.count = list.length;
    out.kvkAllianceBuilding.sample = list.length ? sample(list[0], 40) : null;
    // 坐标来源逐项探测：pt{x,y} 优先，其次顶层 x/y，再次 pos
    const coordOf = (it) => {
      if (!it) return null;
      if (it.pt && it.pt.x != null && it.pt.y != null)
        return { x: it.pt.x | 0, y: it.pt.y | 0, src: 'pt' };
      if (it.x != null && it.y != null) return { x: it.x | 0, y: it.y | 0, src: 'xy' };
      if (it.pos && it.pos.x != null) return { x: it.pos.x | 0, y: it.pos.y | 0, src: 'pos' };
      return null;
    };
    const srcSet = {};
    for (const it of list) {
      const c = coordOf(it);
      if (!c) continue;
      srcSet[c.src] = 1;
      stations.push({
        id: it.id,
        bid: it.bid,
        st: it.st,
        st2: it.st2,
        x: c.x,
        y: c.y,
      });
    }
    out.kvkAllianceBuilding.coordSource = Object.keys(srcSet).join(',') || 'NONE';
    out.kvkAllianceBuilding.items = stations;
    // st / st2 取值分布：先看枚举实际落在哪些值上
    const dist = (key) => {
      const m = {};
      for (const s of stations) {
        const kk = String(s[key]);
        m[kk] = (m[kk] || 0) + 1;
      }
      return m;
    };
    out.kvkAllianceBuilding.stDist = dist('st');
    out.kvkAllianceBuilding.st2Dist = dist('st2');
    const bids = {};
    for (const s of stations) bids[String(s.bid)] = (bids[String(s.bid)] || 0) + 1;
    out.kvkAllianceBuilding.bidDist = bids;
  }

  // ── 3) C/D：站坐标 & 主城坐标 → 环 的包含判定 ────────────────────────────
  const hitRings = (x, y) => {
    const hit = [];
    for (const r of rings) {
      if (x < r.bbox.x0 - 2 || x > r.bbox.x1 + 2 || y < r.bbox.y0 - 2 || y > r.bbox.y1 + 2)
        continue;
      if (inPoly(x, y, r.pts)) hit.push(r.sid + '#' + r.polyIdx);
    }
    return hit;
  };
  const nearestRing = (x, y) => {
    let best = null;
    for (const r of rings) {
      const d = distToRing(x, y, r.pts);
      if (!best || d < best.d)
        best = { sid: r.sid, polyIdx: r.polyIdx, d: Math.round(d * 100) / 100 };
    }
    return best;
  };

  out.joinStations = stations.map((s) => {
    const hits = hitRings(s.x, s.y);
    return {
      x: s.x,
      y: s.y,
      bid: s.bid,
      st2: s.st2,
      hits,
      missDist: hits.length ? 0 : (nearestRing(s.x, s.y) || {}).d,
      nearest: hits.length ? null : nearestRing(s.x, s.y),
    };
  });
  out.joinSummary = {
    stationCount: stations.length,
    ringCount: rings.length,
    stationsHit: out.joinStations.filter((j) => j.hits.length).length,
    stationsMiss: out.joinStations.filter((j) => !j.hits.length).length,
    // 落在环外但距离很近（<3 格）的，属于「压在边上」边界情形，不算真 miss
    stationsMissNear: out.joinStations.filter(
      (j) => !j.hits.length && j.missDist != null && j.missDist < 3,
    ).length,
    multiHitStations: out.joinStations.filter((j) => j.hits.length > 1).length,
  };
  // 一环多站 → 相邻菱形合并成一整块，此时「一站一剔除」不成立
  const byRing = {};
  for (const j of out.joinStations)
    for (const h of j.hits) (byRing[h] = byRing[h] || []).push([j.x, j.y]);
  out.ringsWithStations = Object.keys(byRing).map((h) => ({ ring: h, stations: byRing[h] }));
  const ringKeyWithStation = {};
  for (const h of Object.keys(byRing)) ringKeyWithStation[h] = 1;
  out.ringsWithoutStation = rings
    .map((r) => r.sid + '#' + r.polyIdx)
    .filter((h) => !ringKeyWithStation[h]);

  out.joinCity = city
    ? { city, hits: hitRings(city.x, city.y), nearest: nearestRing(city.x, city.y) }
    : { city: null, hits: [], nearest: null };
  out.joinCity.cityRingIsStationless = !!(
    out.joinCity.hits.length && out.joinCity.hits.every((h) => !ringKeyWithStation[h])
  );

  // ── 4) E：环的 st2 × 灰边占比 交叉表 ─────────────────────────────────────
  const st2ByRing = {};
  for (const j of out.joinStations)
    for (const h of j.hits) (st2ByRing[h] = st2ByRing[h] || []).push(j.st2);
  out.st2VsGrey = rings.map((r) => {
    const h = r.sid + '#' + r.polyIdx;
    return {
      ring: h,
      n: r.n,
      grey: r.grey,
      greyRatio: Math.round((r.grey / r.n) * 100) / 100,
      st2: st2ByRing[h] || null,
      hasStation: !!st2ByRing[h],
    };
  });

  // ── 5) F：901 覆盖率验证 ─────────────────────────────────────────────────
  //   选窗对象：按到主城距离升序取「不同环」的前 3 个有站环（同一环只取一次，避免浪费）。
  //   每个窗统计：总点数 / 田点数 / 本盟田点数 / 其中落在该环内的数 / 应答点 bbox（复核 120×80）。
  out.coverage = [];
  const pick = [];
  if (city) {
    const withStation = rings.filter((r) => st2ByRing[r.sid + '#' + r.polyIdx]);
    withStation.sort((a, b) => {
      const da = Math.hypot(
        (a.bbox.x0 + a.bbox.x1) / 2 - city.x,
        (a.bbox.y0 + a.bbox.y1) / 2 - city.y,
      );
      const db = Math.hypot(
        (b.bbox.x0 + b.bbox.x1) / 2 - city.x,
        (b.bbox.y0 + b.bbox.y1) / 2 - city.y,
      );
      return da - db;
    });
    for (const r of withStation) {
      if (pick.length >= 3) break;
      pick.push(r);
    }
  }
  const analyze = (d, ring, v) => {
    const plist = Array.isArray(d.pointList) ? d.pointList : [];
    let field = 0,
      ownedField = 0,
      inside = 0,
      outside = 0,
      mineTowers = 0;
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    const outsideSample = [];
    for (const p of plist) {
      const x = p.x | 0,
        y = p.y | 0;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
      const r = p.r || {};
      if ((p.pointType | 0) === 24) mineTowers++;
      if ((p.pointType | 0) !== 4) continue;
      field++;
      if ((Number(r.allianceAreaOwner) | 0) !== aid) continue;
      ownedField++;
      if (ring && inPoly(x, y, ring.pts)) inside++;
      else {
        outside++;
        if (outsideSample.length < 8) outsideSample.push([x, y, Number(r.itemId) | 0]);
      }
    }
    return {
      v,
      req: { w: v === 1 ? V1_W : V2_W, h: v === 1 ? V1_H : V2_H },
      total: plist.length,
      field,
      ownedField,
      insideRing: inside,
      outsideRing: outside,
      mineTowers,
      respBbox: plist.length ? [x0, y0, x1, y1, x1 - x0, y1 - y0] : null,
      outsideSample,
    };
  };
  for (const r of pick) {
    const cx = Math.round((r.bbox.x0 + r.bbox.x1) / 2);
    const cy = Math.round((r.bbox.y0 + r.bbox.y1) / 2);
    await sleep(SEND_GAP_MS);
    const d1 = await send(
      901,
      { x: cx, y: cy, k, rid: 0, width: V1_W, height: V1_H, marchInfo: false, viewLevel: 1 },
      '901@v1:' + r.sid,
    );
    out.coverage.push({
      ring: r.sid + '#' + r.polyIdx,
      ringSize: { w: r.w, h: r.h },
      center: [cx, cy],
      v1: d1 ? analyze(d1, r, 1) : { error: 'no resp' },
    });
  }
  // v2 复核：只用第一个环
  if (pick.length) {
    const r = pick[0];
    const cx = Math.round((r.bbox.x0 + r.bbox.x1) / 2);
    const cy = Math.round((r.bbox.y0 + r.bbox.y1) / 2);
    await sleep(SEND_GAP_MS);
    const d2 = await send(
      901,
      { x: cx, y: cy, k, rid: 0, width: V2_W, height: V2_H, marchInfo: false, viewLevel: 2 },
      '901@v2:' + r.sid,
    );
    out.coverageV2 = {
      ring: r.sid + '#' + r.polyIdx,
      center: [cx, cy],
      v2: d2 ? analyze(d2, r, 2) : { error: 'no resp' },
    };
  }

  // ── 6) 收尾：挂 window + 剪贴板 + 控制台速览 ─────────────────────────────
  const brief = {
    aid,
    city,
    k,
    ringCount: out.territory.ringCount || out.territory.mine,
    sizeHistogram: out.territory.sizeHistogram,
    stations: out.joinSummary,
    cityRingStationless: out.joinCity.cityRingIsStationless,
    ringsWithoutStation: out.ringsWithoutStation.length,
  };
  console.log('[kvk-cover-probe] 速览（详情见 window.__kvkCoverProbe）：');
  console.table(
    rings.map((r, i) => ({
      ring: r.sid + '#' + r.polyIdx,
      w: r.w,
      h: r.h,
      verts: r.n,
      grey: r.grey,
    })),
  );
  console.table(
    out.joinStations.map((j) => ({
      x: j.x,
      y: j.y,
      bid: j.bid,
      st2: j.st2,
      hits: j.hits.join('|'),
      missDist: j.missDist,
    })),
  );
  console.table(
    out.coverage.map((c) => ({
      ring: c.ring,
      size: c.ringSize.w + 'x' + c.ringSize.h,
      total: c.v1.total,
      field: c.v1.field,
      owned: c.v1.ownedField,
      inside: c.v1.insideRing,
      outside: c.v1.outsideRing,
      bbox: (c.v1.respBbox || []).join(','),
    })),
  );
  console.log(brief);
  if (!out.errors.length) delete out.errors;
  try {
    await navigator.clipboard.writeText(JSON.stringify(out, null, 2));
    console.log('[kvk-cover-probe] 已复制到剪贴板，直接 Ctrl+V 贴回。');
  } catch (e) {
    console.log(
      '[kvk-cover-probe] 剪贴板写入失败，手动执行：copy(JSON.stringify(__kvkCoverProbe, null, 2))',
    );
  }
})();
