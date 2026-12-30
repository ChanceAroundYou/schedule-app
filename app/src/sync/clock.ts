/**
 * clock.ts —— 客户端时钟与服务器对表
 *
 * 服务端每次 /api/sync 都回传 serverTime。用它算出「本机时钟 − 服务器时钟」
 * 的偏移，之后所有 op 的时间戳改走 clockNow()，不再直接用 Date.now()。
 *
 * 为什么非有它不可（2026-12-29 实机踩到的死循环）：
 *   op 的 ts 在**创建那一刻**就写死进 outbox 了（见 data/store/commit.ts）。
 *   设备钟表跑偏时造出来的几条改动，被服务器以 code='clock' 退回；哪怕用户
 *   随后把钟表调准了，重推上去的仍是那几条盖着旧错误时间的 op，于是永远过不了
 *   24 小时校验、红条永远消不掉。
 *   对表（本模块）+ 重签（见 rejected.ts / sync-state.ts）才把这个死循环解开：
 *   - 新 op 从源头就带上校准后的时间；
 *   - 已经卡住的 op 在收到 serverTime 后重签成校准时间再推。
 *
 * 偏移只存在内存里、每次同步刷新：不落盘，免得换账号 / 清缓存后带偏；
 * 一轮同步就能校准，足够。
 */
let offsetMs = 0;

/** 估算的服务器时间。尚未对表时等于本机时间。 */
export function clockNow(): number {
  return Date.now() + offsetMs;
}

/** 用服务器回传的时间对表。offset 为负 = 本机快了，为正 = 本机慢了。 */
export function calibrateClock(serverTime: unknown): void {
  if (typeof serverTime !== 'number' || !Number.isFinite(serverTime)) return;
  offsetMs = serverTime - Date.now();
}

/** 仅供单测复位到「未对表」状态 */
export function resetClock(): void {
  offsetMs = 0;
}
