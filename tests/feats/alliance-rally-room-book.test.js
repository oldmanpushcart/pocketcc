// 联盟集结 · 延迟加入余位账本单测（纯判定 + 状态覆盖）。
// 口径（语料实证）：容量闸是「实占 >= 容量」，不是「余位 >= 派兵数」——服务器允许整队顶穿上限；
//   成员上限取 data_config 8005/61057，读不到回落 8→5、10→10；12001 只带 teamId 故留墓碑；
//   12000/12002/12003 整行替换；账本只为在途延迟条目存在，出池即 drop。
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mod = await import('../../extension/src/feats/alliance/alliance-rally/room-book.js');
const { createRoomBook, roomRejectReason, MARCH_STATE_INIT, MEMBER_CAP_FALLBACK } = mod;

/** 12003 载荷夹具（字段取自 dashcam 实证，只留账本关心的） */
function row(over) {
  return Object.assign(
    {
      teamId: '4098970040',
      marchType: 8,
      marchState: 0,
      members: [{}, {}, {}, {}],
      rallySize: 107,
      rallyCapacity: 206,
      expireTime: 1793993110,
    },
    over,
  );
}

test('常量：召集态 0；成员上限实证兜底 8→5、10→10', () => {
  assert.equal(MARCH_STATE_INIT, 0);
  assert.deepEqual(MEMBER_CAP_FALLBACK, { 8: 5, 10: 10 });
});

test('未知 teamId 一律放行（账本不是闸门，只是真值增量）', () => {
  assert.equal(roomRejectReason(null, 5), '');
});

test('已发车：marchState≠0 拒绝（字符串也会被归一）', () => {
  const book = createRoomBook();
  book.set('t1', row({ marchState: 1 }));
  assert.equal(roomRejectReason(book.get('t1'), 5), 'started');
  book.set('t2', row({ marchState: '1' }));
  assert.equal(roomRejectReason(book.get('t2'), 5), 'started');
});

test('marchState 缺失按召集态处理（与游戏 Number 比较同口径，缺失即不拦）', () => {
  const book = createRoomBook();
  book.set('t1', row({ marchState: undefined }));
  assert.equal(roomRejectReason(book.get('t1'), 5), '');
});

test('人数满：members.length >= 上限才拒；上限 0 表示不卡', () => {
  const book = createRoomBook();
  book.set('t1', row({ members: [{}, {}, {}, {}, {}], rallySize: 178 }));
  assert.equal(roomRejectReason(book.get('t1'), 5), 'members full');
  assert.equal(roomRejectReason(book.get('t1'), 0), '');
  book.set('t2', row({ members: [{}, {}, {}, {}] }));
  assert.equal(roomRejectReason(book.get('t2'), 5), '');
});

test('实占满：rallySize >= rallyCapacity 才拒；余位不足但未压线仍放行（不按派兵数比较）', () => {
  const book = createRoomBook();
  book.set('t1', row({ rallySize: 206, rallyCapacity: 206 }));
  assert.equal(roomRejectReason(book.get('t1'), 5), 'occupied');
  // 上一行实证：剩 116 时来了一支 119 兵的队，服务器照收 —— 「余位 < 派兵数」不得当闸
  book.set('t2', row({ rallySize: 90, rallyCapacity: 206 }));
  assert.equal(roomRejectReason(book.get('t2'), 5), '');
  // 越界（服务器允许顶穿）同样不可加入
  book.set('t3', row({ rallySize: 372, rallyCapacity: 243 }));
  assert.equal(roomRejectReason(book.get('t3'), 5), 'occupied');
});

test('墓碑优先级最高：删除后即使整行还在也判 deleted', () => {
  const book = createRoomBook();
  book.set('t1', row({ members: [{}, {}, {}, {}, {}], rallySize: 206, marchState: 1 }));
  book.markDeleted('t1');
  const room = book.get('t1');
  assert.equal(room.deleted, true);
  assert.equal(room.rallySize, 206, '墓碑保真：其余标量不得丢');
  assert.equal(roomRejectReason(room, 5), 'deleted');
});

test('markDeleted 不登记陌生 teamId（账本只服务可能加入的集结，不会被 12001 灌满）', () => {
  const book = createRoomBook();
  book.markDeleted('never-seen');
  assert.equal(book.has('never-seen'), false);
  assert.equal(book.size(), 0);
});

test('整行覆盖：12000 后到达的旧行按最后一行为准（同游戏整行替换），墓碑可被真行复活', () => {
  const book = createRoomBook();
  book.set('t1', row({ rallySize: 107 }));
  book.set('t1', row({ rallySize: 209 }));
  assert.equal(book.get('t1').rallySize, 209);
  book.markDeleted('t1');
  book.set('t1', row({ rallySize: 300 }));
  assert.equal(book.get('t1').deleted, false);
});

test('drop / size / has：出池即清，不残留', () => {
  const book = createRoomBook();
  book.set('t1', row());
  book.set('t2', row({ teamId: 't2' }));
  assert.equal(book.size(), 2);
  assert.equal(book.has('t1'), true);
  book.drop('t1');
  assert.equal(book.has('t1'), false);
  assert.equal(book.get('t1'), null);
  assert.equal(book.size(), 1);
});

test('不持有 members 明细：只留标量（长会话下不陪服务器推送持有大对象）', () => {
  const book = createRoomBook();
  book.set('t1', row({ members: [{ uid: 1 }, { uid: 2 }] }));
  const room = book.get('t1');
  assert.equal(room.members, undefined);
  assert.equal(room.membersCount, 2);
});
