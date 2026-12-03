// Adapted from dsh-archive-manager; see NOTICE for attribution.
import { constants, lstatSync, readdirSync, realpathSync, unlinkSync } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import zlib from "node:zlib";
import { errorMessage, getService, isRootSession, MAX_BATCH, sessionHasActivity, sessionIsLive, validateSessionId } from "./archive-ops.js";

const LOG_NAME = /^session(?:\.v[1-9][0-9]*)?\.jsonl(?:\.zstd)?$/;
const PROJECT_NAME = /^(?:_no-cwd|--[A-Za-z0-9._~\-]+--)$/;
const SESSION_NAME = /^(?:[A-Za-z0-9._-]|~[0-9A-F]{4})+$/;
const LEASE_NAME = "session.lock";
const MAX_HEADER_BYTES = 256 * 1024;
const MAX_DELETE_BYTES = 64 * 1024 * 1024;

function unavailable(message) {
  return Object.assign(new Error(message), { status: 501 });
}

export function encodeSegment(value) {
  if (value === ".") return "~002E";
  if (value === "..") return "~002E~002E";
  return value.replace(/[^A-Za-z0-9._-]/g, (ch) => `~${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`);
}

function projectSegment(cwd) {
  if (cwd === undefined) return "_no-cwd";
  if (typeof cwd !== "string" || !isAbsolute(cwd)) throw new Error("会话工作目录无效");
  const readable = encodeSegment(cwd.replace(/[\\/:]+/g, "-")).replace(/^-+/, "") || "root";
  return `--${readable.slice(0, 251)}--`;
}

function jsonlRoot(persistence) {
  return persistence?.constructor?.name === "JsonlSessionPersistence" && typeof persistence.root === "string"
    && isAbsolute(persistence.root) ? resolve(persistence.root) : undefined;
}

function canDelete(ctx, persistence = getService(ctx, "sessionPersistence"), registry = getService(ctx, "workspaceRegistry")) {
  return Boolean(jsonlRoot(persistence) && ["list", "stat", "locate", "findLog", "requireStoredLog", "acquireLease"].every((key) => typeof persistence[key] === "function")
    && ["claimWrite", "releaseClaim"].every((key) => typeof persistence.tracker?.[key] === "function")
    && ["enqueueOperation", "requireState", "requireTable", "setState"].every((key) => typeof registry?.[key] === "function")
    && typeof getService(ctx, "sessions")?.list === "function" && typeof getService(ctx, "sessions")?.get === "function"
    && typeof ctx.waterfall === "function");
}

export function storageCapabilities(ctx) {
  const deletion = canDelete(ctx);
  return { move: false, delete: deletion, cleanOrphans: deletion, diagnoseLogs: Boolean(jsonlRoot(getService(ctx, "sessionPersistence"))) };
}

function assertCanonicalDirectory(path) {
  const stat = lstatSync(path, { bigint: true });
  if (!stat.isDirectory() || stat.isSymbolicLink() || realpathSync.native(path) !== path) {
    throw new Error("会话存储目录不是规范普通目录或含符号链接，已拒绝操作");
  }
  return stat;
}

function plainFile(path) {
  const stat = lstatSync(path, { bigint: true });
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1n) {
    throw new Error("会话目录包含非普通文件、符号链接或硬链接，已拒绝操作");
  }
  return stat;
}

function ownedFile(persistence, root, snapshot, id) {
  const { header, location } = snapshot ?? {};
  if (header?.id !== id || location?.kind !== "jsonl" || typeof location.path !== "string"
      || snapshot.formatStatus !== "current" || typeof snapshot.revision !== "string") {
    throw new Error("此会话没有可验证的当前格式 JSONL 日志");
  }
  const target = location.path;
  const logName = basename(target);
  if (!LOG_NAME.test(logName) || persistence.locate(header)?.path !== target
      || join(root, projectSegment(header.cwd), encodeSegment(id), logName) !== target) {
    throw new Error("日志路径不属于这个会话的 JSONL 存储目录");
  }
  const directory = dirname(target);
  assertCanonicalDirectory(root);
  assertCanonicalDirectory(dirname(directory));
  const dirStat = assertCanonicalDirectory(directory);
  const names = readdirSync(directory);
  if (!names.includes(logName) || names.some((name) => name !== logName && name !== LEASE_NAME)) {
    throw new Error("存在旧代日志或其他未确认归属的文件，未删除任何数据");
  }
  if (names.includes(LEASE_NAME)) plainFile(join(directory, LEASE_NAME));
  const stat = plainFile(target);
  if (stat.size <= 0n || stat.size > BigInt(MAX_DELETE_BYTES)) throw new Error("日志为空或超出安全检查大小限制");
  return { target, directory, stat, dirStat };
}

function sameFile(before, after) {
  return before.stat.dev === after.stat.dev && before.stat.ino === after.stat.ino && before.stat.size === after.stat.size
    && before.stat.mtimeNs === after.stat.mtimeNs && before.stat.ctimeNs === after.stat.ctimeNs
    && before.dirStat.dev === after.dirStat.dev && before.dirStat.ino === after.dirStat.ino;
}

async function isKnownOrphan(ctx, persistence, root, header, signal) {
  const parent = header?.parentSession;
  if (header?.origin !== "subagent" || typeof parent !== "string" || !parent || parent === header.id) return false;
  validateSessionId(parent);
  if (sessionIsLive(ctx, header.id) || sessionIsLive(ctx, parent)) return false;
  if (await persistence.findLog(parent, signal) !== undefined || await persistence.stat(parent, { signal }) !== undefined) return false;
  // A hidden, damaged, or unreadable parent must not be mistaken for absence.
  // Check each real project, refusing a symlink or an unclassified artifact for this ID.
  const segment = encodeSegment(parent);
  assertCanonicalDirectory(root);
  for (const project of await readdir(root, { withFileTypes: true })) {
    if (!PROJECT_NAME.test(project.name)) continue;
    if (!project.isDirectory() || project.isSymbolicLink()) return false;
    const dir = join(root, project.name);
    assertCanonicalDirectory(dir);
    for (const name of [segment, `${segment}.jsonl`, `${segment}.jsonl.zstd`]) {
      try {
        await lstat(join(dir, name));
        return false;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
  }
  return !sessionIsLive(ctx, parent);
}

function hasDescendant(ctx, id, storedHeaders) {
  return storedHeaders.some((header) => header?.parentSession === id)
    || getService(ctx, "sessions").list().some((session) => session.header?.parentSession === id)
    || (getService(ctx, "agents")?.list?.() ?? []).some((agent) => agent.session?.header?.parentSession === id);
}

async function refreshBookkeeping(ctx, registry, id) {
  const warnings = [];
  const note = (message, error) => {
    warnings.push({ sessionId: id, message });
    ctx.logger?.warn?.(`[dsh-session-archive] ${message}: ${String(error)}`);
  };
  try {
    const table = registry.requireTable();
    for (const workspaceId of registry.requireState().workspaceIds ?? []) {
      if (!table.get(workspaceId)?.sessionIds?.includes(id)) continue;
      const record = await table.update(workspaceId, (current) => ({
        ...current,
        sessionIds: current.sessionIds.filter((value) => value !== id),
        updatedAt: new Date().toISOString(),
      }));
      const entity = registry.entities?.get(workspaceId);
      if (entity) entity.record = record;
    }
  } catch (error) { note("日志已删除，但工作区索引未完全清理", error); }
  try {
    const state = registry.requireState();
    if (state.archivedSessionIds.includes(id)) {
      await registry.setState({ ...state, archivedSessionIds: state.archivedSessionIds.filter((value) => value !== id) });
    }
  } catch (error) { note("日志已删除，但归档索引未完全清理", error); }
  registry.headers?.delete(id);
  registry.sessionPaths?.delete(id);
  registry.invalidSessionPaths?.delete(id);
  registry.missingSessionPaths?.delete(id);
  try {
    const cache = getService(ctx, "sessionProjectionCache");
    if (typeof cache?.requireTable === "function") await cache.requireTable().delete(id);
  } catch (error) { note("日志已删除，但衍生缓存未清理", error); }
  try { ctx.emit?.("api-session/removed", id); }
  catch (error) { note("日志已删除，但通知未发出，请刷新", error); }
  return warnings;
}

async function removeOne(ctx, registry, persistence, root, id, orphan, signal) {
  if (sessionIsLive(ctx, id)) throw new Error("会话仍由宿主持有，请关闭后再试");
  if (!orphan && !registry.requireState().archivedSessionIds.includes(id)) throw new Error("只允许永久删除已归档会话");
  assertCanonicalDirectory(root);
  const snapshot = await persistence.stat(id, { signal });
  const before = ownedFile(persistence, root, snapshot, id);
  if (orphan ? !await isKnownOrphan(ctx, persistence, root, snapshot.header, signal) : !isRootSession(snapshot.header, id)) {
    throw new Error(orphan ? "无法确认此会话是孤儿子代理" : "该会话不是普通归档会话");
  }
  if (await sessionHasActivity(ctx, id)) throw new Error("会话仍有活动，请等待结束");
  // Use the JSONL backend's actual process-local writer claim and kernel lease.
  // A write-open would risk migrating legacy bytes or truncating a torn tail.
  persistence.tracker.claimWrite(id);
  let lease;
  let removed = false;
  let releaseIssue;
  try {
    lease = await persistence.acquireLease(id, snapshot.header.cwd, before.directory);
    const current = await persistence.stat(id, { signal });
    if (current?.revision !== snapshot.revision || !sameFile(before, ownedFile(persistence, root, current, id))) {
      throw new Error("日志检查期间已改变，请刷新后重试");
    }
    const data = await persistence.requireStoredLog(id, signal);
    if (data?.status !== "current" || data?.revision !== snapshot.revision || data?.meta?.id !== id
      || data.tornTruncateTo !== undefined || !Array.isArray(data.recoveredTail) || data.recoveredTail.length !== 0) {
      throw new Error("日志未通过完整性检查；请使用只读日志诊断");
    }
    const storedHeaders = (await persistence.list({ signal })).map((row) => row.header);
    if (orphan && !await isKnownOrphan(ctx, persistence, root, current.header, signal)) throw new Error("无法再确认父会话缺失");
    const after = ownedFile(persistence, root, current, id);
    if (!sameFile(before, after) || sessionIsLive(ctx, id) || hasDescendant(ctx, id, storedHeaders)
      || (orphan && sessionIsLive(ctx, current.header.parentSession))) {
      throw new Error("会话状态已改变，或仍有子会话；请先处理子会话");
    }
    signal?.throwIfAborted();
    // Single, non-recursive removal. In particular, don't unlink the POSIX
    // lease inode or touch any unknown directory, spill file, or attachment.
    unlinkSync(after.target);
    removed = true;
  } finally {
    try { await lease?.release(); }
    catch (error) { releaseIssue = error; }
    finally { persistence.tracker.releaseClaim(id); }
  }
  if (!removed) throw new Error("未删除日志");
  const warnings = await refreshBookkeeping(ctx, registry, id);
  if (releaseIssue) {
    warnings.push({ sessionId: id, message: "日志已删除，但释放写锁时发生错误" });
    ctx.logger?.warn?.(`[dsh-session-archive] JSONL lease release: ${String(releaseIssue)}`);
  }
  return warnings;
}

async function removeSessions(ctx, rawIds, orphan, signal) {
  // Retain the bound internally as well as on the HTTP edge.
  if (!Array.isArray(rawIds) || !rawIds.length || rawIds.length > MAX_BATCH) throw new TypeError("会话 ID 列表无效");
  const ids = [...new Set(rawIds.map(validateSessionId))];
  const persistence = getService(ctx, "sessionPersistence");
  const registry = getService(ctx, "workspaceRegistry");
  if (!canDelete(ctx, persistence, registry)) throw unavailable("当前持久化后端不支持安全的永久删除");
  const root = jsonlRoot(persistence);
  return registry.enqueueOperation(async () => {
    const removed = [];
    const failures = [];
    const warnings = [];
    for (const sessionId of ids) {
      if (signal?.aborted) break;
      try {
        warnings.push(...await removeOne(ctx, registry, persistence, root, sessionId, orphan, signal));
        removed.push(sessionId);
      } catch (error) {
        failures.push({ sessionId, message: errorMessage(error).slice(0, 400) });
      }
    }
    const skippedSessionIds = ids.slice(removed.length + failures.length);
    return orphan ? { cleanedSessionIds: removed, skippedSessionIds, failures, warnings }
      : { requestedSessionIds: ids, deletedSessionIds: removed, skippedSessionIds, failures, warnings };
  });
}

export const deleteSessions = (ctx, ids, signal) => removeSessions(ctx, ids, false, signal);
export const cleanOrphanSubagents = (ctx, ids, signal) => removeSessions(ctx, ids, true, signal);

export async function diagnoseOrphanSubagents(ctx, _input, signal) {
  const persistence = getService(ctx, "sessionPersistence");
  const root = jsonlRoot(persistence);
  const supported = Boolean(root && ["list", "findLog", "stat", "locate"].every((key) => typeof persistence[key] === "function"));
  const items = [];
  let totalSizeBytes = 0;
  if (!supported) return { count: 0, totalSizeBytes, items, supported };
  const snapshots = await persistence.list({ signal });
  const headers = snapshots.map((row) => row.header);
  const knownIds = new Set(headers.map((header) => header?.id));
  const parentIds = new Set(headers.map((header) => header?.parentSession));
  for (const snapshot of snapshots) {
    signal?.throwIfAborted();
    const header = snapshot.header;
    if (header?.origin !== "subagent" || knownIds.has(header.parentSession) || parentIds.has(header.id)) continue;
    try {
      if (hasDescendant(ctx, header.id, []) || !await isKnownOrphan(ctx, persistence, root, header, signal)) continue;
      const owned = ownedFile(persistence, root, snapshot, header.id);
      const sizeBytes = Number(owned.stat.size);
      totalSizeBytes += sizeBytes;
      items.push({ sessionId: header.id, parentSessionId: header.parentSession, createdAt: header.createdAt, sizeBytes });
    } catch (error) {
      ctx.logger?.warn?.(`[dsh-session-archive] skipped unverifiable orphan ${header.id}: ${String(error)}`);
    }
  }
  return { count: items.length, items, totalSizeBytes, supported };
}

// Only decode the first bounded Zstandard frame. Subsequent frames contain the
// body, and this is expressly a read-only *header* diagnosis, not a full audit.
function firstFrameLength(buf) {
  if (buf.length < 5 || buf.readUInt32LE(0) !== 0xfd2fb528) throw new Error("Zstandard 帧头无效");
  const descriptor = buf[4];
  if ((descriptor & 0x18) !== 0) throw new Error("Zstandard 帧包含保留位");
  const sizeFlag = descriptor >>> 6;
  const single = (descriptor & 0x20) !== 0;
  const checksum = (descriptor & 0x04) !== 0;
  const dict = descriptor & 3;
  let offset = 5 + (single ? 0 : 1) + (dict === 3 ? 4 : dict) + (sizeFlag === 0 ? Number(single) : 1 << sizeFlag);
  for (;;) {
    if (offset + 3 > buf.length) return undefined;
    const block = buf.readUIntLE(offset, 3);
    const type = (block >>> 1) & 3;
    if (type === 3) throw new Error("Zstandard 帧包含无效数据块");
    offset += 3 + (type === 1 ? 1 : block >>> 3);
    if (block & 1) break;
  }
  offset += checksum ? 4 : 0;
  return offset <= buf.length ? offset : undefined;
}

export async function inspectLogHeader(path, project, segment, decompress = zlib.zstdDecompressSync) {
  const compressed = path.endsWith(".zstd");
  if (compressed && typeof decompress !== "function") return { status: "skipped", reason: "此 Node 运行时不支持 Zstandard 日志诊断" };
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stats = await handle.stat();
    if (!stats.isFile() || stats.nlink !== 1) return { status: "skipped", reason: "非普通文件或存在硬链接" };
    const inspectBytes = Math.min(MAX_HEADER_BYTES, stats.size);
    if (!inspectBytes) return { status: "damaged", reason: "日志文件为空" };
    const buffer = Buffer.alloc(inspectBytes);
    let total = 0;
    while (total < inspectBytes) {
      const { bytesRead } = await handle.read(buffer, total, inspectBytes - total, total);
      if (bytesRead === 0) return { status: "skipped", reason: "日志在读取时发生变化" };
      total += bytesRead;
    }
    let data = buffer;
    if (compressed) {
      try {
        const end = firstFrameLength(buffer);
        if (end === undefined) return stats.size > buffer.length
          ? { status: "skipped", reason: "压缩日志头超出诊断上限" } : { status: "damaged", reason: "Zstandard 首帧被截断" };
        data = decompress(buffer.subarray(0, end), { maxOutputLength: MAX_HEADER_BYTES });
      } catch (error) {
        return error?.code === "ERR_BUFFER_TOO_LARGE" || error?.code === "ZSTD_error_frameParameter_windowTooLarge"
          ? { status: "skipped", reason: "压缩日志头超出诊断上限" }
          : { status: "damaged", reason: `Zstandard 首帧无法解码：${errorMessage(error)}` };
      }
    }
    const lineEnd = data.indexOf(0x0a);
    if (lineEnd < 0) return !compressed && stats.size > buffer.length
      ? { status: "skipped", reason: "日志首行超出诊断上限" } : { status: "damaged", reason: "日志首行未结束" };
    try {
      const header = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(0, lineEnd)));
      if (typeof header?.id !== "string" || !header.id || encodeSegment(header.id) !== segment || projectSegment(header.cwd) !== project) {
        return { status: "damaged", reason: "日志头部 ID 或工作目录与存储路径不一致" };
      }
    } catch { return { status: "damaged", reason: "日志首行不是有效的 UTF-8 JSONL 头部" }; }
    return { status: "ok" };
  } finally {
    await handle.close();
  }
}

export async function diagnoseDamagedLogs(ctx, _input, signal) {
  const root = jsonlRoot(getService(ctx, "sessionPersistence"));
  const items = [];
  const skipped = [];
  let totalSizeBytes = 0;
  if (!root) return { count: 0, totalSizeBytes, items, skippedCount: 0, skipped, supported: false };
  let projects;
  try {
    assertCanonicalDirectory(root);
    projects = await readdir(root, { withFileTypes: true });
  } catch (error) {
    if (error.code !== "ENOENT") skipped.push({ id: "root", reason: "无法安全读取存储根目录" });
    return { count: 0, totalSizeBytes, items, skippedCount: skipped.length, skipped, supported: true };
  }
  for (const p of projects) {
    if (!PROJECT_NAME.test(p.name) || !p.isDirectory() || p.isSymbolicLink()) continue;
    const project = join(root, p.name);
    let sessions;
    try { assertCanonicalDirectory(project); sessions = await readdir(project, { withFileTypes: true }); }
    catch { skipped.push({ id: p.name, reason: "无法安全读取项目存储目录" }); continue; }
    for (const s of sessions) {
      signal?.throwIfAborted();
      if (!SESSION_NAME.test(s.name) || !s.isDirectory() || s.isSymbolicLink()) continue;
      const sessionDir = join(project, s.name);
      let files;
      try { assertCanonicalDirectory(sessionDir); files = await readdir(sessionDir, { withFileTypes: true }); }
      catch { skipped.push({ id: `${p.name}/${s.name}`, reason: "无法安全读取会话存储目录" }); continue; }
      for (const file of files) {
        if (!LOG_NAME.test(file.name)) continue;
        const id = `${p.name}/${s.name}/${file.name}`;
        const filePath = join(sessionDir, file.name);
        try {
          assertCanonicalDirectory(sessionDir);
          const sizeBytes = Number(plainFile(filePath).size);
          const result = await inspectLogHeader(filePath, p.name, s.name);
          if (result.status === "skipped") skipped.push({ id, reason: result.reason });
          if (result.status === "damaged") {
            items.push({ id, projectDir: p.name, sessionSegment: s.name, sessionDir, filePath, reason: result.reason, sizeBytes });
            totalSizeBytes += sizeBytes;
          }
        } catch { skipped.push({ id, reason: "无法安全读取日志文件" }); }
      }
    }
  }
  return { count: items.length, totalSizeBytes, items, skippedCount: skipped.length, skipped, supported: true };
}
