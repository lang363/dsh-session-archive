// Adapted from dsh-archive-manager; see NOTICE for attribution.
import { isDeepStrictEqual } from "node:util";

const CORDIS_ORIGINAL = Symbol.for("cordis.original");
const MAX_LOG_BYTES = 64 * 1024 * 1024;
export const MAX_BATCH = 20;

export function getService(ctx, key) {
  const value = typeof ctx?.get === "function" ? ctx.get(key) : ctx?.[key];
  return value && typeof value === "object" ? value[CORDIS_ORIGINAL] ?? value : value;
}

export function errorMessage(error) {
  return String(error?.message ?? error);
}

export function asRecord(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("参数必须为对象");
  }
  return value;
}

export function validateSessionId(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 1024 || /[\u0000-\u001F\u007F]/.test(value)) {
    throw new TypeError("会话 ID 无效");
  }
  return value;
}

function validateIds(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_BATCH) {
    throw new TypeError(`每次须明确指定 1～${MAX_BATCH} 个会话 ID`);
  }
  return [...new Set(value.map(validateSessionId))];
}

export function validateConfirmedIds(input) {
  const body = asRecord(input);
  if (body.confirm !== true || Object.keys(body).some((key) => key !== "sessionIds" && key !== "confirm")) {
    throw new TypeError("仅接受明确确认的会话 ID 列表（confirm: true）");
  }
  return validateIds(body.sessionIds);
}

function validateQuery(value, required = false) {
  if (typeof value !== "string" || value.length > 200 || (required && !value.trim())) {
    throw new TypeError("关键词须为 1～200 个字符");
  }
  return value.trim();
}

export function isRootSession(header, id = header?.id) {
  return header?.id === id && typeof id === "string" && !id.startsWith("im:") && header.origin === undefined;
}

export function sliceWholeCharacters(text, start, end) {
  const splitsPair = (index) => index > 0 && /[\uD800-\uDBFF]/.test(text[index - 1]) && /[\uDC00-\uDFFF]/.test(text[index] ?? "");
  return text.slice(start + Number(splitsPair(start)), end - Number(splitsPair(end)));
}

export function findTextRange(text, query) {
  const needle = query.trim().toLowerCase();
  if (!needle) return null;
  const position = text.toLowerCase().indexOf(needle);
  if (position === -1) return null;
  let original = 0;
  let folded = 0;
  let start;
  for (const character of text) {
    const next = folded + character.toLowerCase().length;
    if (start === undefined && next > position) start = original;
    original += character.length;
    if (next >= position + needle.length) return { start: start ?? original, end: original };
    folded = next;
  }
  return null;
}

export function extractConversation(events) {
  const messages = [];
  for (const event of events) {
    if (event?.type !== "user/message" && event?.type !== "assistant/message") continue;
    const role = event.type === "user/message" ? "user" : "assistant";
    const message = role === "user" ? event.data : event.data?.message;
    if (role === "user" && message?.source?.kind !== "user") continue;
    const content = message?.content;
    const text = typeof content === "string" ? content : Array.isArray(content)
      ? content.filter((block) => block?.type === "text" && typeof block.text === "string").map((block) => block.text).join("\n")
      : "";
    if (Number.isSafeInteger(event.seq) && event.seq >= 0 && text.trim()) messages.push({ seq: event.seq, role, text });
  }
  return messages;
}

export function findContentMatch(messages, query) {
  for (const message of messages) {
    const match = findTextRange(message.text, query);
    if (!match) continue;
    const start = Math.max(0, match.start - 70);
    return {
      seq: message.seq,
      snippet: (start ? "…" : "") + sliceWholeCharacters(message.text, start, start + 300) + (message.text.length > start + 300 ? "…" : ""),
    };
  }
  return null;
}

export function previewConversation(messages, query = "") {
  const hit = query ? messages.findIndex((row) => findTextRange(row.text, query)) : -1;
  const start = hit >= 0 ? Math.max(0, hit - 2) : Math.max(0, messages.length - 8);
  return {
    hasEarlier: start > 0,
    hasLater: start + 8 < messages.length,
    messages: messages.slice(start, start + 8).map((row) => {
      const match = findTextRange(row.text, query)?.start ?? -1;
      const offset = match >= 2000 ? Math.max(0, match - 300) : 0;
      return { ...row, text: sliceWholeCharacters(row.text, offset, offset + 2000), truncated: offset > 0 || row.text.length > 2000 };
    }),
  };
}

function assertSmall(snapshot) {
  if (snapshot.sizeBytes > MAX_LOG_BYTES) {
    throw Object.assign(new Error("日志超过此页面的处理上限，请打开完整会话查看"), { status: 413 });
  }
}

async function readStoredSource(ctx, sessionId, snapshot, signal) {
  assertSmall(snapshot);
  const persistence = getService(ctx, "sessionPersistence");
  const handle = await persistence.open(sessionId, "read", { signal });
  try {
    if (!isRootSession(handle.header, sessionId)) throw new Error("会话不属于普通工作区会话");
    const { events } = await handle.read(0, undefined, { signal });
    return { meta: handle.header, inheritedEventCount: handle.inheritedEventCount ?? 0, events };
  } finally {
    await handle.close();
  }
}

async function readConversation(ctx, sessionId, signal) {
  const live = getService(ctx, "sessions")?.get(sessionId);
  if (live !== undefined && isRootSession(live.header, sessionId)) return extractConversation(live.snapshotEvents());
  const persistence = getService(ctx, "sessionPersistence");
  const snapshot = live === undefined ? await persistence?.stat(sessionId, { signal }) : undefined;
  if (!snapshot || !isRootSession(snapshot.header, sessionId)) {
    throw Object.assign(new Error("会话不存在或不可在此页面读取，请刷新列表"), { status: 404 });
  }
  return extractConversation((await readStoredSource(ctx, sessionId, snapshot, signal)).events);
}

export async function searchSessionContent(ctx, input, signal) {
  const body = asRecord(input);
  const sessionIds = validateIds(body.sessionIds);
  const query = validateQuery(body.query, true);
  const items = [];
  const failures = [];
  for (const sessionId of sessionIds) {
    signal?.throwIfAborted();
    try {
      const match = findContentMatch(await readConversation(ctx, sessionId, signal), query);
      if (match) items.push({ sessionId, ...match });
    } catch (error) {
      failures.push({ sessionId, message: error.status ? errorMessage(error) : "无法读取会话日志，请打开完整会话查看" });
    }
  }
  return { items, failures };
}

export async function previewSession(ctx, input, signal) {
  const body = asRecord(input);
  const sessionId = validateSessionId(body.sessionId);
  const query = validateQuery(body.query ?? "");
  return { sessionId, ...previewConversation(await readConversation(ctx, sessionId, signal), query) };
}

export function sessionIsLive(ctx, id) {
  const sessions = getService(ctx, "sessions");
  const agents = getService(ctx, "agents");
  return sessions?.get?.(id) != null || agents?.get?.(id) != null;
}

export async function sessionHasActivity(ctx, id) {
  if (sessionIsLive(ctx, id)) return true;
  if (typeof ctx.waterfall !== "function") return true;
  const activity = await ctx.waterfall("workspace/session-activity", { sessionId: id }, () => Promise.resolve([]));
  return !Array.isArray(activity) || activity.length > 0 || sessionIsLive(ctx, id);
}

function cacheIdentity(snapshot) {
  const header = snapshot.header;
  return JSON.stringify([snapshot.revision, header.version, header.createdAt, header.cwd ?? null, header.isSeeded]);
}

function hasTitleCache(cache, header) {
  return Object.hasOwn(cache.cachedSnapshot(header)?.values ?? {}, "title");
}

export async function confirmColdCacheWrite(cache, source, { attempts = 100, wait = () => new Promise((resolve) => setTimeout(resolve, 20)) } = {}) {
  const expected = cache.coldSnapshot(source.meta, source.inheritedEventCount, source.events);
  for (let i = 0; i < attempts; i++) {
    if (isDeepStrictEqual(cache.cachedSnapshot(source.meta), expected)) return;
    await wait();
  }
  throw new Error("未能确认官方投影缓存已写入");
}

export async function diagnoseSessionCaches(ctx, _input, signal) {
  const persistence = getService(ctx, "sessionPersistence");
  const cache = getService(ctx, "sessionProjectionCache");
  if (!persistence?.list || !cache?.cachedSnapshot) return { count: 0, items: [], supported: false };
  const items = [];
  for (const snapshot of await persistence.list({ signal })) {
    signal?.throwIfAborted();
    const header = snapshot.header;
    if (isRootSession(header) && !sessionIsLive(ctx, header.id) && !hasTitleCache(cache, header)) {
      const identity = cacheIdentity(snapshot);
      if (identity.length <= 4096) items.push({ sessionId: header.id, identity });
    }
  }
  return { count: items.length, items, supported: true };
}

export async function rebuildSessionCaches(ctx, input, signal) {
  const body = asRecord(input);
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > MAX_BATCH) {
    throw new TypeError(`每次重建须明确指定 1～${MAX_BATCH} 个会话`);
  }
  const candidates = new Map(body.items.map((value) => {
    const { sessionId, identity } = asRecord(value);
    if (typeof identity !== "string" || !identity || identity.length > 4096) throw new TypeError("缓存校验标识无效");
    return [validateSessionId(sessionId), identity];
  }));
  const persistence = getService(ctx, "sessionPersistence");
  const cache = getService(ctx, "sessionProjectionCache");
  if (!persistence?.stat || !cache?.coldSnapshot) throw Object.assign(new Error("官方投影缓存服务不可用"), { status: 501 });
  const result = { rebuiltSessionIds: [], skippedSessionIds: [], failures: [] };
  for (const [sessionId, identity] of candidates) {
    signal?.throwIfAborted();
    let stage = "lookup";
    try {
      const current = async () => {
        const snapshot = await persistence.stat(sessionId, { signal });
        return snapshot && isRootSession(snapshot.header, sessionId) && cacheIdentity(snapshot) === identity
          && !hasTitleCache(cache, snapshot.header) && !(await sessionHasActivity(ctx, sessionId)) ? snapshot : undefined;
      };
      const snapshot = await current();
      if (!snapshot) { result.skippedSessionIds.push(sessionId); continue; }
      stage = "read";
      const source = await readStoredSource(ctx, sessionId, snapshot, signal);
      if (!await current()) { result.skippedSessionIds.push(sessionId); continue; }
      stage = "save";
      signal?.throwIfAborted();
      await confirmColdCacheWrite(cache, source);
      result.rebuiltSessionIds.push(sessionId);
    } catch (error) {
      result.failures.push({ sessionId, stage, message: errorMessage(error).slice(0, 500) });
    }
  }
  return result;
}
