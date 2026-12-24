/**
 * SearchPop.tsx —— 全库搜索结果下拉（2026-12-24）
 *
 * 挂在顶栏搜索框下方，打字时实时列出**过去 / 现在 / 未来、重复与非重复**
 * 的所有命中；底页纹丝不动，只有点其中一条才跳转（见 Workbench 的 onSearchPick）。
 *
 * 定位 / 外部关闭 / 样式档次与 JumpPop 同一套：
 *   - useAnchoredPosition 按搜索框量出来 fixed 定位（placePanel 会翻到上方、
 *     往回收进视口，窄屏不会伸到屏幕外）；
 *   - useOutsideClose 点外面收起，trigger 给搜索键自己；
 *   - .search-pop 沿用 .jump-pop 的 z70 / 边框 / 阴影 / fadeUp 动画。
 *
 * 命中计算在 `domain/model/tasks.ts` 的 searchTasks —— 纯函数，不写 store。
 */

import { useRef } from 'react';
import type { LocalState } from '../../domain/types.ts';
import * as D from '../../domain/date.ts';
import { searchTasks } from '../../domain/model.ts';
import type { SearchHit } from '../../domain/model.ts';
import { useAnchoredPosition, useDebounced, useOutsideClose } from '../hooks.ts';

export function SearchPop({ open, kw, state, anchorRef, onPick, onClose }: {
  /** 该不该显示（窄屏要先张开搜索框，桌面常驻为 true） */
  open: boolean;
  kw: string;
  state: LocalState;
  /** 搜索框本体（.search-box），浮层贴在它下方 */
  anchorRef: React.RefObject<HTMLElement | null>;
  /** 点一条结果：由 Workbench 执行跳转 */
  onPick: (hit: SearchHit) => void;
  /** 点浮层外面：清掉关键词 / 收起下拉 */
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const dkw = useDebounced(kw, 120);
  const showing = open && !!dkw.trim();
  /* 结果条数变化会改浮层高度，重新量一次位置（和 JumpPop 翻月同一道理） */
  const { hits, truncated } = searchTasks(state, dkw);
  const pos = useAnchoredPosition(anchorRef, box, showing, [hits.length, truncated]);
  useOutsideClose(box, showing, onClose, anchorRef);

  if (!showing) return null;

  const today = D.today();
  return (
    <div
      className="jump-pop search-pop"
      ref={box}
      /* 让顶栏搜索槽那条 outside-close 把「点在下拉结果上」认成点在另一个浮层里，
         不会在 mousedown 阶段先收起搜索框、把这次 click 一起吞掉（见 overlay.ts） */
      data-sheet-root=""
      role="listbox"
      aria-label="搜索结果"
      style={{
        top: pos ? pos.top : 0,
        left: pos ? pos.left : 0,
        visibility: pos ? 'visible' : 'hidden',
      }}
    >
      {hits.length === 0 ? (
        <div className="sp-empty">没有找到含「{dkw.trim()}」的任务</div>
      ) : (
        <div className="sp-list">
          {hits.map((h) => (
            <button
              type="button"
              key={h.id}
              className={'sp-item' + (h.done ? ' done' : '')}
              role="option"
              data-search-hit={h.id}
              onClick={() => onPick(h)}
            >
              <span className="sp-title">{h.title}</span>
              <span className="sp-meta">
                {h.date ? D.fmtSmart(h.date) : '待办箱'}
                {h.date && !h.date.startsWith(today.slice(0, 4)) ? ' · ' + h.date.slice(0, 4) : ''}
                {h.repeat ? ' · ' + h.repeat + '重复' : ''}
              </span>
            </button>
          ))}
        </div>
      )}
      {truncated && <div className="sp-more">结果较多，输入更具体些缩小范围</div>}
    </div>
  );
}
