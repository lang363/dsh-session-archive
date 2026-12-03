const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const file = join(__dirname, '../lib/client.js');
const id = 'dsh-session-archive';
const summary = options => ({ title: 'A project', updatedAt: Date.now(), ...options });
const noOp = () => {};
const source = state => ({ getSnapshot: () => state, subscribe: () => noOp });
const nodes = function* (node) {
  if (Array.isArray(node)) { for (const child of node) yield* nodes(child); return; }
  if (!node || typeof node !== 'object') return;
  if (typeof node.type === 'function') yield* nodes(node.type(node.props ?? {}));
  else { yield node; yield* nodes(node.props?.children); }
};
const button = (view, text) => [...nodes(view)].find(x => x.type === 'button' && x.props.children.includes(text));

function load({ capabilities = {}, settings = {}, denied = [] } = {}) {
  const slots = new Map(), menus = new Map(), cleanups = [], requests = [], notices = [], archived = [], opened = [], restored = [];
  const idOf = cfg => `${cfg.name}:${cfg.id ?? cfg.key}`;
  const archivedSessionIds = ['old'];
  const workspaces = source({ items: [{ workspaceId: 'p', path: '/p', title: 'Project', sessionIds: ['a', 'current', 'running', 'waiting', 'old', 'blank', 'child'] }], archivedSessionIds, phase: 'ready' });
  const list = source({ ids: ['a', 'current', 'running', 'waiting', 'old', 'blank', 'child'], phase: 'ready', byId: {
    a: summary({ title: undefined, displayTitle: 'A title fallback', cwd: '/p' }),
    current: summary({ title: 'Current work', retainedBy: { mainView: 1 } }),
    running: summary({ title: 'Running work', running: true }),
    waiting: summary({ title: 'Waiting work' }),
    old: summary({ title: 'Archived work', cwd: '/p' }),
    blank: summary({ title: 'Never started', blank: true }),
    child: summary({ title: 'Child session', origin: 'subagent' }),
  } });
  const statuses = new Map([['waiting', { pendingInteraction: { kind: 'approval' } }]]);
  let plugin;
  const react = {
    createElement: (type, attrs, ...children) => ({ type, props: { ...attrs, children } }),
    useState: initial => [initial, noOp], useRef: () => ({ current: null }), useEffect: noOp,
    useSyncExternalStore: (_subscribe, get) => get(),
  };
  runInNewContext(readFileSync(file, 'utf8'), {
    AbortController, setTimeout, clearTimeout,
    window: { __ModuleLoader__: { load: spec => { assert.equal(spec.id, id); plugin = spec.factory(key => { assert.equal(key, 'react'); return react; }); } } },
    document: { createElement: () => ({ remove: noOp }), head: { appendChild: noOp } },
    fetch: async (url, options) => {
      const route = url.split('/').at(-1);
      requests.push({ route, options });
      const data = route === 'health' ? { capabilities } : route === 'settings' ? { settings: { entryLocation: 'both', defaultIdleDays: 14, ...settings } } :
        route === 'delete' ? { deletedSessionIds: ['old'], failures: [] } : {};
      return { ok: true, json: async () => ({ ok: true, ...data }) };
    },
  });
  const services = {
    workspaces: { list: workspaces }, sessions: { list },
    'uiSession.sessionStatus': source(statuses),
    remoteAccess: { source: (_type, id) => source(!denied.includes(id)) },
  };
  plugin.apply({
    get: key => services[key],
    slots: {
      inject: (_name, fn) => cleanups.push(fn()),
      register: (cfg, component) => { const key = idOf(cfg); slots.set(key, component); return () => slots.delete(key); },
    },
    contextMenus: { register: menu => { menus.set(menu.id, menu); return () => menus.delete(menu.id); }, notify: msg => notices.push(msg) },
    layout: { toggleSidebar: noOp }, locale: { getLocale: () => ({ active: 'zh-CN' }), subscribe: () => noOp },
    uiWorkspace: {
      archiveSession: async (...args) => { archived.push(args); },
      unarchiveSession: async id => { restored.push(id); },
      openSession: id => { opened.push(id); },
    },
    effect: fn => cleanups.push(fn()),
  });
  return {
    slots, menus, requests, archived, restored, opened, notices,
    dispose: () => cleanups.reverse().forEach(fn => fn?.()),
    settle: () => new Promise(resolve => setImmediate(resolve)),
    owner: { useSessions: cb => cb(list.getSnapshot()), useWorkspaces: cb => cb(workspaces.getSnapshot()),
      useSessionStatus: cb => cb(statuses), useSessionAccess: sid => !denied.includes(sid), useMobile: () => true },
    modal: () => slots.get(`shell.overlay:${id}`)(),
  };
}

test('registers additive sidebar, settings and main surfaces, and filters the archived list', async () => {
  const app = load({ settings: { entryLocation: 'settings' } });
  assert.ok(app.slots.has(`sidebar.panellist:${id}`));
  assert.ok(app.slots.has(`settings.section:${id}`));
  await app.settle();
  assert.ok(!app.slots.has(`sidebar.panellist:${id}`));
  const view = app.slots.get(`main:${id}`)(app.owner);
  const rendered = [...nodes(view)];
  assert.ok(rendered.some(n => n.type === 'h1' && n.props.children.includes('归档管理')));
  const rows = rendered.filter(n => n.type === 'li');
  assert.equal(rows.length, 1);
  const title = [...nodes(rows)].find(n => n.props.className === 'dsa-rowTitle');
  assert.equal(title.props.children[0], 'Archived work');
  assert.ok(!button(view, '永久删除'));
  app.dispose();
  assert.equal(app.slots.size, 0);
  assert.equal(app.menus.size, 0);
});

test('workspace action previews eligible sessions only and never force-stops activity', async () => {
  const app = load();
  const [item] = app.menus.get(`${id}.workspace`).resolve({ workspaceId: 'p' });
  assert.equal(item.label, '归档此工作区的会话');
  const run = item.run();
  assert.deepEqual(app.archived, []);
  const dialog = app.modal();
  assert.equal([...nodes(dialog)].filter(n => n.type === 'li').length, 1);
  assert.ok([...nodes(dialog)].some(n => n.type === 'li' && n.props.children[0].includes('A title fallback')));
  button(dialog, '继续').props.onClick();
  await run;
  assert.deepEqual(app.archived, [['a']]);
  assert.match(app.notices[0], /成功 1 项/);
  app.dispose();
});

test('delete appears only with host support on archived sessions and uses explicitly confirmed IDs', async () => {
  const app = load({ capabilities: { delete: true } });
  await app.settle();
  const menu = app.menus.get(`${id}.session`);
  assert.ok(!menu.resolve({ sessionId: 'a' }).some(x => x.id === 'delete'));
  assert.equal(menu.resolve({ sessionId: 'child' }).length, 0);
  const remove = menu.resolve({ sessionId: 'old' }).find(x => x.id === 'delete');
  const cancel = remove.run();
  button(app.modal(), '取消').props.onClick();
  await cancel;
  assert.ok(!app.requests.some(x => x.route === 'delete'));
  const confirmed = remove.run();
  button(app.modal(), '确认永久删除').props.onClick();
  await confirmed;
  const request = app.requests.find(x => x.route === 'delete');
  assert.equal(request.options.credentials, 'same-origin');
  assert.deepEqual(JSON.parse(request.options.body), { sessionIds: ['old'], confirm: true });
  app.dispose();
});

test('list restore-and-open restores before navigation', async () => {
  const app = load();
  const view = app.slots.get(`main:${id}`)(app.owner);
  await button(view, '恢复并打开').props.onClick();
  assert.deepEqual(app.restored, ['old']);
  assert.deepEqual(app.opened, ['old']);
  app.dispose();
});

test('no bookmark or favorite UI/storage features are registered', () => {
  const code = readFileSync(file, 'utf8');
  assert.doesNotMatch(code, /favorit|bookmark|收藏|星标/i);
  const app = load({ denied: ['a'] });
  assert.equal(app.menus.get(`${id}.workspace`).resolve({ workspaceId: 'p' }).length, 0);
  app.dispose();
});
