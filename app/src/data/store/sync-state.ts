/**
 * sync-state.ts —— 游标与发件箱确认（同步引擎的本地一半）
 */
import { state, rawBucket, emit } from './core.ts';
import { persist } from './persist.ts';

/** 已经拉到哪了。changes.seq 是全局单调的，客户端只存这一个游标 */
export function setCursor(c: number): void {
  if (state.cursor === c) return;
  state.cursor = c;
  persist();
  emit();
}

/** 服务器确认收到了这几条 op —— 才把它们从发件箱里去掉 */
export function ackOps(opIds: string[]): void {
  if (!opIds.length) return;
  const drop = new Set(opIds);
  const before = state.outbox.length;
  state.outbox = state.outbox.filter((o) => !drop.has(o.opId));
  if (state.outbox.length !== before) { persist(); emit(); }
}

/**
 * 给被 `code='clock'` 退回的 op 重签时间戳，并同步把本地实体对应字段的 `_ts`
 * 一起改过来。返回真正改了时间戳的条数。
 *
 * 为什么要连本地 `_ts` 一起改：op 当初进 outbox 时，`commitMany` 已经用那个坏
 * 时间戳写过本地实体的 `_ts`。若只改 op、不改本地，那个「来自未来」的 `_ts`
 * 会一直压着其他设备后来的正常改动（applyRemote 的 LWW 比较过不去）。
 * 只对 `_ts[field] === 旧 op.ts` 的字段改，避免盖掉这之后用户又做的新写入。
 *
 * 被 clock 挡下的 op 从未落库，重签 ts 不会破坏幂等，也不会造成重复生效。
 */
export function reclockOps(opIds: string[], ts: number): number {
  const ids = new Set(opIds);
  let n = 0;
  for (const op of state.outbox) {
    if (!ids.has(op.opId) || op.ts === ts) continue;
    const oldTs = op.ts;
    op.ts = ts;
    const e = rawBucket(op.entity)[op.entityId];
    if (e) {
      const ets = e._ts as Record<string, number>;
      for (const f of Object.keys(op.fields)) {
        if (ets[f] === oldTs) ets[f] = ts;
      }
    }
    n++;
  }
  if (n) { persist(); emit(); }
  return n;
}