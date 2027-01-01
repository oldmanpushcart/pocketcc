import { test } from 'node:test';
import assert from 'node:assert/strict';

const { parseAnchors, anchorCell, anchorWindows, BID_POWER_STATION, BID_ALLIANCE_FORT } =
  await import('../../extension/src/feats/player/auto-farm/kvk-anchor.js');

// 2027-01-01 实机 1453 应答形状（aid=400917391 / 服 30639，共 102 条：100 电站 + 2 堡垒）
const MY = 400917391;
const station = (x, y) => ({
  id: 'x',
  bid: BID_POWER_STATION,
  st: 3,
  st2: 0,
  pt: { x, y, id: 1, pointType: 14 },
  aid: MY,
});
// parseAnchors 的出口形状（anchorWindows 吃的是这个，不是 1453 原始条目）
const anchor = (x, y) => ({ x, y, bid: BID_POWER_STATION, id: 'x' });

test('parseAnchors：只收电力站/堡垒，剔他盟、失效站与坐标缺失项', () => {
  const list = [
    station(695, 497),
    { ...station(652, 346), bid: BID_ALLIANCE_FORT },
    station(700, 500),
    { ...station(701, 501), aid: 400630625 }, // 他盟
    { ...station(702, 502), bid: 6001910 }, // 方舟之类
    { ...station(703, 503), st2: 3 }, // NO_ACTIVE
    { id: 'y', bid: BID_POWER_STATION, st: 3, st2: 0, aid: MY }, // 无坐标
  ];
  const { items, dropped } = parseAnchors(list, MY);
  assert.deepEqual(
    items.map((a) => [a.x, a.y]),
    [
      [695, 497],
      [652, 346],
      [700, 500],
    ],
  );
  assert.deepEqual(dropped, { otherAid: 1, otherBid: 1, inactive: 1, badCoord: 1 });
});

test('parseAnchors：st2 语义未校准 → 只剔 NO_ACTIVE，其余取值一律保留（误剔活站比多扫一窗贵得多）', () => {
  const list = [
    { ...station(1, 1), st2: 0 },
    { ...station(2, 2), st2: 1 },
    { ...station(3, 3), st2: 2 },
    { ...station(4, 4), st2: 3 },
  ];
  const { items } = parseAnchors(list, MY);
  assert.equal(items.length, 3);
});

test('parseAnchors：pt 缺失时退到顶层 x/y；myAid 缺失不做归属过滤', () => {
  const list = [
    { bid: BID_POWER_STATION, st2: 0, x: 10, y: 20 },
    { bid: BID_POWER_STATION, st2: 0, aid: 999, x: 30, y: 40 },
  ];
  assert.deepEqual(
    parseAnchors(list, 0).items.map((a) => [a.x, a.y]),
    [
      [10, 20],
      [30, 40],
    ],
  );
  assert.equal(parseAnchors(list, MY).items.length, 1);
  assert.deepEqual(parseAnchors(null, MY), {
    items: [],
    dropped: { otherAid: 0, otherBid: 0, inactive: 0, badCoord: 0 },
  });
});

test('anchorCell：吸附 110×70 全局格点中心（901 的 x/y 是窗口中心）', () => {
  assert.deepEqual(anchorCell(695, 497, 110, 70), { x: 715, y: 525 });
  assert.deepEqual(anchorCell(644, 320, 110, 70), { x: 605, y: 315 });
  assert.deepEqual(anchorCell(659, 350, 110, 70), { x: 605, y: 385 });
  // 跨格即换窗：660 越出 550~659 这一格
  assert.deepEqual(anchorCell(660, 350, 110, 70), { x: 715, y: 385 });
});

test('anchorWindows：同格点只开一窗（站间隔仅 10~14 格），相邻站跨格才多开', () => {
  const anchors = [anchor(644, 320), anchor(650, 330), anchor(655, 340)];
  assert.deepEqual(anchorWindows(anchors, null, 110, 70), [{ x: 605, y: 315 }]);
  assert.deepEqual(anchorWindows(anchors.concat([anchor(660, 350)]), null, 110, 70), [
    { x: 605, y: 315 },
    { x: 715, y: 385 },
  ]);
});

test('anchorWindows：按到主城距离升序（由近及远），并列按 y、再按 x', () => {
  const anchors = [anchor(900, 70), anchor(650, 300), anchor(650, 500)];
  const home = { x: 660, y: 310 };
  assert.deepEqual(anchorWindows(anchors, home, 110, 70), [
    { x: 605, y: 315 },
    { x: 605, y: 525 },
    { x: 935, y: 105 },
  ]);
  // 无主城坐标时按 y、x 定序，保证确定
  assert.deepEqual(anchorWindows(anchors, null, 110, 70), [
    { x: 935, y: 105 },
    { x: 605, y: 315 },
    { x: 605, y: 525 },
  ]);
});

test('anchorWindows：实机锚点分布（100 电站铺满 74×387 + 主城）→ 窗数按格点塌缩到十几个', () => {
  // 实测电站 bbox 644~718 × 320~707：x 跨 2 格、y 跨 7 格 → 上限 14 窗，远少于 100 座站一站一窗
  const anchors = [];
  for (let i = 0; i < 100; i++) {
    anchors.push(anchor(644 + ((i * 74) % 75), 320 + Math.floor((i * 387) / 100)));
  }
  anchors.push({ x: 706, y: 452, bid: 0, id: '' }); // 主城锚点
  const out = anchorWindows(anchors, { x: 706, y: 452 }, 110, 70);
  const keys = new Set(out.map((w) => w.x + ',' + w.y));
  assert.equal(keys.size, out.length, '不得有重复格点');
  assert.ok(out.length <= 14, '100 座站吸附后应塌缩到十几个窗，实际 ' + out.length);
  for (const w of out) {
    assert.equal((w.x - 55) % 110, 0, 'x 必须落在格点中心');
    assert.equal((w.y - 35) % 70, 0, 'y 必须落在格点中心');
  }
});
