// autoFarm KVK 扩展单测：kinds、地图级只灰遗迹（机械/悬赏/时段不按图收窄，20261230 更正）、rules 字段 dynlist 两行式、1463/1029/共享在途静态闸。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

globalThis.window = globalThis.window || {
  addEventListener() {},
  removeEventListener() {},
  location: { href: '' },
  document: {},
};
globalThis.document = globalThis.document || {
  createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
  head: { appendChild() {} },
  body: { appendChild() {} },
  addEventListener() {},
  querySelector: () => null,
};
globalThis.chrome = globalThis.chrome || {
  runtime: { id: 'test', sendMessage() {}, getURL: (s) => s, onMessage: { addListener() {} } },
};

const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (fn, ms, ...rest) => {
  const h = realSetInterval(fn, ms, ...rest);
  if (h && typeof h.unref === 'function') h.unref();
  return h;
};

const { MENU } = await import('../../extension/src/core/menu.js');
const { reactor } = await import('../../extension/src/core/reactor.js');
const { kvk } = await import('../../extension/src/core/game-api.js');
const { neutralClaims } = await import('../../extension/src/core/neutral-claims.js');
const { districtPoly, distToPoly } = await import('../../extension/src/core/kvk-area-select.js');
const { validLettersFor, areaPoints } = await import('../../extension/src/core/kvk-gather-meta.js');
const { farmrulesType } = await import('../../extension/src/core/ui/field-types/farmrules.js');
const { worldState } = await import('../../extension/src/core/world/state.js');
await import('../../extension/src/feats/player/auto-farm/index.js');

function getSpec() {
  return reactor.list().find((s) => s.id === 'autoFarm');
}

/**
 * 地图口径桩：'kvk_c8' = 站在 KVK 图上，'homeland' = 站在本服图上（恒八国整季可来回切，两者与赛季位无关）。
 * @param {string} kind worldState.KIND 档名
 * @param {function():any} fn 被测回调
 * @returns {any}
 */
function withMap(kind, fn) {
  const saved = worldState.mapKind;
  worldState.mapKind = () => kind;
  try {
    return fn();
  } finally {
    worldState.mapKind = saved;
  }
}

/** 赛季位桩（eightServerType）：1029 与 RESOURCE 可见口径走这条轴，不是地图门 */
function withKvkSeason(on, fn) {
  const saved = kvk.isKVK;
  kvk.isKVK = () => on;
  try {
    return fn();
  } finally {
    kvk.isKVK = saved;
  }
}

function fieldByKey(spec, key) {
  return spec.fields.find((f) => f.key === key);
}

/**
 * feat spec rules 字段（dynlist 复杂档）kind 候选里遗迹的置灰位：
 * KVK 图恒灰；本服图仅草稿只剩雷神时灰（口径同 normalizeRules）。
 * @param {object} draft 弹层草稿
 * @returns {boolean}
 */
function relicDis(draft) {
  const fd = fieldByKey(getSpec(), 'rules');
  const f2 = fd.form.find((x) => x.key === 'kinds');
  const opts = f2.options({}, { arr: [], idx: -1, draft: draft || {} });
  return !!opts.find((o) => o.value === 'relic').dis;
}

test('autoFarm 的 KVK 闸按地图口径：KVK 图只灰遗迹，机械/悬赏/时段字段照常可见', () => {
  const spec = getSpec();
  assert.ok(spec);
  assert.deepEqual(spec.kinds, ['homeland', 'kvk']);
  const menu = MENU.find((n) => n.id === 'player');
  assert.ok(menu);
  assert.ok(menu.children.some((c) => c.id === 'autoFarm'));

  withMap('kvk_c8', () => {
    assert.equal(fieldByKey(spec, 'rules').type, 'dynlist');
    assert.equal(relicDis({}), true);
    assert.equal(relicDis({ families: [7] }), true);
    // 机械建塔/悬赏/时段在 KVK 图同样有玩法（用户 20261230 更正，实证 C8 实录 pt=24 瓦片 + 1031 分服受理）：
    // 六字段不再按图收窄，只剩「勾选联动」这一层显隐。
    for (const k of ['mechBuildEnabled', 'bountyFarmEnabled', 'timeWindowEnabled']) {
      assert.equal(fieldByKey(spec, k).showIf, undefined, k + ' 不再被 KVK 图隐藏');
    }
    for (const k of ['mechBuildFamilies', '_bountyFarmInfo', 'timeRanges']) {
      assert.equal(
        fieldByKey(spec, k).showIf({
          mechBuildEnabled: true,
          bountyFarmEnabled: true,
          timeWindowEnabled: true,
        }),
        true,
      );
    }
    assert.equal(fieldByKey(spec, '_skillInfo').showIf, undefined);
  });

  // 赛季开着但人回了本服图：本服玩法（遗迹扫图/机械建造/悬赏/时段）照常可用
  withKvkSeason(true, () => {
    withMap('homeland', () => {
      assert.equal(relicDis({}), false);
      assert.equal(relicDis({ families: [16] }), true); // 本服图只剩雷神：6 级田开不出，遗迹照旧置灰
      assert.equal(fieldByKey(spec, 'mechBuildEnabled').showIf, undefined);
      assert.equal(fieldByKey(spec, 'mechBuildFamilies').showIf({ mechBuildEnabled: true }), true);
      assert.equal(fieldByKey(spec, 'bountyFarmEnabled').showIf, undefined);
      assert.equal(fieldByKey(spec, 'timeWindowEnabled').showIf, undefined);
      assert.equal(fieldByKey(spec, 'timeRanges').showIf({ timeWindowEnabled: true }), true);
    });
  });

  // 地图读不出来（mapType 表外/未就绪）：按本服处理，派前 901 复验兜底
  withMap('', () => {
    assert.equal(relicDis({}), false);
    assert.equal(fieldByKey(spec, 'mechBuildEnabled').showIf, undefined);
  });
});

test('farmrules KVK 图：只灰遗迹，机械/普通可选 + 说明', () => {
  const fd = {
    key: 'rules',
    label: '下田规则',
    kvkMap: true,
    familyOptions: [{ value: 7, label: '金矿', short: '金' }],
    presetOptions: [{ value: 1, label: '战斗1' }],
  };
  const html = farmrulesType.render([{ preset: 1, families: [7], kinds: [] }], fd);
  assert.ok(html.includes('KVK 图无遗迹田，遗迹不可选'));
  assert.match(html, /value="relic" disabled/);
  assert.ok(!/value="tower" disabled/.test(html));
  assert.ok(!/value="normal" disabled/.test(html));
  // 已勾的遗迹仍可取消（置灰不得锁死取消路径）
  const keepChecked = farmrulesType.render([{ preset: 1, families: [7], kinds: ['relic'] }], fd);
  assert.ok(!/value="relic" checked disabled/.test(keepChecked));
  // 本服图：三个种类都可用（只剩雷神时遗迹照旧置灰）
  const home = farmrulesType.render([{ preset: 1, families: [7], kinds: [] }], {
    ...fd,
    kvkMap: false,
  });
  assert.ok(!/value="relic" disabled/.test(home));
  assert.ok(!home.includes('KVK 图无遗迹田'));
});

test('neutralClaims：ownerOfPoint / releaseOwned 按 owner 安全释放', () => {
  neutralClaims.clear();
  neutralClaims.claim({ x: 10, y: 20, owner: 'kvkGather', marchId: 'k1' });
  assert.equal(neutralClaims.ownerOfPoint(10, 20), 'kvkGather');
  assert.equal(neutralClaims.releaseOwned({ x: 10, y: 20 }, 'autoFarm'), false);
  assert.equal(neutralClaims.ownerOfPoint(10, 20), 'kvkGather');
  assert.equal(neutralClaims.releaseOwned({ marchId: 'k1' }, 'kvkGather'), true);
  assert.equal(neutralClaims.claimed(10, 20), false);
  neutralClaims.clear();
});

test('autoFarm KVK 静态链路：1463 只读前置、1029 补状态、共享在途认领/过滤', () => {
  const src = fs.readFileSync(
    new URL('../../extension/src/feats/player/auto-farm/index.js', import.meta.url),
    'utf8',
  );
  assert.ok(src.includes('CMD_KVK_JUDGE_CITY_IS_CONNECT'));
  assert.ok(src.includes('CMD_SEARCH_HAMMER_MAXLEVEL'));
  // 1029 补状态双通道（用户 20261230 定案 A+B）：嗅游戏自己的应答优先，嗅不到补一发；
  // 旧 isOriginServer 外层闸与形态位互斥（进 KVK 连世界服）是死锁，必须不在本函数体内
  assert.ok(src.includes('ctx.on.resp(CMD_SEARCH_HAMMER_MAXLEVEL, onHammerResp)'));
  const hammerFn = src.match(/function ensureKvkSearchInfo\(\)[\s\S]*?\n}/);
  assert.ok(hammerFn, 'ensureKvkSearchInfo 在场');
  assert.ok(!hammerFn[0].includes('isOriginServer'), '1029 补发不再被老服闸挡死');
  assert.ok(src.includes('judgeKvkConnect(cand.x, cand.y)'));
  assert.ok(src.includes('ensureKvkSearchInfo()'));
  assert.ok(src.includes("owner: 'autoFarm'"));
  assert.ok(src.includes("ownerOfMarch(hit.marchId) === 'kvkGather'"));
  assert.ok(src.includes("marchClaimedByOther(mid, 'autoFarm')"));
  assert.ok(src.includes('homeAliveFn'));
  assert.ok(src.includes("releaseOwner('autoFarm')"));
  // 批次③（20261230）：mech/bounty 写请求前的 KVK 前置闸走宿主同一套 kvkHost（本服图直通、零影响）
  assert.ok(src.includes('kvk: kvkHost'));
  assert.ok(src.includes('async function kvkPass(x, y)'));
  const mechSrc = fs.readFileSync(
    new URL('../../extension/src/feats/player/auto-farm/mech-build.js', import.meta.url),
    'utf8',
  );
  // 选地：在途登记点跳过 + 1463 不通 5min 短黑降级；1033 受理后按 marchId 认领；换图边沿脏 1031 TTL
  // ⑦（2027-01-01 改版）：KVK 图选地走 1453 锚点（电站/堡垒 + 主城）吸附 110×70 全局格点铺窗 → 候选池；
  // 在途/1463 闸在取点环节（kvkPopCandidate）；1453/铺窗逻辑在 kvk-anchor.js（见其单测）
  assert.ok(mechSrc.includes('fetchAnchors(net)'));
  assert.ok(mechSrc.includes('anchorWindows(kvkAnchors.anchors, home, KVK_SCAN_W, KVK_SCAN_H)'));
  assert.ok(mechSrc.includes('map.fetchWindow(net, w.x, w.y'));
  // 格点中心即 901 的 x/y（901 的 x/y 是窗中心：报文实证应答 bbox 中心偏移≈0、覆盖面只由 viewLevel 定）；
  // 吸附后不得再叠半窗偏移，否则整片覆盖南移/东移
  assert.ok(mechSrc.includes('viewLevel: 1'));
  assert.ok(!mechSrc.includes('KVK_SCAN_W / 2'), '格点中心已是窗心，不能再加半窗偏移');
  // 901 的 k 必须为正：selfServerId 在世界数据就绪前回 0，发出去 world_130512 param is error（游戏 UI 每次弹 toast）
  assert.ok(mechSrc.includes('!(kvkAnchors && kvkAnchors.k > 0)'));
  assert.ok(mechSrc.includes('k: kvkAnchors.k'));
  // 回归（UID 11981629951662 实录 2027-01-01 19:58 起 38 分钟零 1453）：1453 请求体是空的，
  //   取锚点不得被服号就绪与否挡住，否则 selfServerId 取不到 = 整天拿不到锚点；服号只该拖住 901 这一步
  const refreshFn = mechSrc.match(/function refreshAnchors\(force\)[\s\S]*?\n}/);
  assert.ok(refreshFn, 'refreshAnchors 在场');
  assert.ok(refreshFn[0].includes('if (!myAid)'), '锚点取数只被盟 id 挡（未入盟才不发）');
  assert.ok(!/[^.\w]k > 0/.test(refreshFn[0]), '服号缺失不得挡住 1453 取数');
  const mapSrc = fs.readFileSync(
    new URL('../../extension/src/core/map.js', import.meta.url),
    'utf8',
  );
  // 1083（GET_MIX_TERRITORY_INFO）与全部领地几何已随 2027-01-01 改版下线，不许回潮
  assert.ok(!mapSrc.includes('fetchMixTerritory'), '1083 取领地已下线');
  assert.ok(mapSrc.includes('export async function fetchWindow'));
  assert.ok(mechSrc.includes('kvk.claims.claimed(c.x, c.y)'));
  assert.ok(mechSrc.includes('await kvk.pass(c.x, c.y)'));
  // 窗内合格点一次全收（旧「每族只留 2 个」把近窗其余 20 个合格点丢掉，两次试用就耗光一窗 → 越撤越远）
  assert.ok(mechSrc.includes('kvkPoolKeep'));
  assert.ok(mechSrc.includes('kvk_info_053'));
  assert.ok(mechSrc.includes("owner: 'autoFarm', marchId: marchId"));
  assert.ok(mechSrc.includes('if (lastKvkMap !== null && lastKvkMap !== onKvk) {'));
  const bountySrc = fs.readFileSync(
    new URL('../../extension/src/feats/player/auto-farm/bounty-farm.js', import.meta.url),
    'utf8',
  );
  // 902 前：claimed 点让路 + 1463 不通短黑换点；受理后带 marchId 认领（复用宿主到家边沿释放链）
  assert.ok(bountySrc.includes('kvk.claims.claimed(pt.x, pt.y)'));
  assert.ok(bountySrc.includes('await kvk.pass(pt.x, pt.y)'));
  assert.ok(bountySrc.includes("owner: 'autoFarm', marchId: mid"));
  // 批次②口径更正（20261230）：机械/悬赏子引擎只随总开关存活（homeAliveFn 仅留遗迹线）；
  // 时段闸 KVK 同样生效；recallAllFarms 用 kvkGather 归属闸豁免中立区队；换图边沿踢活两个子引擎周期。
  assert.match(src, /mechBuild\.install\(\{[\s\S]*?alive: aliveFn,/);
  assert.match(src, /bountyFarm\.install\(\{[\s\S]*?alive: aliveFn,/);
  const winFn = src.match(/function windowActive\(\)[\s\S]*?\n}/);
  assert.ok(winFn, 'windowActive 在场');
  assert.ok(!winFn[0].includes('onKvkMap'), '时段闸不再被 KVK 图短路');
  assert.ok(src.includes("neutralClaims.ownerOfMarch(m.marchId) === 'kvkGather'"));
  assert.ok(src.includes("neutralClaims.ownerOfPoint(m.x, m.y) === 'kvkGather'"));
  assert.ok(src.includes("mechBuild.kick('map-edge')"));
  assert.ok(src.includes("bountyFarm.kick('map-edge')"));
  const normalSrc = fs.readFileSync(
    new URL('../../extension/src/feats/player/auto-farm/normal-scan.js', import.meta.url),
    'utf8',
  );
  assert.ok(normalSrc.includes('neutralClaims.claimed'));
  // 906 发包收敛：档间最小间隔、丢包同档补发（不降档）、服务端明确无点的档位缓存
  assert.ok(normalSrc.includes('SEARCH_MIN_GAP_MS'));
  assert.ok(normalSrc.includes('DROP_RETRY'));
  assert.ok(normalSrc.includes('r.answered && !r.hasRaw'));
  assert.ok(normalSrc.includes('markEmptyLevel(family, lv)'));
  // 856 必须走 probe 口径：超时≠无在途，否则账本被假性清空
  const indexSrc = fs.readFileSync(
    new URL('../../extension/src/feats/player/auto-farm/index.js', import.meta.url),
    'utf8',
  );
  assert.ok(indexSrc.includes('march.list({ probe: true })'));
  assert.ok(indexSrc.includes('if (!marches) {'));
});

/**
 * 20261231 回归（UID 11981629951662 实录：时段 09:00-14:00 启用后两支 mt=26 机械田全程未被 904）：
 * KVK 图必须与本服图同一时段口径。①globalAllowedKinds 不得按图短路；②中立田豁免只能落在
 * 「mt=3 + 资源区几何 + 非本 feat 账本」三重交集上（机械田永不走几何，否则 c4 错形态假阳性会漏撤）。
 */
test('autoFarm KVK 时段回归：时段外 KVK 收空，中立田仅按普通田+区几何+非本账本豁免', () => {
  const src = fs.readFileSync(
    new URL('../../extension/src/feats/player/auto-farm/index.js', import.meta.url),
    'utf8',
  );

  const allowFn = src.match(/function globalAllowedKinds\(\)[\s\S]*?\n}/);
  assert.ok(allowFn, 'globalAllowedKinds 在场');
  assert.ok(allowFn[0].includes('inFarmWindow'), 'KVK 分支必须带时段判定');
  assert.ok(allowFn[0].includes('if (onKvkMap()) return open ? [KIND.TOWER, KIND.NORMAL] : [];'));
  assert.ok(
    !/if \(onKvkMap\(\)\)\s*return \[KIND\.TOWER, KIND\.NORMAL\];/.test(allowFn[0]),
    'KVK 图不得无条件放行机械/普通（即 f029c2f 遗留的短路）',
  );

  assert.ok(
    src.includes("import { districtPoly, distToPoly } from '../../../core/kvk-area-select.js';"),
  );
  assert.ok(src.includes("import { validLettersFor } from '../../../core/kvk-gather-meta.js';"));
  assert.ok(
    src.includes('const NEUTRAL_EDGE_TOL = 4;'),
    '贴边容差与 kvk-gather AREA_EDGE_TOLERANCE 同口径',
  );

  const geoFn = src.match(/function inNeutralDistrict\(x, y\)[\s\S]*?\n}/);
  assert.ok(geoFn, 'inNeutralDistrict 在场');
  assert.ok(geoFn[0].includes('validLettersFor(form, seasonId)'));
  assert.ok(geoFn[0].includes('distToPoly(poly, x, y) <= NEUTRAL_EDGE_TOL'));
  assert.ok(geoFn[0].includes('return false'), '几何读不到时宁可按普通田撤');

  const recallFn = src.match(/async function recallAllFarms\([\s\S]*?\n}/);
  assert.ok(recallFn, 'recallAllFarms 在场');
  // 归属登记优先于几何：页面未刷新时先认 kvkGather 认领，几何只补「刷新后登记丢失」的洞
  assert.ok(
    recallFn[0].indexOf("ownerOfMarch(m.marchId) === 'kvkGather'") <
      recallFn[0].indexOf('inNeutralDistrict(m.x, m.y)'),
    '内存归属闸必须先于几何兜底',
  );
  const geoBlock = recallFn[0].match(/if \(\s*mt === KIND_FARM[\s\S]*?\)\s*continue;/);
  assert.ok(geoBlock, '几何豁免分支在场');
  assert.ok(geoBlock[0].includes('mt === KIND_FARM'), '只认普通田');
  assert.ok(!/KIND_TOWER/.test(geoBlock[0]), '机械田不得走几何豁免');
  assert.ok(geoBlock[0].includes('onKvkMap()'));
  assert.ok(geoBlock[0].includes('!findLedgerEntry(m.marchId)'), '本 feat 账本内的田一律照撤');
  assert.ok(geoBlock[0].includes('inNeutralDistrict(m.x, m.y)'));
  // 时段外 KVK 撤田出口：空 allow 仍必须带上撤回动作（不能被 return 提前吞掉）
  assert.ok(recallAllFarmsStaticHasRecall(src));

  // 几何判据实证（与实现同源的三条断言，防止容差/形态表被改动后静默失效）：
  // ① kvk-gather 候选锚点必落在本形态区内；② 本 feat 实录普通/机械田在 c8/c8s2 恒落在区外；
  // ③ c4 形态下塔点 (695,563) 会落区（错形态假阳性）→ 故几何豁免必须叠加 mt===KIND_FARM。
  const inAnyDistrict = (form, x, y) =>
    [...validLettersFor(form, null)].some((L) => {
      const poly = districtPoly(form, L);
      return !!poly && distToPoly(poly, x, y) <= 4;
    });
  for (const form of ['c4', 'c8', 'c8s2']) {
    const anchors = areaPoints(form);
    assert.ok(anchors.length, form + ' 锚点表非空');
    for (const p of anchors) {
      assert.ok(
        inAnyDistrict(form, p.x, p.y),
        form + ' 锚点 ' + p.area + '(' + p.x + ',' + p.y + ') 应在区内',
      );
    }
    for (const [x, y] of [
      [691, 449],
      [690, 450],
      [696, 446],
      [717, 453],
      [329, 479],
      [697, 485],
    ]) {
      assert.equal(
        inAnyDistrict(form, x, y),
        false,
        form + ' 实录田点 (' + x + ',' + y + ') 应落区外',
      );
    }
  }
  assert.equal(inAnyDistrict('c8', 695, 563), false, 'C8 实录机械田 (695,563) 在区外');
  assert.equal(inAnyDistrict('c8s2', 695, 563), false, 'C8S2 实录机械田 (695,563) 在区外');
  assert.equal(inAnyDistrict('c4', 695, 563), true, 'C4 错形态会假阳性命中 → 必须用 mt 排除机械田');
});

/**
 * recallAllFarms 时段外仍真的发 904（回归：几何豁免的 continue 不得覆盖到撤回主路径）。
 * @param {string} src index.js 源码
 * @returns {boolean}
 */
function recallAllFarmsStaticHasRecall(src) {
  const fn = src.match(/async function recallAllFarms\([\s\S]*?\n}/);
  if (!fn) return false;
  const geo = fn[0].indexOf('inNeutralDistrict(m.x, m.y)');
  const recall = fn[0].indexOf('await march.recall(m.marchId)');
  return geo >= 0 && recall > geo;
}
