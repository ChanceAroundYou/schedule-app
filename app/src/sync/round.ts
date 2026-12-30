/**
 * round.ts —— 推 + 拉一轮
 */

import { api } from '../data/api.ts';
import * as store from '../data/store.ts';
import { deviceId } from '../data/device.ts';
import { findConflicts } from '../domain/merge.ts';
import { handleRejected } from './rejected.ts';
import { calibrateClock } from './clock.ts';
import { OPS_PER_CALL } from './constants.ts';

/**
 * 推 + 拉一轮的结果。
 *
 * `truncated` 是**拉那一侧**的信号：服务端单次最多回吐 `MAX_PULL` 条变更
 * （`server/lib/sync.js`），回满就说「还有下文」。它把游标停在**这一批的最后一条**
 * （这是对的，不然中间那段永远拉不到），但得有人接着拉 —— 见 `syncNow.ts`。
 */
interface RoundResult {
  /** 这一轮有没有推进（outbox 变短了，或者拉到了东西） */
  progressed: boolean;
  /** 服务端明说了「这批没给完」，下文还挂着 */
  truncated: boolean;
  /**
   * 这一轮**头一次**拿到私有打卡集 id（换账号 / 老版本升上来）。
   * 调用方要因此补一次全量快照：游标是全局单调的，那个集里已有的打卡都在
   * 游标后面，光靠增量永远拉不到。
   */
  habitsCalChanged: boolean;
}

async function round(forceSnapshot: boolean): Promise<RoundResult> {
  const s = store.get();
  const ops = s.outbox.slice(0, OPS_PER_CALL);
  const before = s.outbox.length;

  const res = await api.sync({
    cursor: forceSnapshot ? 0 : s.cursor,
    deviceId: deviceId(),
    ops,
  });

  // 每轮都对表（哪怕这轮没有退回），让之后本地新写的 op 从源头就带上校准时间
  calibrateClock(res.serverTime);
  // clock 退回的 op 会按 serverTime 重签留在发件箱，`reclocked` 算进「有进展」，
  // 让 syncNow 紧接着再推一轮、不必等兜底轮询。
  // 只有真有退回时才调 handleRejected —— 空退回时不碰 clockBlocked，
  // 老服务端场景下那条「时间不准」才不会只闪一轮就被清掉。
  const reclocked = res.rejected && res.rejected.length
    ? handleRejected(res.rejected, res.serverTime)
    : 0;

  store.ackOps(res.applied || []);

  // 集与邀请每次都带回来，轮询顺带发现「有人邀请我」「我被移出了某个集」
  store.setCals(res.cals);
  store.setInvites(res.invites);
  store.setUsers(res.users);
  /* 打卡落点在私有打卡集里（按人私有）。**必须在 applyRemote 之前设**：
     合并那一步靠它把每条打卡的 calId 归到私有集。 */
  const habitsCalChanged = store.setHabitsCal(res.habitsCal);

  // 快照与增量走同一条合并路径，见 store.applyRemote 的注释
  if (res.snapshot) store.applyRemote(store.flattenSnapshot(res.snapshot));
  else if (res.changes && res.changes.length) store.applyRemote(res.changes);

  /* 「同一次里我推的字段，也收到了别人的改动」= 两边都改过，LWW 已经判完了。
     记下来，抽屉里那条提示才有东西可显示。**只认增量这一路**：快照是
     「我刚加入这个集，把历史整份拉下来」，里面那些改动跟「同时」不是一回事，
     拿它判必然误报成一片。 */
  if (res.changes && res.changes.length) {
    store.addConflicts(findConflicts(ops, res.changes, deviceId()));
  }

  store.setCursor(Number(res.cursor) || 0);
  if (!store.get().clockBlocked.length) store.setError(null);

  return {
    progressed: store.get().outbox.length < before || (res.changes || []).length > 0 || reclocked > 0,
    truncated: res.truncated === true,
    habitsCalChanged,
  };
}

export { round };
export type { RoundResult };
