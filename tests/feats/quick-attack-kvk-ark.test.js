// 快捷攻击 · KVK 方舟（「方舟争夺」加入战斗面板）场景接入。
// 动机：点方舟地块开的是 NWorldSGHotSpringPopup（熔火/裂土方舟：联盟数/我方人数/敌方人数 + 战斗日志/
//   联盟积分/先锋成员/奖励预览 + 加入战斗），注册表原先没有这条，于是方舟面板一开快捷键全无反应
//   （实测日志 `key ignored. alive=true;panel=none`）。
// 该模块 import 即 reactor.register（有副作用），故与其余 feat 同口径走源码切片锁定契约。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = readFileSync(
  path.join(root, 'extension/src/feats/battle/quick-attack/index.js'),
  'utf8',
);
const engine = readFileSync(path.join(root, 'extension/src/core/acl-engine.js'), 'utf8');

/** 取一段源码做断言（找不到起点即失败，避免切片静默为空） */
function slice(from, to) {
  const at = src.indexOf(from);
  assert.ok(at > 0, from + ' not found');
  return src.slice(at, src.indexOf(to, at + from.length));
}

test('注册表：方舟面板 NWorldSGHotSpringPopup 已登记，攻 41 + 枚举成员名', () => {
  const spec = slice("key: 'kvkArk'", 'key: ').replace(/\s+/g, ' ');
  assert.match(spec, /cls: 'NWorldSGHotSpringPopup'/);
  // 坐标就是面板 onShow 首参的 tileX/tileY（游戏 onAttack 也是 cc.v2(tileX,tileY)），故不挂 read 适配器
  assert.match(spec, /field: '_tileInfo'/);
  assert.equal(/read:/.test(spec), false);
  // 八国本地图基础值 41（TO_KVK_WORLD_BUILD）；其余形态由 kvkArkMember 按服旗选号
  assert.match(spec, /marchTypes: \{ attack: 41 \}/);
  assert.match(spec, /marchMembers: \{ attack: kvkArkMember \}/);
  assert.match(spec, /gate: kvkArkGate/);
  // 同舟只能一支部队（fr_ark31 / kvk_ark_error_01）：同地块在途闸 + 三连让位
  assert.match(spec, /noTriple: true/);
  assert.match(spec, /uniqueTarget: true/);
  assert.match(spec, /uniqueTypes: function \(\) \{\s*return \[kvkArkMember\(\)\];/);
  // 方舟不按兵力截断（游戏 onAttack 只组 nowNum/maxNum 给展示），故不挂 capacity
  assert.equal(/capacity/.test(spec), false);
});

test('marchType 选号：六形态按游戏 onAttack 的服旗链，兜底 41', () => {
  const member = slice('function kvkArkMember(', '\n}').replace(/\s+/g, ' ');
  // 顺序与 NWorldSGHotSpringPopup.onAttack 逐字一致：新 CAB → TM → Master → TeamLegend → Eni/CQ25 → 默认
  const order = ['f.ava', 'f.tm', 'f.master', 'f.teamLegend', 'f.eni', "'toKvkWorldBuild'"];
  let last = -1;
  for (const token of order) {
    const at = member.indexOf(token);
    assert.ok(at > last, token + ' out of order in kvkArkMember');
    last = at;
  }
  assert.match(member, /if \(f\.ava\) return 'toAvaWorldBuild'/);
  assert.match(member, /if \(f\.eni\) return 'toCncWorldBuilding'/);
});

test('枚举：本场景引用的六个成员名都在 acl-engine 的行军枚举表里', () => {
  for (const member of [
    'toKvkWorldBuild',
    'toAvaWorldBuild',
    'tmWorldBuild',
    'masterWorldBuild',
    'teamLegendWorldBuild',
    'toCncWorldBuilding',
  ]) {
    assert.match(engine, new RegExp(member + ": '"), member + ' missing in SYM.marchEnum');
  }
});

test('闸门：无面板数据/表未就绪/按钮未点亮拦；阶段（st2）不设闸', () => {
  const gate = slice('function kvkArkGate(', '\n}').replace(/\s+/g, ' ');
  assert.match(gate, /if \(!tile \|\| !tile\.extData\) return 'no-tile-info'/);
  assert.match(gate, /if \(!comp\._hotSpringCfg\) return 'cfg-missing'/);
  assert.match(gate, /return 'join-btn-hidden'/);
  // fr_ark32：任何阶段均可向方舟行军 ⇒ 不许按 extData.st2 拦
  assert.equal(/st2/.test(gate), false);
});
