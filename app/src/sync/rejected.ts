/**
 * rejected.ts —— 处理被服务器退回的 op
 */

import type { Rejected } from '../domain/types.ts';
import * as store from '../data/store.ts';
import { calibrateClock, clockNow } from './clock.ts';

/**
 * 处理被服务器退回的 op。
 *
 * 三种退回要分开对待，混在一起就会出问题：
 *   bad_request —— 这条 op 本身坏了，重试多少次都一样，**丢掉**，否则它会
 *                  永远堵在 outbox 最前面，后面的改动一条都推不上去
 *   forbidden   —— 没有这个集的写权限（只读成员，或已被移出）。同样是终态，
 *                  丢掉并提示。留着的话，万一哪天被重新授权，一条几个月前的
 *                  改动会突然生效
 *   clock       —— 只是本机时间不对，**留着**。丢掉就等于用户那几次操作
 *                  凭空消失。
 *
 * 有了 serverTime 之后进一步：clock 退回的 op 立刻按服务器时间**重签**并留在
 * 发件箱，下一轮就能补传上去、红条自行消失（死循环成因见 clock.ts 头注释）。
 * 老服务端不带 serverTime 时退回原行为：留着 + 提示等校准。
 *
 * @returns 重签了时间戳的 op 条数（供 round 判「这一轮有进展，接着推」）
 */
function handleRejected(rejected: Rejected[], serverTime?: unknown): number {
  // 每轮都顺带对表，让之后本地新写的 op 从源头就带上校准时间
  calibrateClock(serverTime);

  if (!rejected.length) {
    if (store.get().clockBlocked.length) store.setClockBlocked([]);
    return 0;
  }

  const bad: string[] = [];
  const clock: string[] = [];
  let denied = 0;
  for (const r of rejected) {
    if (r.code === 'clock') clock.push(r.opId);
    else { bad.push(r.opId); if (r.code === 'forbidden') denied++; }
  }

  store.ackOps(bad);
  if (clock.length) {
    const fixed = typeof serverTime === 'number' && Number.isFinite(serverTime)
      ? store.reclockOps(clock, clockNow())
      : 0;
    if (fixed) {
      // 已按服务器时间重签，下一轮就能推上去，不再挂「时间不准」的红条
      store.setClockBlocked([]);
      store.setError(null);
      return fixed;
    }
    store.setClockBlocked(clock);
    store.setError('本机时间不准，' + clock.length + ' 条改动等时间校准后会自动补传');
  } else if (denied) {
    store.setError('有 ' + denied + ' 条改动没有权限写入，已跳过');
  }
  return 0;
}

export { handleRejected };
