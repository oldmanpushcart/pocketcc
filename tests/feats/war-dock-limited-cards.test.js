// 战备坞限时兵卡登记表单测：判据健壮性（字符串 id / 非法输入 / 原型链）、优先排序、条目自洽。
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  LIMITED_CARDS,
  isLimitedCard,
  limitedCardInfo,
  limitedCardIds,
  limitedFirst,
} from '../../extension/src/feats/battle/war-dock/troop/limited-cards.js';

test('今日识别到的两张印石兵卡在册', () => {
  for (const id of [41134, 41145]) {
    assert.ok(isLimitedCard(id), `${id} 应在登记表内`);
    assert.equal(limitedCardInfo(id).event, '印石之乱');
  }
});

test('登记表条目与键自洽', () => {
  for (const [key, entry] of Object.entries(LIMITED_CARDS)) {
    const id = Number(key);
    assert.ok(Number.isInteger(id) && id > 0, `${key} 应为正整数 itemId`);
    assert.equal(typeof entry.type, 'number', `${id} 缺 type`);
    assert.ok(entry.name.length > 0, `${id} 缺 name`);
    for (const src of entry.sources) {
      assert.ok(src.table.length > 0, `${id} 来源缺表名`);
      assert.ok(src.merit > 0, `${id} 来源缺货币 id`);
      assert.ok(src.limit >= 0, `${id} 限购应为非负数`);
    }
  }
});

test('字符串 id 与数字 id 等价', () => {
  assert.ok(isLimitedCard('41145'));
  assert.equal(limitedCardInfo('41145'), limitedCardInfo(41145));
});

test('未登记 id 与脏输入一律不算限时', () => {
  for (const raw of [
    5200001,
    691001,
    691004,
    55200001,
    0,
    -1,
    '',
    'abc',
    null,
    undefined,
    NaN,
    {},
  ]) {
    assert.equal(isLimitedCard(raw), false, `${String(raw)} 不应命中`);
    assert.equal(limitedCardInfo(raw), null);
  }
});

test('原型链键不冒充限时兵卡', () => {
  for (const raw of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    assert.equal(isLimitedCard(raw), false, raw);
  }
});

test('limitedCardIds 与表键一致', () => {
  assert.deepEqual(
    limitedCardIds().sort((a, b) => a - b),
    Object.keys(LIMITED_CARDS)
      .map(Number)
      .sort((a, b) => a - b),
  );
});

test('优先消耗排序把限时兵卡排在前', () => {
  const ids = [5200001, 41145, 691001, 41134];
  assert.deepEqual(ids.sort(limitedFirst), [41145, 41134, 5200001, 691001]);
  assert.equal(limitedFirst(41145, 41134), 0);
});
