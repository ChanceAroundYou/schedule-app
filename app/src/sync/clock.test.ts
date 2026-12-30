/**
 * clock.test.ts —— 客户端时钟对表
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { clockNow, calibrateClock, resetClock } from './clock.ts';

const DAY = 24 * 3600 * 1000;

test('未对表时 clockNow 等于本机时间', () => {
  resetClock();
  const a = Date.now();
  const got = clockNow();
  const b = Date.now();
  assert.ok(got >= a && got <= b);
});

test('本机快了两周：用 serverTime 对表后 clockNow 落回服务器时间', () => {
  resetClock();
  const server = Date.now();
  calibrateClock(server);
  // 对表那一瞬 clockNow ≈ server，误差只可能是几毫秒的执行间隔
  assert.ok(Math.abs(clockNow() - server) < 1000);
});

test('本机慢了也能校准（offset 为正）', () => {
  resetClock();
  const server = Date.now() + 3 * DAY;
  calibrateClock(server);
  assert.ok(Math.abs(clockNow() - server) < 1000);
});

test('坏 serverTime 不污染偏移', () => {
  resetClock();
  const before = clockNow();
  calibrateClock(undefined);
  calibrateClock(NaN);
  calibrateClock('12345');
  assert.equal(clockNow(), before);
});

test('resetClock 回到未对表', () => {
  calibrateClock(Date.now() - 14 * DAY);
  resetClock();
  const a = Date.now();
  const got = clockNow();
  const b = Date.now();
  assert.ok(got >= a && got <= b);
});
