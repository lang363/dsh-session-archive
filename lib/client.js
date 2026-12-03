window.__ModuleLoader__.load({
  id: 'dsh-session-archive',
  factory(require) {
    'use strict';
    const { createElement: h, useState, useEffect, useRef, useSyncExternalStore } = require('react');
    const ID = 'dsh-session-archive';
    const API = `./api/${ID}/`;
    const DAY = 86400000;
    const PAGE = 40;
    const BATCH = 20;
    const same = x => x;
    const empty = new Map();
    const noStatus = () => empty;
    const defaults = { entryLocation: 'both', defaultIdleDays: 14 };
    const en = {
      title: 'Session Archive', intro: 'Organize conversations without removing them from history.',
      archived: 'Archived', current: 'Not archived', refresh: 'Refresh', sidebar: 'Open sidebar',
      search: 'Search session titles', content: 'Also search messages', workspace: 'Workspace', all: 'All workspaces',
      ungrouped: 'Ungrouped', from: 'Updated from', to: 'Updated through', dateError: 'The end date must not come before the start date.',
      sort: 'Sort by', recent: 'Newest first', early: 'Oldest first', alphabetical: 'By title', reset: 'Clear filters',
      loading: 'Loading sessions…', noRows: 'No matching sessions.', missing: 'Session details unavailable',
      count: 'Showing {shown} of {total} sessions · {selected} selected', more: 'Show more',
      selectPage: 'Select all visible', clear: 'Clear selection', untitled: 'Untitled session',
      preview: 'Preview', archive: 'Archive', restore: 'Restore', restoreOpen: 'Restore and open', open: 'Open',
      delete: 'Permanently delete', active: 'In use', close: 'Close', cancel: 'Cancel',
      pending: 'Working…', error: 'Operation failed', notify: 'Session action failed',
      searchProgress: 'Searching messages: {done}/{total}', searchFailures: '{count} sessions could not be searched.',
      session: 'Session', user: 'You', assistant: 'Assistant', earlier: 'Earlier messages omitted', later: 'Later messages omitted',
      emptyPreview: 'No message text to preview.', partial: ' (excerpt)', copy: 'Copy session ID', copied: 'Session ID copied',
      confirmArchive: 'Archive {count} sessions?', confirmRestore: 'Restore {count} sessions?',
      confirmDelete: 'Permanently delete {count} archived sessions?', deleteHint: 'This cannot be undone. Review the selection before continuing. Project folders are not deleted.',
      confirm: 'Continue', confirmPermanent: 'Delete permanently', busySessions: 'Current, running, and waiting sessions are protected. The host also checks each operation.',
      outcome: '{done} succeeded · {failed} failed or skipped', busyHost: 'This session is in use. Try again after it has finished.',
      idle: 'Tidy idle sessions', idleDays: 'Days without activity', idlePreview: 'Preview idle sessions', idleCandidates: '{count} eligible sessions in the current filters',
      idleHint: 'Nothing is archived automatically. The preview is limited to your current filters.', undo: 'Undo last idle archive',
      diagnostics: 'Storage diagnostics', scan: 'Run diagnostics', noIssues: 'No issues found.',
      warnings: 'Follow-up warnings', skippedLogs: '{count} logs could not be checked.', logsUnsupported: 'Log inspection is not available with this storage backend.',
      scanResult: '{orphans} orphan subagents · {caches} missing list caches · {logs} suspect log headers',
      orphan: 'Orphan subagents', cache: 'Missing list cache', log: 'Suspect log headers', cleanOrphans: 'Delete detected orphans',
      cleanOrphansHint: 'Only subagents whose parent is confirmed missing will be deleted. This cannot be undone.',
      rebuild: 'Rebuild list caches', diagnosticHint: 'Log diagnosis checks headers only and never deletes files.',
      placement: 'Entry location', both: 'Sidebar and settings', sidebarOnly: 'Sidebar only', settingsOnly: 'Settings only',
      defaultDays: 'Default idle days', save: 'Save settings', saved: 'Settings saved',
      showManager: 'Open archive manager', archiveWorkspace: 'Archive sessions in this workspace',
      menuPreview: 'Preview session', menuDelete: 'Permanently delete archived session', loadFailed: 'Could not load plugin data',
    };
    const zh = {
      title: '归档管理', intro: '把暂时不用的会话收起来，需要时再找回。',
      archived: '已归档', current: '未归档', refresh: '刷新', sidebar: '打开侧栏',
      search: '搜索会话标题', content: '同时搜索正文', workspace: '工作区', all: '所有工作区',
      ungrouped: '未分组', from: '更新起始日期', to: '更新截止日期', dateError: '截止日期不能早于起始日期。',
      sort: '排序', recent: '最新优先', early: '最早优先', alphabetical: '按标题', reset: '清除筛选',
      loading: '正在加载会话…', noRows: '没有匹配的会话。', missing: '会话详情不可用',
      count: '已显示 {shown} / {total} 个会话 · 已选 {selected} 个', more: '显示更多',
      selectPage: '全选当前显示', clear: '清空选择', untitled: '未命名会话',
      preview: '预览', archive: '归档', restore: '恢复', restoreOpen: '恢复并打开', open: '打开',
      delete: '永久删除', active: '使用中', close: '关闭', cancel: '取消',
      pending: '处理中…', error: '操作失败', notify: '会话操作失败',
      searchProgress: '搜索正文：{done}/{total}', searchFailures: '有 {count} 个会话未能检索正文。',
      session: '会话', user: '你', assistant: '助手', earlier: '已省略较早的消息', later: '已省略后续消息',
      emptyPreview: '没有可预览的消息正文。', partial: '（节选）', copy: '复制会话 ID', copied: '会话 ID 已复制',
      confirmArchive: '归档这 {count} 个会话？', confirmRestore: '恢复这 {count} 个会话？',
      confirmDelete: '永久删除这 {count} 个已归档会话？', deleteHint: '此操作不可撤销，请确认选中的会话。不会删除项目目录。',
      confirm: '继续', confirmPermanent: '确认永久删除', busySessions: '自动跳过当前打开、运行中或等待交互的会话，宿主也会逐条检查。',
      outcome: '成功 {done} 项 · 失败或跳过 {failed} 项', busyHost: '会话正在使用，请等待结束后重试。',
      idle: '整理闲置会话', idleDays: '闲置天数', idlePreview: '预览闲置会话', idleCandidates: '当前筛选中有 {count} 个符合条件的会话',
      idleHint: '不会自动归档。预览范围与当前筛选一致。', undo: '撤回本次闲置归档',
      diagnostics: '存储诊断', scan: '运行诊断', noIssues: '未发现问题。',
      warnings: '后续处理警告', skippedLogs: '有 {count} 份日志无法检查。', logsUnsupported: '当前存储后端不支持日志检查。',
      scanResult: '孤儿子代理 {orphans} 个 · 列表缓存缺失 {caches} 个 · 可疑日志头部 {logs} 个',
      orphan: '孤儿子代理', cache: '列表缓存缺失', log: '可疑日志头部', cleanOrphans: '删除已确认的孤儿子代理',
      cleanOrphansHint: '仅清理已确认母会话不存在的子代理。此操作不可撤销。',
      rebuild: '重建列表缓存', diagnosticHint: '日志诊断只检查头部，不删除文件。',
      placement: '入口位置', both: '侧栏和设置', sidebarOnly: '仅侧栏', settingsOnly: '仅设置',
      defaultDays: '默认闲置天数', save: '保存设置', saved: '设置已保存',
      showManager: '打开归档管理', archiveWorkspace: '归档此工作区的会话',
      menuPreview: '预览会话正文', menuDelete: '永久删除已归档会话', loadFailed: '未能加载插件数据',
    };

    const css = `
      .dsa-page,.dsa-dialog,.dsa-config{color:var(--dsw-alias-label-primary,inherit);font-size:14px;line-height:1.5}
      .dsa-page.dsa-main{height:100%;width:100%;min-height:0;overflow:auto;box-sizing:border-box}
      .dsa-wrap{max-width:920px;margin:auto;padding:clamp(14px,3vw,34px);box-sizing:border-box}
      .dsa-page h1,.dsa-dialog h2{margin:0;font-size:clamp(20px,3vw,28px);line-height:1.3}
      .dsa-head,.dsa-actions,.dsa-tabs,.dsa-filters,.dsa-meta,.dsa-config{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .dsa-head h1{margin-inline-end:auto}.dsa-head>svg{color:var(--dsw-alias-label-secondary,inherit)}
      .dsa-note{color:var(--dsw-alias-label-secondary,inherit);font-size:13px;margin:8px 0;overflow-wrap:anywhere}
      .dsa-tabs{margin:18px 0 12px;border-bottom:1px solid var(--dsw-alias-border-l2,#8884);padding-bottom:8px}
      .dsa-page :is(button,input:not([type=checkbox]),select),.dsa-dialog button,.dsa-config :is(button,select,input){font:inherit;color:inherit;border:1px solid var(--dsw-alias-border-l2,#8884);border-radius:8px;background:var(--dsw-alias-bg-layer-1,transparent);padding:6px 10px;min-height:36px;box-sizing:border-box;max-width:100%}
      .dsa-page button,.dsa-dialog button,.dsa-config button,.dsa-page summary{cursor:pointer}
      .dsa-page button:hover:not(:disabled),.dsa-dialog button:hover:not(:disabled),.dsa-config button:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2,#8882)}
      .dsa-page button:disabled,.dsa-dialog button:disabled,.dsa-config button:disabled{opacity:.48;cursor:default}
      .dsa-page button[aria-pressed=true]{background:var(--dsw-alias-bg-layer-2,#8882);border-color:currentColor;font-weight:600}
      .dsa-page .dsa-danger,.dsa-dialog .dsa-danger{color:var(--dsw-alias-state-error-primary,#dc4242)}
      .dsa-search{flex:1 1 240px}.dsa-filters{align-items:end;margin:8px 0}
      .dsa-field{display:grid;gap:3px;font-size:12px;min-width:0}.dsa-field select{max-width:240px}
      .dsa-check{display:inline-flex;align-items:center;gap:6px;min-height:36px}
      .dsa-tools{margin:12px 0;border:1px solid var(--dsw-alias-border-l2,#8884);border-radius:10px;padding:9px 12px}
      .dsa-tools summary{font-weight:550}.dsa-tools .dsa-actions{margin-top:8px}
      .dsa-list{list-style:none;padding:0;margin:8px 0;display:grid;gap:6px}
      .dsa-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2,#8884);border-radius:10px}
      .dsa-row>input{flex:none}.dsa-rowText{min-width:0;flex:1;overflow-wrap:anywhere}
      .dsa-rowTitle{font-weight:560}.dsa-row .dsa-note,.dsa-snippet{margin:0}
      .dsa-row .dsa-actions{margin-inline-start:auto}.dsa-row button{font-size:12px}
      .dsa-empty{padding:28px 14px;text-align:center;border:1px dashed var(--dsw-alias-border-l2,#8884);border-radius:10px}
      .dsa-snippet{font-size:12px;white-space:pre-wrap}.dsa-snippet mark,.dsa-message mark{border-radius:2px;background:#eab959;color:#181818}
      .dsa-dialog{position:fixed;inset:0;margin:auto;width:min(640px,calc(100% - 28px));max-height:min(84dvh,780px);overflow:auto;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2,#8884);border-radius:14px;padding:20px;background:var(--dsw-alias-bg-layer-1,Canvas)}
      .dsa-dialog::backdrop{background:#0006}.dsa-dialog .dsa-actions{margin-top:12px;justify-content:end}
      .dsa-dialog ul,.dsa-results{padding-inline-start:22px;max-height:210px;overflow:auto;overflow-wrap:anywhere}
      .dsa-message{border-top:1px solid var(--dsw-alias-border-l2,#8884);padding:8px 0;overflow-wrap:anywhere;white-space:pre-wrap}
      .dsa-config{margin:8px 0 16px;align-items:end}.dsa-config input{width:108px}
      @media(max-width:520px){.dsa-row .dsa-actions{flex-basis:100%;padding-inline-start:20px}.dsa-field{flex:1 1 120px}.dsa-field select{max-width:100%}}
    `;

    function store(initial) {
      let value = initial;
      const listeners = new Set();
      return {
        getSnapshot: () => value,
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
        set(next) { value = next; for (const fn of listeners) fn(); },
      };
    }

    function format(message, values) {
      return message.replace(/\{(\w+)\}/g, (all, key) => values[key] ?? all);
    }

    async function api(route, body, signal) {
      const res = await fetch(API + route, {
        credentials: 'same-origin', signal, cache: 'no-store',
        ...(body === undefined ? {} : {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      return data;
    }

    function icon(size = 18, kind = 'archive') {
      const paths = {
        archive: 'M3 8h18V4H3zM5 8v12h14V8m-9 4h4',
        menu: 'M4 6h16M4 12h16M4 18h16',
        preview: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
        delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6',
      };
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinejoin: 'round', strokeLinecap: 'round', 'aria-hidden': true }, h('path', { d: paths[kind] }));
    }
    const btn = (label, click, extra = {}) => h('button', { type: 'button', onClick: click, ...extra }, label);
    const field = (label, child) => h('label', { className: 'dsa-field' }, h('span', null, label), child);
    const option = (value, label) => h('option', { key: value, value }, label);
    const messageOf = err => String(err?.message ?? err);
    const timeOf = v => typeof v === 'number' ? v : Date.parse(v ?? '');
    const workspaceId = w => w.workspaceId ?? w.id;
    const hidden = (summary, id) => summary?.origin != null || summary?.subagent || id.startsWith('im:');
    const rowTitle = (row, t) => row.title?.trim() || row.displayTitle?.trim() || t.untitled;
    function highlight(text, query) {
      if (!query) return text;
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return text.split(new RegExp(`(${escaped})`, 'giu')).map((part, i) => i % 2 ? h('mark', { key: i }, part) : part);
    }

    function composeRows(sessionState, workspaceState, statuses, archived, t) {
      const byId = sessionState.byId ?? {};
      const archives = new Set(workspaceState.archivedSessionIds);
      const memberships = new Map();
      const paths = new Map();
      for (const w of workspaceState.items ?? []) {
        if (w.path) paths.set(w.path, w);
        for (const id of w.sessionIds ?? []) if (!memberships.has(id)) memberships.set(id, w);
      }
      const ids = archived ? [...archives] : (sessionState.ids ?? Object.keys(byId)).filter(id => !archives.has(id));
      return ids.flatMap(id => {
        const summary = Object.hasOwn(byId, id) ? byId[id] : null;
        if ((!summary && !archived) || summary?.blank || hidden(summary, id)) return [];
        const w = memberships.get(id) ?? paths.get(summary?.cwd);
        const activity = statuses.get(id);
        return [{
          id, title: rowTitle(summary ?? {}, t), archived, missing: !summary,
          updatedAt: timeOf(summary?.updatedAt), workspaceId: w ? workspaceId(w) : '',
          workspace: w?.title || t.ungrouped,
          active: !!(summary?.running || summary?.retainedBy?.mainView || activity?.running || activity?.pendingInteraction),
        }];
      });
    }

    function apply(ctx) {
      const settings = store(defaults), dialog = store(null), busy = store(false), capabilities = store({}), revisions = store(0);
      const requests = new AbortController();
      const locale = () => ctx.locale.getLocale().active;
      const text = () => /^zh/i.test(locale()) ? zh : en;
      const useStore = src => useSyncExternalStore(src.subscribe, src.getSnapshot, src.getSnapshot);
      function useText() {
        useSyncExternalStore(fn => ctx.locale.subscribe(fn), locale, locale);
        return text();
      }
      const register = (name, identity, component) => ctx.slots.inject(name,
        () => ctx.slots.register({ name, ...identity }, component));
      const allow = (id, endpoint) => ctx.get('remoteAccess')?.source('session', id, endpoint).getSnapshot() === true;
      const changed = () => revisions.set(revisions.getSnapshot() + 1);
      const refreshSessions = async () => { await ctx.get('sessions')?.refresh?.(); };

      async function exclusive(fn) {
        if (busy.getSnapshot()) throw new Error(text().pending);
        busy.set(true);
        try { return await fn(); } finally { busy.set(false); }
      }
      function ask(options) {
        if (busy.getSnapshot() || dialog.getSnapshot()) return Promise.resolve(false);
        return new Promise(resolve => dialog.set({ ...options, resolve }));
      }
      function close(value) {
        const current = dialog.getSnapshot();
        dialog.set(null);
        current?.resolve?.(value);
      }
      function showPreview(row, query = '', open) {
        if (!dialog.getSnapshot() && !busy.getSnapshot()) dialog.set({ preview: true, row, query, open });
      }
      const withCount = (message, count) => format(message, { count });
      async function changeArchive(ids, archived) {
        const done = [], failures = [];
        for (const id of new Set(ids)) {
          try {
            const endpoint = archived ? 'workspace/archiveSession' : 'workspace/unarchiveSession';
            if (!allow(id, endpoint)) throw new Error(text().notify);
            if (archived) {
              const list = ctx.get('sessions')?.list.getSnapshot();
              const current = list && Object.hasOwn(list.byId, id) ? list.byId[id] : undefined;
              if (!current || current.blank || hidden(current, id)) throw new Error(text().missing);
              const now = ctx.get('uiSession.sessionStatus')?.getSnapshot().get(id);
              if (current?.running || current?.retainedBy?.mainView || now?.running || now?.pendingInteraction) {
                throw new Error(text().busyHost);
              }
              // Never force-stop running work; the host remains authoritative.
              await ctx.uiWorkspace.archiveSession(id);
            } else {
              await ctx.uiWorkspace.unarchiveSession(id);
            }
            done.push(id);
          } catch (err) { failures.push({ sessionId: id, message: messageOf(err) }); }
        }
        changed();
        return { done, failures };
      }
      async function restoreAndOpen(row, closeSettings) {
        const result = await exclusive(() => changeArchive([row.id], false));
        if (!result.done.length) throw new Error(result.failures[0]?.message || text().error);
        closeSettings?.();
        ctx.uiWorkspace.openSession(row.id);
      }
      async function chunks(items, callback) {
        const results = [];
        for (let start = 0; start < items.length; start += BATCH) {
          const batch = items.slice(start, start + BATCH);
          try { results.push(await callback(batch)); }
          catch (err) { results.push({ failures: batch.map(item => ({ sessionId: item.sessionId ?? item, message: messageOf(err) })) }); }
        }
        return results;
      }
      async function removeSessions(rows) {
        const t = text();
        if (!rows.length || !await ask({ title: withCount(t.confirmDelete, rows.length), note: t.deleteHint, rows, danger: true })) return null;
        return exclusive(async () => {
          const result = await chunks(rows.map(row => row.id), sessionIds => api('delete', { sessionIds, confirm: true }));
          changed();
          return {
            done: result.flatMap(data => data.deletedSessionIds ?? []),
            failures: result.flatMap(data => [
              ...(data.failures ?? []), ...(data.skippedSessionIds ?? []).map(sessionId => ({ sessionId, message: t.missing })),
            ]),
            warnings: result.flatMap(data => data.warnings ?? []),
          };
        });
      }
      function report(result, setFeedback) {
        if (result) setFeedback({ done: result.done.length, failures: result.failures, warnings: result.warnings });
      }
      function notify(result) {
        if (!result) return;
        const t = text();
        const warnings = result.warnings?.length ? ` · ${t.warnings}: ${result.warnings.length}` : '';
        const detail = result.failures[0]?.message;
        ctx.contextMenus.notify(format(t.outcome, { done: result.done.length, failed: result.failures.length }) + warnings + (detail ? ` — ${detail}` : ''));
      }

      function Preview({ current, t }) {
        const [data, setData] = useState(null);
        const [error, setError] = useState('');
        useEffect(() => {
          const ctrl = new AbortController();
          api('preview', { sessionId: current.row.id, query: current.query }, ctrl.signal).then(setData, err => {
            if (!ctrl.signal.aborted) setError(messageOf(err));
          });
          return () => ctrl.abort();
        }, [current]);
        return h('div', null,
          h('h2', { id: 'dsa-dialog-title' }, current.row.title),
          error ? h('p', { role: 'alert', className: 'dsa-danger' }, error)
            : !data ? h('p', { role: 'status', className: 'dsa-note' }, t.loading)
            : !data.messages.length ? h('p', { className: 'dsa-note' }, t.emptyPreview)
            : h('div', null,
              data.hasEarlier && h('p', { className: 'dsa-note' }, t.earlier),
              data.messages.map(item => h('article', { key: item.seq, className: 'dsa-message' },
                h('strong', null, (item.role === 'user' ? t.user : t.assistant) + (item.truncated ? t.partial : '')),
                h('div', null, highlight(item.text, current.query)))),
              data.hasLater && h('p', { className: 'dsa-note' }, t.later)),
          h('div', { className: 'dsa-actions' }, btn(t.close, () => close(false), { autoFocus: true }),
            globalThis.navigator?.clipboard && btn(t.copy, async () => {
              try { await navigator.clipboard.writeText(current.row.id); ctx.contextMenus.notify(t.copied); }
              catch { ctx.contextMenus.notify(t.notify); }
            }), current.open && btn(current.row.archived ? t.restoreOpen : t.open, () => {
            close(false);
            Promise.resolve().then(current.open).catch(err => ctx.contextMenus.notify(messageOf(err)));
          })));
      }

      function Modal() {
        const current = useStore(dialog);
        const t = useText();
        const ref = useRef(null);
        useEffect(() => {
          if (!current || !ref.current) return;
          const node = ref.current;
          node.showModal();
          return () => { if (node.open) node.close(); };
        }, [current]);
        if (!current) return null;
        return h('dialog', { className: 'dsa-dialog', ref, 'aria-labelledby': 'dsa-dialog-title',
          onCancel: event => { event.preventDefault(); close(false); } },
          current.preview ? h(Preview, { current, t }) : h('div', null,
            h('h2', { id: 'dsa-dialog-title' }, current.title),
            current.note && h('p', { className: 'dsa-note' }, current.note),
            current.rows?.length > 0 && h('ul', null, current.rows.map(row => h('li', { key: row.id }, `${row.title} · ${row.workspace ?? row.id}`))),
            h('div', { className: 'dsa-actions' },
              btn(t.cancel, () => close(false), { autoFocus: true }),
              btn(current.danger ? t.confirmPermanent : t.confirm, () => close(true), { className: current.danger ? 'dsa-danger' : '' }))));
      }

      function Diagnostic({ t, disabled, feedback, canClean }) {
        const [data, setData] = useState(null);
        const [scanning, setScanning] = useState(false);
        async function scan() {
          setScanning(true);
          const routes = ['diagnose-orphans', 'diagnose-caches', 'diagnose-logs'];
          try {
            const results = await Promise.allSettled(routes.map(route => api(route)));
            setData(results.map(result => result.status === 'fulfilled' ? result.value : { error: messageOf(result.reason) }));
          } finally { setScanning(false); }
        }
        async function cleanOrphans() {
          const rows = data[0].items.map(x => ({ id: x.sessionId, title: x.sessionId }));
          if (!await ask({ title: t.cleanOrphans, note: t.cleanOrphansHint, rows, danger: true })) return;
          return exclusive(async () => {
            const results = await chunks(rows.map(row => row.id), sessionIds => api('clean-orphans', { sessionIds, confirm: true }));
            feedback({ done: results.flatMap(r => r.cleanedSessionIds ?? []), failures: results.flatMap(r => [
              ...(r.failures ?? []), ...(r.skippedSessionIds ?? []).map(sessionId => ({ sessionId, message: t.missing })),
            ]), warnings: results.flatMap(r => r.warnings ?? []) });
            await scan();
          });
        }
        async function rebuild() {
          return exclusive(async () => {
            const results = await chunks(data[1].items, items => api('rebuild-caches', { items }));
            feedback({ done: results.flatMap(r => r.rebuiltSessionIds ?? []), failures: results.flatMap(r => [
              ...r.failures ?? [], ...(r.skippedSessionIds ?? []).map(sessionId => ({ sessionId, message: t.missing })),
            ]) });
            await refreshSessions().catch(() => {});
            await scan();
          });
        }
        return h('details', { className: 'dsa-tools' }, h('summary', null, t.diagnostics),
          h('p', { className: 'dsa-note' }, t.diagnosticHint),
          h('div', { className: 'dsa-actions' }, btn(scanning ? t.pending : t.scan, scan, { disabled: disabled || scanning })),
          data && h('div', null,
            h('p', { className: 'dsa-note', role: 'status' }, !data.some(d => d.error || d.count || d.skippedCount || d.supported === false) ? t.noIssues :
              format(t.scanResult, { orphans: data[0].count ?? '—', caches: data[1].count ?? '—', logs: data[2].count ?? '—' })),
            data.map((d, i) => h('div', { key: i },
              d.error && h('p', { role: 'alert', className: 'dsa-note' }, `${[t.orphan, t.cache, t.log][i]}: ${d.error}`),
              i === 2 && d.supported === false && h('p', { className: 'dsa-note' }, t.logsUnsupported),
              i === 2 && d.skippedCount > 0 && h('p', { className: 'dsa-note' }, withCount(t.skippedLogs, d.skippedCount)),
              i === 2 && (d.items?.length > 0 || d.skipped?.length > 0) && h('ul', { className: 'dsa-results' },
                [...(d.items ?? []), ...(d.skipped ?? [])].map((item, j) => h('li', { key: j }, `${item.id} — ${item.reason}`))))),
            h('div', { className: 'dsa-actions' },
              canClean && data[0].count > 0 && btn(t.cleanOrphans, () => cleanOrphans().catch(e => ctx.contextMenus.notify(messageOf(e))), { disabled: disabled || scanning, className: 'dsa-danger' }),
              data[1].count > 0 && btn(t.rebuild, () => rebuild().catch(e => ctx.contextMenus.notify(messageOf(e))), { disabled: disabled || scanning }))));
      }

      function Row({ row, t, picked, onPick, disabled, select, act, query, snippet, closeSettings, useSessionAccess }) {
        const permitted = useSessionAccess(row.id, row.archived ? 'workspace/unarchiveSession' : 'workspace/archiveSession');
        const open = () => row.archived ? restoreAndOpen(row, closeSettings) : (closeSettings?.(), ctx.uiWorkspace.openSession(row.id));
        return h('li', { className: 'dsa-row' },
          h('input', { type: 'checkbox', 'aria-label': `${t.session}: ${row.title}`, checked: picked,
            onChange: () => onPick(row.id), disabled: disabled || !select }),
          h('div', { className: 'dsa-rowText' },
            h('div', { className: 'dsa-rowTitle' }, highlight(row.title, query)),
            h('p', { className: 'dsa-note' }, [row.workspace,
              Number.isFinite(row.updatedAt) ? new Date(row.updatedAt).toLocaleString(locale()) : null,
              row.missing ? t.missing : null, row.active ? t.active : null].filter(Boolean).join(' · ')),
            snippet && h('p', { className: 'dsa-snippet' }, highlight(snippet, query))),
          h('div', { className: 'dsa-actions' },
            btn(t.preview, () => showPreview(row, query, row.missing || (row.archived && !permitted) ? undefined : open), { disabled: disabled || row.missing }),
            row.archived && !row.missing && btn(t.restoreOpen, () => Promise.resolve().then(open).catch(e => ctx.contextMenus.notify(messageOf(e))), { disabled: disabled || !permitted }),
            !row.archived && btn(t.open, open, { disabled }),
            btn(row.archived ? t.restore : t.archive, () => act([row], row.archived ? 'restore' : 'archive'), { disabled: disabled || !permitted || (!row.archived && row.active) })));
      }
      function Config({ view } = {}) {
        const t = useText();
        const saved = useStore(settings);
        const [entryLocation, setEntry] = useState(saved.entryLocation);
        const [days, setDays] = useState(String(saved.defaultIdleDays));
        const [status, setStatus] = useState(null);
        const [saving, setSaving] = useState(false);
        useEffect(() => { setEntry(saved.entryLocation); setDays(String(saved.defaultIdleDays)); }, [saved]);
        if (view === 'summary') return null;
        return h('form', { className: 'dsa-config', onSubmit: async event => {
          event.preventDefault(); setSaving(true); setStatus(null);
          try {
            const result = await api('settings', { settings: { entryLocation, defaultIdleDays: Number(days) } });
            settings.set(result.settings);
            setStatus({ text: t.saved });
          } catch (err) { setStatus({ error: true, text: messageOf(err) }); }
          finally { setSaving(false); }
        } },
        field(t.placement, h('select', { value: entryLocation, onChange: e => setEntry(e.currentTarget.value) }, [
          option('both', t.both), option('sidebar', t.sidebarOnly), option('settings', t.settingsOnly),
        ])),
        field(t.defaultDays, h('input', { type: 'number', required: true, min: 1, max: 36500, value: days, onChange: e => setDays(e.currentTarget.value) })),
        h('button', { type: 'submit', disabled: saving }, saving ? t.pending : t.save),
        status && h('span', { role: status.error ? 'alert' : 'status', className: 'dsa-note' }, status.text));
      }

      function Manager({ useSessions, useWorkspaces, useSessionStatus = noStatus, useSessionAccess, useMobile, close: closeSettings, main }) {
        const t = useText();
        const sessionState = useSessions(same);
        const workspaceState = useWorkspaces(same);
        const statuses = useSessionStatus(same) ?? empty;
        const mobile = useMobile();
        const saving = useStore(busy);
        const caps = useStore(capabilities);
        const prefs = useStore(settings);
        const revision = useStore(revisions);
        const [archived, setArchived] = useState(true);
        const [query, setQuery] = useState('');
        const [full, setFull] = useState(false);
        const [workspace, setWorkspace] = useState('*');
        const [from, setFrom] = useState('');
        const [to, setTo] = useState('');
        const [sort, setSort] = useState('recent');
        const [selected, setSelected] = useState(new Set());
        const [limit, setLimit] = useState(PAGE);
        const [feedback, setFeedback] = useState(null);
        const [days, setDays] = useState(null);
        const [undo, setUndo] = useState([]);
        const [idlePreview, setIdlePreview] = useState(false);
        const [search, setSearch] = useState(null);
        const dayValue = days ?? String(prefs.defaultIdleDays);
        const dayNumber = Number(dayValue);
        const validDays = Number.isInteger(dayNumber) && dayNumber >= 1 && dayNumber <= 36500;
        const datesValid = !from || !to || from <= to;
        const fromTime = from ? new Date(`${from}T00:00:00`).getTime() : -Infinity;
        const toDate = to ? new Date(`${to}T00:00:00`) : null;
        const toTime = toDate ? toDate.setDate(toDate.getDate() + 1) : Infinity;
        const needle = query.trim();
        const normalized = needle.toLowerCase();
        const ready = workspaceState.phase === 'ready' && sessionState.phase === 'ready';
        const listError = workspaceState.error;
        const allRows = ready ? composeRows(sessionState, workspaceState, statuses, archived, t) : [];
        const base = datesValid ? allRows.filter(row => (workspace === '*' || workspace === row.workspaceId) &&
          ((!from && !to) || (row.updatedAt >= fromTime && row.updatedAt < toTime))) : [];
        const candidateIds = JSON.stringify(base.filter(row => !row.missing && !row.title.toLowerCase().includes(normalized)).map(row => row.id));
        const searchKey = JSON.stringify([revision, archived, needle, candidateIds]);
        useEffect(() => {
          if (!ready || !full || !needle || !datesValid) return;
          const ctrl = new AbortController();
          const ids = JSON.parse(candidateIds);
          const timer = setTimeout(async () => {
            const hits = new Map();
            let failures = 0;
            setSearch({ key: searchKey, hits, failures, done: 0, total: ids.length });
            for (let start = 0; start < ids.length && !ctrl.signal.aborted; start += BATCH) {
              const sessionIds = ids.slice(start, start + BATCH);
              try {
                const data = await api('search', { sessionIds, query: needle }, ctrl.signal);
                for (const item of data.items) hits.set(item.sessionId, item.snippet);
                failures += data.failures.length;
              } catch { failures += sessionIds.length; }
              if (!ctrl.signal.aborted) setSearch({ key: searchKey, hits: new Map(hits), failures, done: start + sessionIds.length, total: ids.length });
            }
          }, 250);
          return () => { clearTimeout(timer); ctrl.abort(); };
        }, [ready, full, needle, datesValid, candidateIds, searchKey]);
        const matches = full && needle && search?.key === searchKey ? search : null;
        const numberTime = row => Number.isFinite(row.updatedAt) ? row.updatedAt : 0;
        const rows = base.filter(row => !needle || row.title.toLowerCase().includes(normalized) || matches?.hits.has(row.id));
        rows.sort((a, b) => (sort === 'alphabetical' ? a.title.localeCompare(b.title, locale()) :
          sort === 'early' ? numberTime(a) - numberTime(b) : numberTime(b) - numberTime(a)) || a.id.localeCompare(b.id));
        const visible = rows.slice(0, limit);
        const eligible = row => (!row.active || row.archived) && allow(row.id, row.archived ? 'workspace/unarchiveSession' : 'workspace/archiveSession');
        const picked = rows.filter(row => selected.has(row.id) && eligible(row));
        const idle = validDays && !archived ? rows.filter(row => eligible(row) && row.updatedAt <= Date.now() - dayNumber * DAY) : [];

        function resetSelection() { setSelected(new Set()); setLimit(PAGE); setIdlePreview(false); }
        function filter(set) { return e => { set(e.currentTarget.value); resetSelection(); }; }
        function toggle(id) { setSelected(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; }); }
        async function act(target, kind) {
          setFeedback(null);
          try {
            if (kind === 'delete') {
              const result = await removeSessions(target);
              report(result, setFeedback);
              if (result) setSelected(s => new Set([...s].filter(id => !result.done.includes(id))));
              return;
            }
            const archiving = kind === 'archive' || kind === 'idle';
            if (kind !== 'undo' && !await ask({ title: withCount(archiving ? t.confirmArchive : t.confirmRestore, target.length), note: archiving ? t.busySessions : null, rows: target })) return;
            const result = await exclusive(() => changeArchive(target.map(r => r.id), archiving));
            report(result, setFeedback);
            setSelected(s => new Set([...s].filter(id => !result.done.includes(id))));
            if (kind === 'idle') { setUndo(result.done); setIdlePreview(false); }
            if (kind === 'undo') setUndo(ids => ids.filter(id => !result.done.includes(id)));
          } catch (err) { setFeedback({ done: 0, failures: [{ message: messageOf(err) }] }); }
        }

        return h('section', { className: `dsa-page${main ? ' dsa-main' : ''}`, 'aria-label': t.title }, h('div', { className: 'dsa-wrap' },
          h('div', { className: 'dsa-head' },
            main && mobile && btn(icon(18, 'menu'), () => ctx.layout.toggleSidebar(), { 'aria-label': t.sidebar }),
            icon(22), h('h1', null, t.title),
            btn(t.refresh, () => refreshSessions().then(changed, err => setFeedback({ done: 0, failures: [{ message: messageOf(err) }] })), { disabled: saving })),
          h('p', { className: 'dsa-note' }, t.intro),
          !main && h(Config),
          h('div', { className: 'dsa-tabs', role: 'group', 'aria-label': t.session },
            btn(t.archived, () => { setArchived(true); resetSelection(); }, { disabled: saving, 'aria-pressed': archived }),
            btn(t.current, () => { setArchived(false); resetSelection(); }, { disabled: saving, 'aria-pressed': !archived })),
          h('div', { className: 'dsa-actions' },
            h('input', { className: 'dsa-search', type: 'search', maxLength: 200, placeholder: t.search, 'aria-label': t.search, value: query, onChange: filter(setQuery) }),
            h('label', { className: 'dsa-check' }, h('input', { type: 'checkbox', checked: full, onChange: e => { setFull(e.currentTarget.checked); resetSelection(); } }), t.content)),
          h('div', { className: 'dsa-filters' },
            field(t.workspace, h('select', { value: workspace, onChange: filter(setWorkspace) },
              [option('*', t.all), option('', t.ungrouped), ...(workspaceState.items ?? []).map(w => option(workspaceId(w), w.title || w.path))])),
            field(t.from, h('input', { type: 'date', value: from, onChange: filter(setFrom) })),
            field(t.to, h('input', { type: 'date', value: to, onChange: filter(setTo) })),
            field(t.sort, h('select', { value: sort, onChange: filter(setSort) }, [option('recent', t.recent), option('early', t.early), option('alphabetical', t.alphabetical)])),
            btn(t.reset, () => { setQuery(''); setFull(false); setWorkspace('*'); setFrom(''); setTo(''); setSort('recent'); resetSelection(); })),
          !datesValid && h('p', { role: 'alert', className: 'dsa-note' }, t.dateError),
          matches && (matches.done < matches.total || matches.failures > 0) && h('p', { role: 'status', className: 'dsa-note' },
            format(t.searchProgress, matches), ' · ', format(t.searchFailures, { count: matches.failures })),
          !archived && h('details', { className: 'dsa-tools' }, h('summary', null, t.idle),
            h('p', { className: 'dsa-note' }, t.idleHint),
            h('div', { className: 'dsa-actions' }, field(t.idleDays, h('input', { type: 'number', min: 1, max: 36500, value: dayValue,
              onChange: e => { setDays(e.currentTarget.value); setIdlePreview(false); } })),
            btn(t.idlePreview, () => setIdlePreview(true), { disabled: saving || !ready || !validDays }),
            undo.length > 0 && btn(t.undo, () => act(undo.map(id => ({ id })), 'undo'), { disabled: saving })),
            idlePreview && h('div', { className: 'dsa-actions' }, h('span', { className: 'dsa-note' }, withCount(t.idleCandidates, idle.length)),
              btn(t.archive, () => act(idle, 'idle'), { disabled: saving || !idle.length }))),
          h(Diagnostic, { t, disabled: saving, feedback: r => report(r, setFeedback), canClean: caps.cleanOrphans === true }),
          feedback && h('div', { role: 'status', className: 'dsa-note' }, format(t.outcome, { done: feedback.done, failed: feedback.failures.length }),
            feedback.failures.length > 0 && h('ul', { className: 'dsa-results' }, feedback.failures.map((item, i) =>
              h('li', { key: i }, `${item.sessionId ?? item.id ?? ''} ${item.message}`))),
            feedback.warnings?.length > 0 && h('details', null, h('summary', null, t.warnings),
              h('ul', { className: 'dsa-results' }, feedback.warnings.map((item, i) => h('li', { key: i }, `${item.sessionId}: ${item.message}`))))),
          ready && h('div', { className: 'dsa-actions' },
            btn(t.selectPage, () => setSelected(prev => new Set([...prev, ...visible.filter(eligible).map(r => r.id)])), { disabled: saving || !visible.some(eligible) }),
            btn(t.clear, () => setSelected(new Set()), { disabled: saving || !picked.length }),
            btn(archived ? t.restore : t.archive, () => act(picked, archived ? 'restore' : 'archive'), { disabled: saving || !picked.length }),
            archived && caps.delete === true && btn(t.delete, () => act(picked.filter(r => !r.active && !r.missing), 'delete'), { disabled: saving || !picked.some(r => !r.active && !r.missing), className: 'dsa-danger' })),
          h('p', { className: 'dsa-note', role: 'status' }, !ready ? (listError ? `${t.loadFailed}: ${messageOf(listError)}` : t.loading) : format(t.count, { shown: visible.length, total: rows.length, selected: picked.length })),
          ready && (!rows.length ? h('div', { className: 'dsa-empty' }, t.noRows) :
            h('ul', { className: 'dsa-list' }, visible.map(row => h(Row, { key: row.id, row, t, disabled: saving, select: eligible(row), picked: selected.has(row.id),
              onPick: toggle, act, query: needle, snippet: matches?.hits.get(row.id), closeSettings, useSessionAccess })))),
          visible.length < rows.length && btn(t.more, () => setLimit(limit + PAGE))));
      }

      ctx.effect(() => {
        const style = document.createElement('style');
        style.textContent = css;
        document.head.appendChild(style);
        api('health', undefined, requests.signal).then(data => capabilities.set(data.capabilities ?? {}), () => {});
        api('settings', undefined, requests.signal).then(data => settings.set(data.settings), () => {});
        return () => { requests.abort(); close(false); style.remove(); };
      }, `${ID}: lifecycle`);
      const navigationIcon = ({ size = 18 } = {}) => icon(size);
      const label = () => text().title;
      register('main', { key: ID }, props => h(Manager, { ...props, main: true }));
      function optionalEntry(name, identity, component, visible) {
        ctx.slots.inject(name, () => {
          let dispose;
          const sync = () => {
            const active = visible(settings.getSnapshot().entryLocation);
            if (active && !dispose) dispose = ctx.slots.register({ name, ...identity }, component);
            else if (!active && dispose) { dispose(); dispose = undefined; }
          };
          sync();
          const off = settings.subscribe(sync);
          return () => { off(); dispose?.(); };
        });
      }
      optionalEntry('sidebar.panellist', { id: ID, order: 21, label }, navigationIcon, loc => loc !== 'settings');
      optionalEntry('settings.section', { id: ID, order: 40, label }, Manager, loc => loc !== 'sidebar');
      register('settings.section.icon', { id: ID }, navigationIcon);
      register('plugins.bundle.config', { key: ID }, Config);
      register('shell.overlay', { id: ID }, Modal);
      for (const key of ['archive', 'preview', 'delete']) register('contextMenu.icon', { key: `${ID}.${key}` }, () => icon(16, key));

      const source = name => ctx.get(name)?.list;
      const workspaceSource = () => source('workspaces');
      const sessionSource = () => source('sessions');
      const archivedIds = () => new Set(workspaceSource()?.getSnapshot().archivedSessionIds);
      const menuIcon = key => ({ key: `${ID}.${key}` });
      ctx.effect(() => ctx.contextMenus.register({
        id: `${ID}.session`, target: 'session', order: 510,
        observe: () => [workspaceSource(), sessionSource(), ctx.locale, capabilities].filter(Boolean),
        resolve({ sessionId, displayTitle }) {
          const t = text();
          const list = sessionSource()?.getSnapshot();
          const summary = list && Object.hasOwn(list.byId, sessionId) ? list.byId[sessionId] : undefined;
          if (!sessionId || !summary || summary.blank || hidden(summary, sessionId)) return [];
          const archived = archivedIds().has(sessionId);
          const row = { id: sessionId, title: displayTitle || rowTitle(summary, t), archived };
          const actions = [{ id: 'preview', label: t.menuPreview, icon: menuIcon('preview'), failureLabel: t.notify,
            run: () => showPreview(row, '', archived ? (allow(sessionId, 'workspace/unarchiveSession') ? () => restoreAndOpen(row) : undefined) : () => ctx.uiWorkspace.openSession(sessionId)) }];
          if (archived && allow(sessionId, 'workspace/unarchiveSession') && capabilities.getSnapshot().delete === true) actions.push({ id: 'delete', label: t.menuDelete,
            icon: menuIcon('delete'), danger: true, failureLabel: t.notify, run: async () => notify(await removeSessions([row])) });
          return actions;
        },
      }), `${ID}: session menu`);
      ctx.effect(() => ctx.contextMenus.register({
        id: `${ID}.workspace`, target: 'workspace', order: 250,
        observe: () => [workspaceSource(), sessionSource(), ctx.locale].filter(Boolean),
        resolve({ workspaceId: id }) {
          const wsState = workspaceSource()?.getSnapshot(), list = sessionSource()?.getSnapshot();
          if (!id || wsState?.phase !== 'ready' || list?.phase !== 'ready') return [];
          const t = text();
          const rows = composeRows(list, wsState, ctx.get('uiSession.sessionStatus')?.getSnapshot() ?? empty, false, t)
            .filter(row => row.workspaceId === id && !row.active && allow(row.id, 'workspace/archiveSession'));
          if (!rows.length) return [];
          return [{ id: 'archive-workspace', label: t.archiveWorkspace, icon: menuIcon('archive'), failureLabel: t.notify, async run() {
            if (!await ask({ title: withCount(t.confirmArchive, rows.length), note: t.busySessions, rows })) return;
            notify(await exclusive(() => changeArchive(rows.map(row => row.id), true)));
          } }];
        },
      }), `${ID}: workspace menu`);
    }

    return { name: ID, inject: ['slots', 'locale', 'layout', 'uiWorkspace', 'contextMenus'], apply };
  },
});