/**
 * 30.mjs —— 全库搜索下拉（2026-12-24 用户需求）
 *
 * 要证明的六件事：
 *   1. 顶栏搜索框打字，**弹出下拉**（.search-pop），列出命中；
 *   2. **底页纹丝不动**：ui.search 不被写入，当月日历里原有的任务一条没少；
 *   3. **全时间**：过去 / 今天 / 未来的同名任务都出现在下拉（不再只搜当月）；
 *   4. **标题或备注**都能命中，重复系列只出一条、带重复文案；
 *   5. **点一条结果**才跳转：跳到那期所在日视图，下拉收起、搜索框清空；
 *   6. 收尾把探针任务删干净（try/finally）。
 *
 * ⚠️ 这一节在 index.mjs 里排在 **26 之前**：26 是收尾节（换真窄屏 + 关页面）。
 * ⚠️ 造数据只在**当前勾选且有写权限**的日程集里，绝不碰用户真实任务。
 */
export async function run(ctx) {
  const { page } = ctx;
  const helpers = ctx.helpers || {};
  const { evalJs, waitFor, clickEl, api } = helpers;
  const ok = ctx.ok;

  console.log('\n三十、全库搜索下拉（跨时间 / 标题与备注 / 重复去重 / 点结果跳转）');

  const token = await evalJs(page, `return localStorage.getItem('schedule-app-token');`);
  ok(!!token, '探针账户的票还在（造数据要它）');
  if (!token) return;

  // 切到宽屏（搜索框常驻，顶栏那个 .topbar .search-box 一定在 DOM）
  await evalJs(page, `(() => { window.innerWidth; })(); return 1;`);
  // 借 22 节同款的视口判断：宽屏有 .sidebar [data-nav="calendar"]
  const wide = await evalJs(page, `return !!document.querySelector('.sidebar [data-nav="calendar"]');`);
  if (!wide) {
    console.log('  （当前不是宽屏，跳过本节以免杀掉 26 节的视口约定）');
    return;
  }

  /* 用 /api/me 拿日程集（不依赖 localStorage 已落盘 —— 独立只跑前置几节时
     还没有任何 store 写入，schedule-app-v4 可能尚未生成）。 */
  const me = await api('GET', '/me', undefined, token);
  const calId = (me.body?.cals || []).find((c) => c.role === 'owner' || c.role === 'editor')?.id || null;
  ok(!!calId, '拿到一个有写权限的日程集（API 直取，不赌落盘时机）', String(calId));
  if (!calId) return;

  const today = await evalJs(page, `return (() => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  })()`);
  const addDays = (iso, n) => {
    const d = new Date(iso + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const past = addDays(today, -40);
  const future = addDays(today, 60);
  const KW = '搜索探针独角兽';
  const REP = { unit: 'month', n: 1, weekdays: [], monthday: 15, yearMonth: 1, end: null };
  const mkOp = (id, fields) => ({
    opId: 'smoke-search-' + id + '-' + Date.now(), deviceId: 'smoke-probe', ts: Date.now(),
    calId, entity: 'task', entityId: id,
    fields: Object.assign({ note: '', time: null, duration: null, reminder: null,
      repeat: { unit: 'none', n: 1, weekdays: [], monthday: 1, yearMonth: 1, end: null },
      repeatSeq: 0, done: false, doneAt: null }, fields),
  });
  const delOp = (id) => ({
    opId: 'smoke-search-del-' + id + '-' + Date.now(), deviceId: 'smoke-probe', ts: Date.now(),
    calId, entity: 'task', entityId: id, fields: { deleted: true, deletedAt: Date.now() },
  });
  const ids = ['smoke-sr-past', 'smoke-sr-future', 'smoke-sr-note', 'smoke-sr-rep', 'smoke-sr-rep#2027-06-15'];
  const ops = [
    mkOp('smoke-sr-past', { title: KW + '过去', date: past }),
    mkOp('smoke-sr-future', { title: KW + '未来', date: future }),
    mkOp('smoke-sr-note', { title: '毫不相干的标题', note: '<p>里面提到 ' + KW + '</p>', date: today }),
    mkOp('smoke-sr-rep', { title: KW + '重复', date: addDays(today, 20), repeat: REP, seriesId: 'smoke-sr-rep' }),
    mkOp('smoke-sr-rep#2027-06-15', { title: KW + '重复', date: '2027-06-15', repeat: REP, seriesId: 'smoke-sr-rep' }),
  ];

  const type = (kw) => evalJs(page, `(() => {
    const el = document.querySelector('.topbar .search-box input');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, ${JSON.stringify(kw)}); el.dispatchEvent(new Event('input', { bubbles: true }));
    return 1;
  })()`);

  try {
    const seed = await api('POST', '/sync', { cursor: 0, ops }, token);
    ok(seed.status === 200, 'API 直种 5 条探针任务（过去 / 未来 / 备注 / 重复两期）', JSON.stringify(seed.status));
    await evalJs(page, `window.dispatchEvent(new Event('focus')); return true;`);
    await waitFor(page, `JSON.stringify(localStorage.getItem('schedule-app-v4')).includes('${KW}') ? 1 : null`,
      '同步落地，本地库出现探针关键词', 15000);
    // 同步落地后才取底页现状（此刻 schedule-app-v4 一定在）：当天任务条数与 ui.search
    const before = await evalJs(page, `return (() => ({
      search: JSON.parse(localStorage.getItem('schedule-app-v4')).ui.search || '',
      cards: document.querySelectorAll('#content .task-el').length,
    }))()`);

    await type(KW);
    await waitFor(page, `!!document.querySelector('.search-pop .sp-item')`, '打字弹出搜索下拉', 8000);

    const res = await evalJs(page, `return (() => {
      const items = [...document.querySelectorAll('.search-pop .sp-item')].map((b) => ({
        title: b.querySelector('.sp-title').textContent || '',
        meta: b.querySelector('.sp-meta').textContent || '',
        jump: b.dataset.searchHit || '',
      }));
      const st = JSON.parse(localStorage.getItem('schedule-app-v4'));
      return { items, search: st.ui.search || '', cards: document.querySelectorAll('#content .task-el').length };
    })()`);

    const titles = res.items.map((x) => x.title);
    ok(titles.some((t) => t.includes('过去')) && titles.some((t) => t.includes('未来')),
      '过去和未来的同名任务都搜到了（不再只搜当月）', JSON.stringify(titles));
    ok(titles.some((t) => t === '毫不相干的标题'),
      '备注里含关键词的任务也命中', JSON.stringify(titles));
    const repHits = titles.filter((t) => t.includes('重复'));
    ok(repHits.length === 1 && res.items.find((x) => x.title.includes('重复')).meta.includes('每月'),
      '重复系列只出一条，且带「每月…重复」文案', JSON.stringify(res.items.filter((x) => x.title.includes('重复'))));
    ok(res.search === '' && res.cards === before.cards,
      '打字时底页纹丝不动：ui.search 仍为空、日历卡片数不变',
      JSON.stringify({ before, now: { search: res.search, cards: res.cards } }));

    // 点「未来」那条 → 跳到那天的日视图，下拉收起，搜索框清空
    const futureItem = res.items.find((x) => x.title.includes('未来'));
    await clickEl(page, `document.querySelector('[data-search-hit="${futureItem.jump}"]')`);
    await waitFor(page, `!document.querySelector('.search-pop')`, '点结果后下拉收起', 8000);
    // 顶栏标题是 React 当下真实态，localStorage 落盘有防抖 —— 等它落地再取快照
    await waitFor(page, `(JSON.parse(localStorage.getItem('schedule-app-v4')).ui.cursor === ${JSON.stringify(future)}) ? 1 : null`,
      '跳转后的 cursor 落盘', 8000);
    const after = await evalJs(page, `return (() => {
      const ui = JSON.parse(localStorage.getItem('schedule-app-v4')).ui;
      return {
        view: ui.view, cursor: ui.cursor, nav: ui.nav,
        searchInput: document.querySelector('.topbar .search-box input').value,
        title: (document.querySelector('.topbar .view-title') || {}).textContent || '',
      };
    })()`);
    ok(after.nav === 'calendar' && after.view === 'day' && after.cursor === future,
      '点结果跳到那期所在日视图', JSON.stringify(after));
    ok(after.searchInput === '', '跳转后搜索框清空', JSON.stringify(after.searchInput));
  } finally {
    const del = await api('POST', '/sync', { cursor: 0, ops: ids.map(delOp) }, token);
    ok(del.status === 200, '收尾：5 条探针任务已删除（无论前面成败）', JSON.stringify(del.status));
    await evalJs(page, `window.dispatchEvent(new Event('focus')); return true;`);
    await type('');
  }
}
