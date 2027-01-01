// 自动补位（core/battle.js autoFill）调用点契约离线守卫：
//   ① 除单兵（minimal）外，所有出征点都必须走补位（adjust() 缺省口径：只补本队军种低级兵）——
//      缺格补员是派兵底层逻辑，不允许某个玩法私自关掉；
//   ② 只有「只读判据」（占用/身份/满编投影）才允许 adjust({ autoFill: false })，
//      因为补位后的 armyListNew 恒非空，会把「整队在外」判成「可派」；
//   ③ 派兵点的空兵闸统一按 marchTroopCount（armyListNew 之和 + 补位格 extraArmy.armyNum）；
//      truck-intercept 投影 6476 时必须带 extraArmyPos；
//   ④ alliance-rally 1204 载荷须条件附 extraArmy（对齐游戏 RealNBattleModel.Join_PVP_AllianceAssembly）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FEAT = 'extension/src/feats/';

function readCode(rel) {
  const raw = readFileSync(path.join(ROOT, FEAT, rel), 'utf8');
  // 去块注释与整行注释，避免文档/注释里的示例写法干扰源码断言
  return raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function bodyOf(code, sig) {
  const at = code.indexOf(sig);
  assert.ok(at >= 0, '缺少函数定义：' + sig);
  let i = code.indexOf('{', at);
  let depth = 0;
  for (let j = i; j < code.length; j++) {
    if (code[j] === '{') depth += 1;
    else if (code[j] === '}') {
      depth -= 1;
      if (depth === 0) return code.slice(i, j + 1);
    }
  }
  throw new Error('函数体未闭合：' + sig);
}

test('出征点一律走缺省补位：采集/打野/集结/反击/轮询都不许关掉补位', () => {
  const dispatch = [
    ['battle/auto-defense/index.js', /\.preset\(cfg\.preset\)\.adjust\(\)/g, 2],
    ['player/auto-hunt/index.js', /\.preset\(preset\)\.adjust\(\)/g, 1],
    ['player/fear-star-rally/index.js', /\.preset\(presets\[i\]\)\.adjust\(\)/g, 1],
    ['activity/cs-hunt/engine-team.js', /\.preset\(presets\[i\]\)\.adjust\(\)/g, 1],
    ['alliance/alliance-rally/index.js', /\.preset\(preset\)\.adjust\(\)/g, 1],
    ['kvk/kvk-gather/engine.js', /planner\.adjust\(\)/g, 1],
  ];
  for (const [rel, re, min] of dispatch) {
    const code = readCode(rel);
    const hits = code.match(re) || [];
    assert.ok(hits.length >= min, `${rel} 须走缺省 adjust() 补位 ≥ ${min} 处，实际 ${hits.length}`);
  }
  // 需要按 marchTroopCount 判空兵/判需求的模块同时引入 marchTroopCount
  for (const rel of ['player/auto-farm/index.js', 'alliance/alliance-rally/index.js']) {
    assert.match(
      readCode(rel),
      /import\s*\{\s*Battle\s*,\s*marchTroopCount\s*\}\s*from\s*'[^']*core\/battle\.js'/,
      `${rel} 须同时引入 marchTroopCount`,
    );
  }
});

// auto-farm 是唯一个「既有占用判据、又允许按行补员」的点：补员不得污染判据，
// 故闸仍读未补位的 plan、只有派兵载荷换成补位后的 sendPlan（strictBranch 严格同军种）。
test('auto-farm：闸用原样投影，补位（默认口径）只换派兵载荷', () => {
  const code = readCode('player/auto-farm/index.js');
  const offs = code.match(/\.adjust\(\{\s*autoFill:\s*false\s*\}\)/g) || [];
  assert.ok(offs.length >= 2, `须保留 ≥2 处显式 opt-out（占用投影/身份投影），实际 ${offs.length}`);
  assert.equal(/\.autoFill\(/.test(code), false, '下田不再单独开补位开关，走 adjust() 缺省口径');
  assert.match(
    code,
    /\.preset\(pa\.index, pa\.type\)\.adjust\(\)\.build\(\)/,
    '派兵载荷须走缺省补位',
  );
  // 占用判据仍读未补位的 plan：补位后 armyListNew 恒非空，拿它判「整队在外」会在外再派
  assert.match(code, /if \(!plan\.armyListNew\.length\)/);
  assert.match(code, /var needTroops = marchTroops\(sendPlan\)/);
  assert.match(code, /ret = await sendFarm\(cand, sendPlan\)/);
});

test('auto-farm：marchTroops 复用 core 口径 marchTroopCount（补位兵计入需求数）', () => {
  const code = readCode('player/auto-farm/index.js');
  const body = bodyOf(code, 'function marchTroops(');
  assert.match(body, /return marchTroopCount\(plan\);/);
  // 采集占用判据保持「九宫格无兵即占用」，不被补位填满绕过
  assert.match(code, /if \(!plan\.armyListNew\.length\)/);
});

test('alliance-rally：1204 载荷条件附 extraArmy；空兵闸用 marchTroopCount；日志 leadArmyId 兜底补位兵', () => {
  const code = readCode('alliance/alliance-rally/index.js');
  const sendBody = bodyOf(code, 'async function sendJoin(');
  assert.match(sendBody, /if \(marchData\.extraArmy && marchData\.extraArmy\.armyId\)/);
  assert.match(sendBody, /body\.extraArmy = \{/);
  assert.match(sendBody, /armyId: marchData\.extraArmy\.armyId/);
  assert.match(sendBody, /armyNum: marchData\.extraArmy\.armyNum \| 0/);
  assert.match(code, /if \(marchTroopCount\(marchData\) <= 0\)/);
  assert.match(code, /marchData\.extraArmy\.armyId\) \|\| 0/);
});

test('truck-intercept：空兵闸走 marchTroopCount 且投影带 extraArmyPos', () => {
  const raw = readFileSync(path.join(ROOT, FEAT, 'player/truck-intercept/index.js'), 'utf8');
  const code = readCode('player/truck-intercept/index.js');
  const body = bodyOf(code, 'export function troopFromPlan(');
  assert.match(body, /if \(!data \|\| marchTroopCount\(data\) <= 0\) return null;/);
  assert.match(body, /troop\.extraArmyPos = \{/);
  assert.match(body, /armyId: data\.extraArmy\.armyId/);
  assert.match(body, /armyNum: data\.extraArmy\.armyNum \| 0/);
  // 头部协议注释同步补位字段
  assert.match(raw, /extraArmyPos:\{pos:0,armyId,armyNum\}/);
});

test('默认派兵点：空兵闸统一改为 marchTroopCount（仅补位兵在场也放行）', () => {
  const gates = [
    ['player/source-of-war/attack.js', /if \(marchTroopCount\(plan\) <= 0\)/],
    ['battle/quick-attack/index.js', /if \(marchTroopCount\(marchData\) <= 0\)/],
    ['alliance/alliance-boss/index.js', /if \(marchTroopCount\(plan\) <= 0\)/],
    ['battle/imperial-decree/index.js', /if \(marchTroopCount\(marchData\) <= 0\)/],
    ['cq26/ark-energy/index.js', /if \(!plan \|\| marchTroopCount\(plan\) <= 0\)/],
    ['cq26/mammoth/index.js', /if \(!plan \|\| marchTroopCount\(plan\) <= 0\)/],
    ['player/radar-task/index.js', /if \(marchTroopCount\(plan\) <= 0\) return null;/],
    ['cq26/train/index.js', /if \(!data \|\| marchTroopCount\(data\) <= 0\) return null;/],
    ['cq26/wl-beast/index.js', /if \(!plan \|\| marchTroopCount\(plan\) <= 0\)/],
    [
      'player/sandbox-drill/api.js',
      /if \(!data \|\| marchTroopCount\(data\) <= 0\) return \{ ok: false, reason: 'empty-army' \};/,
    ],
  ];
  for (const [rel, re] of gates) {
    const code = readCode(rel);
    assert.match(code, re, rel + ' 空兵闸未改用 marchTroopCount');
    assert.match(
      code,
      /import\s*\{[^}]*\bBattle\b[^}]*\bmarchTroopCount\b[^}]*\}\s*from\s*'[^']*core\/battle\.js'/,
      rel + ' 须引入 marchTroopCount',
    );
  }
});

test('默认派兵点保持 autoFill 开启（quick-attack 显式 .autoFill()，其余默认 adjust()）', () => {
  const code = readCode('battle/quick-attack/index.js');
  assert.match(code, /\.preset\(step\.index\)\.adjust\(\)\.autoFill\(\)/);
  const defaults = [
    ['player/source-of-war/attack.js', /\.preset\(preset\)\.adjust\(\)/],
    ['alliance/alliance-boss/index.js', /\.adjust\(\)\.build\(\)/],
    ['battle/imperial-decree/index.js', /\.adjust\(\)\.build\(\)/],
    ['cq26/ark-energy/index.js', /\.adjust\(\)\.build\(\)/],
    ['cq26/mammoth/index.js', /\.adjust\(\)\.build\(\)/],
    ['player/radar-task/index.js', /\.adjust\(\)\.build\(\)/],
    ['cq26/wl-beast/index.js', /\.adjust\(\)\.build\(\)/],
  ];
  for (const [rel, re] of defaults) {
    const c = readCode(rel);
    assert.match(c, re, rel + ' 应保留默认 adjust()（autoFill 默认开启）');
    assert.equal(/autoFill:\s*false/.test(c), false, rel + ' 不应显式关闭补位');
  }
});
