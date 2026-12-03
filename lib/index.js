// Adapted from dsh-archive-manager; see NOTICE for attribution.
import {
  diagnoseSessionCaches,
  errorMessage,
  asRecord,
  previewSession,
  rebuildSessionCaches,
  searchSessionContent,
  validateConfirmedIds,
} from "./archive-ops.js";
import {
  cleanOrphanSubagents,
  deleteSessions,
  diagnoseDamagedLogs,
  diagnoseOrphanSubagents,
  storageCapabilities,
} from "./jsonl-storage.js";
import { DEFAULT_SETTINGS, readSettings, updateSettings } from "./settings.js";

export const name = "dsh-session-archive";
const ROOT = "/api/dsh-session-archive/";
const BODY_LIMIT = 128 * 1024;

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

async function parseJsonRequest(request) {
  const contentType = request.headers["content-type"];
  if (typeof contentType !== "string" || contentType.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw httpError(415, "请求体必须使用 application/json");
  }
  const site = request.headers["sec-fetch-site"];
  if (site && site !== "same-origin" && site !== "none") {
    throw httpError(403, "拒绝跨来源请求");
  }
  const declaredLength = Number(request.headers["content-length"] ?? 0);
  if (!Number.isSafeInteger(declaredLength) || declaredLength < 0 || declaredLength > BODY_LIMIT) {
    throw httpError(413, "请求体超过大小限制");
  }
  // A data listener lets the server send a 413 without async iteration
  // destroying the request socket on an early break.
  const chunks = await new Promise((resolve, reject) => {
    const buffers = [];
    let total = 0;
    const cleanup = () => {
      request.off("data", onData);
      request.off("end", onEnd);
      request.off("error", onError);
      request.off("close", onClose);
    };
    const onData = (chunk) => {
      total += chunk.length;
      if (total > BODY_LIMIT) {
        cleanup();
        request.resume();
        reject(httpError(413, "请求体超过大小限制"));
      } else {
        buffers.push(Buffer.from(chunk));
      }
    };
    const onEnd = () => { cleanup(); resolve(buffers); };
    const onError = (error) => { cleanup(); reject(error); };
    const onClose = () => onError(httpError(400, "请求已中断"));
    request.on("data", onData);
    request.once("end", onEnd);
    request.once("error", onError);
    request.once("close", onClose);
  });
  try {
    return asRecord(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  } catch {
    throw httpError(400, "请求体必须为有效的 JSON 对象");
  }
}

const routes = {
  health: {
    GET: (ctx) => ({ plugin: name, capabilities: storageCapabilities(ctx) }),
  },
  settings: {
    GET: async () => ({ settings: await readSettings(), defaults: DEFAULT_SETTINGS }),
    POST: async (_ctx, body) => {
      const reset = body.reset === true;
      const patch = body.settings === undefined ? body : asRecord(body.settings);
      return { settings: await updateSettings(patch, { reset }), defaults: DEFAULT_SETTINGS };
    },
  },
  search: { POST: searchSessionContent },
  preview: { POST: previewSession },
  delete: { POST: (ctx, body, signal) => deleteSessions(ctx, validateConfirmedIds(body), signal) },
  "diagnose-orphans": { GET: diagnoseOrphanSubagents },
  "clean-orphans": { POST: (ctx, body, signal) => cleanOrphanSubagents(ctx, validateConfirmedIds(body), signal) },
  "diagnose-caches": { GET: diagnoseSessionCaches },
  "rebuild-caches": { POST: rebuildSessionCaches },
  "diagnose-logs": { GET: diagnoseDamagedLogs },
};

function send(response, status, payload) {
  response.statusCode = status;
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.setHeader("cache-control", "no-store");
  response.setHeader("x-content-type-options", "nosniff");
  response.end(JSON.stringify(payload));
}

// ConnectionFetchRoute omits PeerScope on this runtime. The Web transport
// authenticates Host/Origin/credentials and supplies the real request peer.
export function apply(ctx) {
  ctx.inject(["webServer"], (scope) => {
    for (const [suffix, methods] of Object.entries(routes)) {
      scope.effect(() => scope.webServer.register({
        kind: "exact",
        path: ROOT + suffix,
        auth: "required",
        async handler(request, response, peer) {
          if (peer?.principal?.kind !== "owner" || peer.signal?.aborted) {
            send(response, 403, { ok: false, error: "此操作只对已认证的宿主所有者开放" });
            return;
          }
          const method = request.method;
          const action = Object.hasOwn(methods, method) ? methods[method] : undefined;
          if (!action) {
            response.setHeader("allow", Object.keys(methods).join(", "));
            send(response, 405, { ok: false, error: "不支持此请求方法" });
            return;
          }
          try {
            const body = method === "POST" ? await parseJsonRequest(request) : undefined;
            send(response, 200, { ok: true, ...await action(scope, body, peer.signal) });
          } catch (error) {
            const status = error?.status ?? (error instanceof TypeError ? 400 : 500);
            if (status >= 500) scope.logger?.warn?.(`[${name}] ${suffix}: ${String(error)}`);
            const detail = status === 500 ? "宿主操作失败，请查看宿主日志" : errorMessage(error);
            if (!response.writableEnded) send(response, status, { ok: false, error: detail });
          }
        },
      }), `${name}: ${suffix}`);
    }
  });
}
