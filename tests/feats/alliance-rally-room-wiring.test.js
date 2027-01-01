// 联盟集结 · 延迟加入余位复查接线守卫（离线源码闸）。
// 纯逻辑由 alliance-rally-room-book.test.js 覆盖；本测试锁定 index.js 的接线：
//   - constants 声明 12000/12001/12002，run 订阅三者；
//   - 12000/12002 整行更新只跟进在池/在册的 teamId；12001 走墓碑；
//   - 12003 入池成功后播种创建快照；pool 出池后 finally 里 drop；
//   - joinFlow 在组兵与发 1204 之前复查，跳过不写 behavior.fail、不动 breaker；
//   - 成员上限读不到回落实证值（放行注定被拒的 1204 会连带退避冷却，代价更高）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../extension/src/feats/alliance/alliance-rally',
);
const src = readFileSync(path.join(base, 'index.js'), 'utf8');
const constants = readFileSync(path.join(base, 'constants.js'), 'utf8');

function slice(from, to) {
  const at = src.indexOf(from);
  assert.ok(at >= 0, from + ' not found');
  const end = src.indexOf(to, at);
  assert.ok(end > at, to + ' not found after ' + from);
  return src.slice(at, end);
}

test('constants 声明三个集结推送号，index 全部订阅', () => {
  assert.match(constants, /export const CMD_PUSH_ASSEMBLY = 12000;/);
  assert.match(constants, /export const CMD_PUSH_ASSEMBLY_STARTED = 12002;/);
  assert.match(constants, /export const CMD_PUSH_ASSEMBLY_DEL = 12001;/);
  const run = slice('function run(ctx)', 'if (cfg.maxRallyTeams > 0) syncTeamLedger');
  assert.match(run, /ctx\.on\.push\(CMD_PUSH_ASSEMBLY, onAssemblyRow\)/);
  assert.match(run, /ctx\.on\.push\(CMD_PUSH_ASSEMBLY_STARTED, onAssemblyRow\)/);
  assert.match(run, /ctx\.on\.push\(CMD_PUSH_ASSEMBLY_DEL, onAssemblyDel\)/);
});

test('整行推送只跟进可能加入的 teamId（否则每场集结都白记一条，长会话无界增长）', () => {
  const row = slice('function onAssemblyRow(', 'function onAssemblyDel(');
  assert.match(row, /if \(!aliveFn\(\)\) return;/);
  assert.match(row, /if \(!pool\.has\(teamId\) && !rooms\.has\(teamId\)\) return;/);
  assert.match(row, /rooms\.set\(teamId, d\)/);
});

test('12001 只带 teamId：走墓碑而不是直接删表（唤醒时要分得清「没了」与「没听说过」）', () => {
  const del = slice('function onAssemblyDel(', 'function memberCapOf(');
  assert.match(del, /rooms\.markDeleted\(d\.teamId\)/);
  assert.match(del, /if \(!d \|\| !d\.teamId\) return;/);
});

test('12003 入池成功后播种创建快照；出池 finally 里 drop', () => {
  const body = slice('function onAssemblyCreated(', 'function isOwnRally(');
  const offerAt = body.indexOf('pool.offer(');
  const seedAt = body.indexOf('rooms.set(teamId, d)');
  assert.ok(offerAt > 0 && seedAt > offerAt, '播种必须在 offer 成功之后');
  assert.match(body.slice(offerAt, seedAt), /if \(!accepted\) return;/);
  const wake = slice('onWake: function (key, payload)', 'function configure(partial)');
  assert.match(wake, /\.finally\(function \(\) \{\s*rooms\.drop\(key\);/);
});

test('joinFlow：余位复查在组兵与 1204 之前，且跳过不写行为失败/不动 breaker', () => {
  const flow = slice('async function joinFlow(', 'async function sendJoin(');
  const checkAt = flow.indexOf('roomRejectReason(');
  const presetAt = flow.indexOf('var preset =');
  const sendAt = flow.indexOf('await sendJoin(');
  assert.ok(checkAt > 0, '缺少余位复查');
  assert.ok(checkAt < presetAt && checkAt < sendAt, '余位复查必须在组兵与发包之前');
  assert.match(flow, /roomRejectReason\(room, memberCapOf\(room && room\.marchType\)\)/);
  const branch = flow.slice(checkAt, presetAt);
  assert.match(branch, /log\.info\(/);
  assert.ok(!/behavior\.fail/.test(branch), '跳过不得写行为失败');
  assert.ok(!/breaker\./.test(branch), '跳过不得动 breaker（抢手目标会被自己的跳过记成故障）');
});

test('成员上限：data_config 读不到回落实证值 8→5、10→10', () => {
  const cap = slice('function memberCapOf(', 'function onAssemblyCreated(');
  assert.match(cap, /return MEMBER_CAP_FALLBACK\[marchType\] \| 0;/);
  assert.match(src, /import \{ createRoomBook, roomRejectReason, MEMBER_CAP_FALLBACK \}/);
});
