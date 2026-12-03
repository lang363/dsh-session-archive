import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { apply } from '../lib/index.js';
import { diagnoseSessionCaches, previewSession, rebuildSessionCaches, searchSessionContent } from '../lib/archive-ops.js';
import { cleanOrphanSubagents, deleteSessions, diagnoseDamagedLogs, diagnoseOrphanSubagents, inspectLogHeader } from '../lib/jsonl-storage.js';

function captureRoutes(services = {}) {
  const routes = new Map();
  const ctx = {
    ...services,
    webServer: { register(route) { routes.set(route.path.split('/').at(-1), route); return () => routes.delete(route.path); } },
    effect: (setup) => setup(),
    inject: (addresses, run) => { assert.deepEqual(addresses, ['webServer']); run(ctx); },
  };
  apply(ctx);
  return routes;
}

async function request(route, method, data, principal = 'owner', headers = {}) {
  const req = Object.assign(new EventEmitter(), { method, headers: { 'content-type': 'application/json', ...headers }, resume() {} });
  const res = { headers: {}, setHeader(key, value) { this.headers[key] = value; }, end(body) { this.body = JSON.parse(body); this.writableEnded = true; } };
  const peer = principal ? { principal: { kind: principal }, signal: new AbortController().signal } : undefined;
  const pending = route.handler(req, res, peer);
  if (data !== undefined) req.emit('data', Buffer.from(JSON.stringify(data)));
  req.emit('end');
  await pending;
  return res;
}

async function fixture(t) {
  const root = await mkdtemp(join(realpathSync.native(tmpdir()), 'dsa-host-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const headers = new Map(), paths = new Map(), live = new Map(), claimed = new Set(), held = new Set(), active = new Set(), torn = new Set();
  const pathFor = (id) => join(root, '_no-cwd', id, 'session.v4.jsonl');
  const add = async (id, extra = {}) => {
    const file = pathFor(id);
    const header = { id, version: 4, createdAt: 1, isSeeded: false, ...extra };
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, `${JSON.stringify(header)}\n`);
    headers.set(id, header);
    paths.set(id, file);
    return file;
  };
  class JsonlSessionPersistence {
    root = root;
    tracker = {
      claimWrite(id) { if (claimed.has(id)) throw new Error('writer claimed'); claimed.add(id); },
      releaseClaim(id) { claimed.delete(id); },
    };
    locate({ id }) { return { kind: 'jsonl', path: pathFor(id) }; }
    async stat(id) {
      if (!paths.has(id)) return;
      try { await lstat(paths.get(id)); }
      catch (error) { if (error.code === 'ENOENT') return; throw error; }
      return { header: headers.get(id), formatStatus: 'current', revision: '1', location: { kind: 'jsonl', path: paths.get(id) } };
    }
    async list() { return (await Promise.all([...headers.keys()].map((id) => this.stat(id)))).filter(Boolean); }
    async findLog(id) { return (await this.stat(id))?.location?.path; }
    async requireStoredLog(id) { return { status: 'current', revision: '1', meta: headers.get(id), recoveredTail: [], ...(torn.has(id) ? { tornTruncateTo: 1 } : {}) }; }
    async acquireLease(id, _cwd, directory) {
      assert.ok(claimed.has(id));
      if (held.has(id)) throw new Error('writer lease held');
      await writeFile(join(directory, 'session.lock'), '', { flag: 'a' });
      held.add(id);
      return { release() { held.delete(id); } };
    }
  }
  const persistence = new JsonlSessionPersistence();
  let state = { workspaceIds: ['w'], archivedSessionIds: [] };
  const table = new Map([['w', { sessionIds: [] }]]);
  table.update = (id, callback) => { const record = callback(table.get(id)); table.set(id, record); return record; };
  const registry = {
    requireState: () => state,
    setState: (next) => { state = next; },
    requireTable: () => table,
    enqueueOperation: (operation) => operation(),
    headers: new Map(),
  };
  const events = [];
  const ctx = { sessionPersistence: persistence, workspaceRegistry: registry, sessions: { get: (id) => live.get(id), list: () => [...live.values()] },
    waterfall: async (_event, { sessionId }) => active.has(sessionId) ? ['active'] : [], emit: (...params) => events.push(params) };
  const archived = (...ids) => registry.setState({ ...state, archivedSessionIds: ids });
  return { root, add, pathFor, persistence, ctx, archived, headers, paths, claimed, held, live, active, torn, table, registry, events };
}

test('all routes admit only authenticated owners; delete requires method, content-type, explicit selection and confirmation', async () => {
  const routes = captureRoutes();
  assert.ok([...routes.values()].every((route) => route.auth === 'required' && route.kind === 'exact'));
  assert.equal(routes.has('move'), false);
  assert.equal(routes.has('metadata'), false);
  assert.equal(routes.has('clean-logs'), false);
  const route = routes.get('delete');
  for (const principal of [null, 'viewer']) assert.equal((await request(route, 'POST', { confirm: true, sessionIds: ['root'] }, principal)).statusCode, 403);
  assert.equal((await request(route, 'GET')).statusCode, 405);
  assert.equal((await request(route, 'POST', {}, 'owner', { 'content-type': 'text/plain' })).statusCode, 415);
  assert.equal((await request(route, 'POST', {}, 'owner', { 'sec-fetch-site': 'cross-site' })).statusCode, 403);
  assert.equal((await request(route, 'POST', {}, 'owner', { 'content-length': '131073' })).statusCode, 413);
  assert.equal((await request(route, 'POST', { extra: 'x'.repeat(132000) })).statusCode, 413);
  for (const body of [{}, { confirm: true }, { sessionIds: ['root'] }, { scope: 'all', confirm: true, sessionIds: ['root'] }, { confirm: 'true', sessionIds: ['root'] }, { confirm: true, sessionIds: Array(21).fill('root') }]) {
    for (const endpoint of [route, routes.get('clean-orphans')]) assert.equal((await request(endpoint, 'POST', body)).statusCode, 400);
  }
  assert.deepEqual((await request(routes.get('health'), 'GET')).body.capabilities,
    { move: false, delete: false, cleanOrphans: false, diagnoseLogs: false });
});

test('deletion accepts only cold archived roots without descendants and leaves lease inode and other artifacts', async (t) => {
  const { ctx, add, archived, claimed, held, live, active, paths, registry, table, events } = await fixture(t);
  await add('ok'); await add('unarchived'); await add('live'); await add('activity'); await add('parent'); await add('child', { parentSession: 'parent', origin: 'subagent' }); await add('active-parent'); await add('busy-lease');
  live.set('live', { id: 'live', header: { id: 'live' } });
  live.set('new-child', { id: 'new-child', header: { id: 'new-child', parentSession: 'active-parent', origin: 'subagent' } });
  active.add('activity'); held.add('busy-lease');
  archived('ok', 'live', 'activity', 'parent', 'active-parent', 'busy-lease');
  table.set('w', { sessionIds: ['ok', 'unarchived', 'live'] });
  const route = captureRoutes(ctx).get('delete');
  const result = await request(route, 'POST', { confirm: true, sessionIds: ['ok', 'ok', 'unarchived', 'live', 'activity', 'parent', 'active-parent', 'busy-lease'] });
  assert.deepEqual(result.body.deletedSessionIds, ['ok']);
  assert.deepEqual(result.body.failures.map((x) => x.sessionId), ['unarchived', 'live', 'activity', 'parent', 'active-parent', 'busy-lease']);
  await assert.rejects(lstat(paths.get('ok')), { code: 'ENOENT' });
  assert.ok((await lstat(join(dirname(paths.get('ok')), 'session.lock'))).isFile());
  assert.ok((await lstat(paths.get('child'))).isFile());
  assert.equal(held.has('busy-lease'), true);
  assert.equal(claimed.size, 0);
  assert.deepEqual(registry.requireState().archivedSessionIds, ['live', 'activity', 'parent', 'active-parent', 'busy-lease']);
  assert.deepEqual(table.get('w').sessionIds, ['unarchived', 'live']);
  assert.deepEqual(events, [['api-session/removed', 'ok']]);
});

test('deletion rejects out-of-scope paths, symlinks, foreign data, unknown layouts and torn logs', async (t) => {
  const { ctx, add, archived, paths, pathFor, torn } = await fixture(t);
  const retained = await add('retained');
  const displaced = await add('displaced');
  paths.set('displaced', retained);
  const linked = await add('linked');
  await rm(linked); await symlink(retained, linked);
  const seq = await add('foreign');
  const unknown = join(dirname(seq), 'unknown.dat'); await writeFile(unknown, 'keep me');
  const older = join(dirname(await add('old')), 'session.v3.jsonl'); await writeFile(older, 'keep old history');
  const tornLog = await add('torn'); torn.add('torn');
  const aliasPath = pathFor('alias');
  await symlink(dirname(retained), dirname(aliasPath));
  paths.set('alias', aliasPath);
  ctx.sessionPersistence.stat = new Proxy(ctx.sessionPersistence.stat, {
    async apply(fn, self, [id]) { const row = await Reflect.apply(fn, self, [id]); return id === 'alias' ? { ...row, header: { id } } : row; },
  });
  archived('displaced', 'linked', 'foreign', 'old', 'torn', 'alias');
  const result = await deleteSessions(ctx, ['displaced', 'linked', 'foreign', 'old', 'torn', 'alias']);
  assert.deepEqual(result.deletedSessionIds, []);
  assert.equal(result.failures.length, 6);
  for (const filename of [retained, displaced, unknown, older, tornLog]) assert.ok((await lstat(filename)).isFile());
  assert.ok((await lstat(linked)).isSymbolicLink());
  assert.ok((await lstat(dirname(aliasPath))).isSymbolicLink());
});

test('orphan cleanup is exact and refuses a parent with any unexplained artifact', async (t) => {
  const { ctx, add, pathFor, live, paths } = await fixture(t);
  await add('orphan', { origin: 'subagent', parentSession: 'missing' });
  await add('left-other', { origin: 'subagent', parentSession: 'missing' });
  await add('not-orphan', { origin: 'subagent', parentSession: 'unparsed' });
  await mkdir(dirname(pathFor('unparsed')), { recursive: true });
  await writeFile(pathFor('unparsed'), 'broken bytes');
  await add('live-parent-child', { origin: 'subagent', parentSession: 'live-parent' });
  live.set('live-parent', { id: 'live-parent', header: { id: 'live-parent' } });
  const diagnosed = await diagnoseOrphanSubagents(ctx);
  assert.deepEqual(diagnosed.items.map((x) => x.sessionId), ['orphan', 'left-other']);
  const cleaned = await cleanOrphanSubagents(ctx, ['orphan', 'not-orphan', 'live-parent-child']);
  assert.deepEqual(cleaned.cleanedSessionIds, ['orphan']);
  assert.equal(cleaned.failures.length, 2);
  assert.ok((await lstat(paths.get('left-other'))).isFile());
  assert.equal(await readFile(pathFor('unparsed'), 'utf8'), 'broken bytes');
});

test('log diagnosis stays read-only and separates unavailable compression and non-regular artifacts', async (t) => {
  const { ctx, add } = await fixture(t);
  const broken = await add('broken'); await writeFile(broken, 'not-json\n');
  const healthy = await add('healthy');
  const unexpected = join(dirname(healthy), 'session.v9.jsonl'); await symlink(broken, unexpected);
  assert.equal((await inspectLogHeader(healthy, '_no-cwd', 'healthy')).status, 'ok');
  const zstd = join(dirname(healthy), 'session.v4.jsonl.zstd');
  if (typeof zlib.zstdCompressSync === 'function') await writeFile(zstd, zlib.zstdCompressSync(await readFile(healthy)));
  assert.equal((await inspectLogHeader(zstd, '_no-cwd', 'healthy', null)).status, 'skipped');
  const logs = await diagnoseDamagedLogs(ctx);
  assert.equal(logs.count, 1);
  assert.equal(logs.items[0].sessionSegment, 'broken');
  assert.equal(logs.skippedCount, 1);
  assert.equal(await readFile(broken, 'utf8'), 'not-json\n');
  assert.ok((await lstat(unexpected)).isSymbolicLink());
});

test('preview/search expose only user/assistant text from ordinary workspace sessions', async (t) => {
  const { ctx, add, persistence } = await fixture(t);
  await add('ordinary'); await add('side', { origin: 'side' }); await add('im:secret');
  const data = [
    { seq: 1, type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '你好世界' }] } },
    { seq: 2, type: 'assistant/message', data: { message: { content: [{ type: 'reasoning', text: 'privacy' }, { type: 'text', text: 'Response' }] } } },
    { seq: 3, type: 'user/message', data: { source: { kind: 'plugin' }, content: 'privacy' } },
    { seq: 4, type: 'tool/result', data: { source: { kind: 'tool' }, content: 'privacy' } },
  ];
  let closed = 0;
  persistence.open = async (id, mode) => {
    assert.equal(mode, 'read');
    return { header: (await persistence.stat(id)).header, read: async () => ({ events: data }), close: async () => { closed++; } };
  };
  const result = await searchSessionContent(ctx, { sessionIds: ['ordinary', 'side', 'im:secret'], query: '世界' });
  assert.deepEqual(result.items, [{ sessionId: 'ordinary', seq: 1, snippet: '你好世界' }]);
  assert.deepEqual(result.failures.map((x) => x.sessionId), ['side', 'im:secret']);
  const preview = await previewSession(ctx, { sessionId: 'ordinary' });
  assert.deepEqual(preview.messages.map((x) => x.text), ['你好世界', 'Response']);
  assert.equal(closed, 2);
});

test('projection diagnosis does not write; explicit rebuild rejects stale identity and persists through official cache', async (t) => {
  const { ctx, add, persistence } = await fixture(t);
  await add('session');
  const snapshots = new Map(); let writes = 0;
  ctx.sessionProjectionCache = {
    cachedSnapshot: ({ id }) => snapshots.get(id),
    coldSnapshot: ({ id }) => {
      writes++;
      const next = { values: { title: 'a title' } }; snapshots.set(id, next); return next;
    },
  };
  persistence.open = async (id) => ({ header: (await persistence.stat(id)).header, read: async () => ({ events: [] }), close: async () => {} });
  const diagnosis = await diagnoseSessionCaches(ctx);
  assert.equal(diagnosis.count, 1);
  assert.equal(writes, 0);
  assert.deepEqual((await rebuildSessionCaches(ctx, { items: [{ sessionId: 'session', identity: 'stale' }] })).skippedSessionIds, ['session']);
  assert.deepEqual((await rebuildSessionCaches(ctx, { items: diagnosis.items })).rebuiltSessionIds, ['session']);
  assert.equal(writes, 1);
});
