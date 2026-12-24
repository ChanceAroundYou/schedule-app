/**
 * search.test.ts —— 全库搜索下拉（2026-12-24）
 *
 *   cd app && npm test
 *
 * 覆盖：跨过去/现在/未来、标题与备注、富文本备注、重复系列去重取最近一期、
 * 排除已删除、不受成员筛选影响、排序与上限、空词不返回。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as D from './date.ts';
import { searchTasks, SEARCH_LIMIT } from './model.ts';
import { makeTask } from './model/make.ts';
import { normalizeUi } from './model/ui.ts';
import { emptyRepeat } from './repeat.ts';
import type { LocalState, RepeatRule, Task } from './types.ts';

const TODAY = D.today();

function repeat(partial: Partial<RepeatRule>): RepeatRule {
  return { ...emptyRepeat(TODAY), ...partial };
}

function stateWith(tasks: Task[], over: Partial<LocalState> = {}): LocalState {
  return {
    tasks: Object.fromEntries(tasks.map((t) => [t.id, t])),
    habits: {},
    habitGroups: {},
    projects: {},
    cals: [],
    habitsCal: null,
    invites: [],
    cursor: 0,
    outbox: [],
    ui: normalizeUi(undefined),
    lastError: null,
    clockBlocked: [],
    denied: 0,
    deniedCals: [],
    conflicts: [],
    syncing: false,
    users: {},
    meId: null,
    ...over,
  };
}

test('全库搜索：过去 / 今天 / 未来都能搜到，不局限当月', () => {
  const s = stateWith([
    makeTask({ id: 'past', title: '房租7000', date: D.addDays(TODAY, -120) }),
    makeTask({ id: 'now', title: '房租7000', date: TODAY }),
    makeTask({ id: 'future', title: '房租7000', date: D.addDays(TODAY, 200) }),
    makeTask({ id: 'other', title: '买菜', date: TODAY }),
  ]);
  const { hits } = searchTasks(s, '房租');
  assert.deepEqual(hits.map((h) => h.id).sort(), ['future', 'now', 'past']);
});

test('全库搜索：标题或备注命中，富文本标签先剥掉', () => {
  const s = stateWith([
    makeTask({ id: 'by-title', title: '交房租', note: '' }),
    makeTask({ id: 'by-note', title: '财务安排', note: '<p>记得转 <strong>7000</strong> 元</p>' }),
    makeTask({ id: 'no-hit', title: '买菜', note: '<p>今天做汤</p>' }),
  ]);
  // 命中标题
  assert.deepEqual(searchTasks(s, '交房租').hits.map((h) => h.id), ['by-title']);
  // 命中备注里的文字（跨 <strong> 标签）
  assert.deepEqual(searchTasks(s, '7000').hits.map((h) => h.id), ['by-note']);
  // 搜标签名不该误命中所有带段落的备注
  assert.deepEqual(searchTasks(s, 'strong').hits, []);
  // 忽略大小写
  assert.equal(searchTasks(s, '7000').hits.length, 1);
});

test('全库搜索：重复系列只出一条，取离今天最近的一期并带重复文案', () => {
  const root = 'rent-series';
  const rule = repeat({ unit: 'month', monthday: 29 });
  const s = stateWith([
    makeTask({ id: root, title: '房租7000', date: '2026-10-29', repeat: rule, seriesId: root }),
    makeTask({ id: root + '#2026-11-29', title: '房租7000', date: '2026-11-29', repeat: rule, seriesId: root }),
    makeTask({ id: root + '#2027-01-29', title: '房租7000', date: '2027-01-29', repeat: rule, seriesId: root }),
    makeTask({ id: root + '#2027-02-28', title: '房租7000', date: '2027-02-28', repeat: rule, seriesId: root }),
  ]);
  const { hits } = searchTasks(s, '房租');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].id, root + '#2027-01-29'); // 今天 12-24，未来最近一期是 1-29
  assert.equal(hits[0].jumpDate, '2027-01-29');
  assert.match(hits[0].repeat, /每月/);
});

test('全库搜索：重复系列全在过去时取最近过去的一期', () => {
  const root = 'old-series';
  const rule = repeat({ unit: 'month', monthday: 5 });
  const s = stateWith([
    makeTask({ id: root, title: '旧账', date: '2025-01-05', repeat: rule, seriesId: root }),
    makeTask({ id: root + '#2025-02-05', title: '旧账', date: '2025-02-05', repeat: rule, seriesId: root }),
  ]);
  const { hits } = searchTasks(s, '旧账');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].id, root + '#2025-02-05');
});

test('全库搜索：已删除 / 彻底移除的任务不出现', () => {
  const s = stateWith([
    makeTask({ id: 'alive', title: '房租', date: TODAY }),
    makeTask({ id: 'trashed', title: '房租', date: TODAY, deleted: true }),
    makeTask({ id: 'purged', title: '房租', date: TODAY, deleted: true, purged: true }),
  ]);
  assert.deepEqual(searchTasks(s, '房租').hits.map((h) => h.id), ['alive']);
});

test('全库搜索：不受「按创建者筛选」影响，搜全部人', () => {
  const s = stateWith([
    makeTask({ id: 'mine', title: '房租', date: TODAY, createdBy: 'u1' }),
    makeTask({ id: 'theirs', title: '房租', date: TODAY, createdBy: 'u2' }),
  ], {
    meId: 'u1',
    users: { u1: { name: '我', nickname: null }, u2: { name: '别人', nickname: null } },
    ui: { ...normalizeUi(undefined), creator: 'u2' },
  });
  assert.deepEqual(searchTasks(s, '房租').hits.map((h) => h.id).sort(), ['mine', 'theirs']);
});

test('全库搜索：按离今天由近到远排序，无日期排最后', () => {
  const s = stateWith([
    makeTask({ id: 'far', title: '房租', date: D.addDays(TODAY, 100) }),
    makeTask({ id: 'today', title: '房租', date: TODAY }),
    makeTask({ id: 'near-past', title: '房租', date: D.addDays(TODAY, -1) }),
    makeTask({ id: 'inbox', title: '房租', date: null }),
  ]);
  const { hits } = searchTasks(s, '房租');
  assert.equal(hits[0].id, 'today');
  assert.equal(hits[3].id, 'inbox');
  assert.ok(hits.indexOf(hits.find((h) => h.id === 'near-past')!) < hits.indexOf(hits.find((h) => h.id === 'far')!));
});

test('全库搜索：空词不返回；超过上限标记 truncated', () => {
  const many = Array.from({ length: SEARCH_LIMIT + 5 }, (_, i) =>
    makeTask({ id: 't' + i, title: '房租 ' + i, date: D.addDays(TODAY, i) }));
  const s = stateWith(many);
  assert.deepEqual(searchTasks(s, '').hits, []);
  assert.deepEqual(searchTasks(s, '   ').hits, []);
  const res = searchTasks(s, '房租');
  assert.equal(res.hits.length, SEARCH_LIMIT);
  assert.equal(res.truncated, true);
  assert.equal(searchTasks(s, '房租 3').truncated, false);
});
