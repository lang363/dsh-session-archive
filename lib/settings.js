// Adapted from dsh-archive-manager; see NOTICE for attribution.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const VALID_ENTRY_LOCATIONS = new Set(["both", "sidebar", "settings"]);

export const DEFAULT_SETTINGS = Object.freeze({
  entryLocation: "both",
  defaultIdleDays: 14,
});

export function resolveDshHome() {
  const custom = process.env.DSH_HOME;
  if (typeof custom === "string" && custom.trim() !== "") {
    return custom.trim();
  }
  return join(homedir(), ".dsh");
}

export function settingsFilePath(dshHome = resolveDshHome()) {
  return join(dshHome, "dsh-session-archive", "settings.json");
}

export function normalizeIdleDays(value, fallback = DEFAULT_SETTINGS.defaultIdleDays) {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1 || num > 36500) {
    return fallback;
  }
  return num;
}

export function normalizeSettings(raw, base = DEFAULT_SETTINGS) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const fallback = base && typeof base === "object" ? base : DEFAULT_SETTINGS;
  const entryLocation = VALID_ENTRY_LOCATIONS.has(src.entryLocation)
    ? src.entryLocation
    : VALID_ENTRY_LOCATIONS.has(fallback.entryLocation)
      ? fallback.entryLocation
      : DEFAULT_SETTINGS.entryLocation;
  const defaultIdleDays = normalizeIdleDays(
    src.defaultIdleDays,
    normalizeIdleDays(fallback.defaultIdleDays, DEFAULT_SETTINGS.defaultIdleDays)
  );
  return { entryLocation, defaultIdleDays };
}

let writeQueue = Promise.resolve();
function enqueueWrite(task) {
  const next = writeQueue.then(task, task);
  writeQueue = next.then(
    () => {},
    () => {}
  );
  return next;
}

async function replaceTextFileAtomic(file, content) {
  const dir = dirname(file);
  if (!existsSync(dir)) {
    await mkdir(dir, { recursive: true });
  }
  const nonce = randomUUID();
  const tmp = `${file}.${process.pid}.${nonce}.tmp`;
  const backup = `${file}.${process.pid}.${nonce}.bak`;
  await writeFile(tmp, content, "utf8");
  try {
    await rename(tmp, file);
    return;
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (code !== "EEXIST" && code !== "EPERM" && code !== "EACCES") {
      await unlink(tmp).catch(() => {});
      throw error;
    }
  }
  await unlink(backup).catch(() => {});
  await rename(file, backup);
  try {
    await rename(tmp, file);
  } catch (error) {
    await rename(backup, file).catch(() => {});
    await unlink(tmp).catch(() => {});
    throw error;
  }
  await unlink(backup).catch(() => {});
}

export async function readSettings(file = settingsFilePath()) {
  if (!existsSync(file)) {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const raw = await readFile(file, "utf8");
    const parsed = JSON.parse(raw);
    return normalizeSettings(parsed, DEFAULT_SETTINGS);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function updateSettings(patch, options = {}) {
  const file = options.file ?? settingsFilePath();
  const reset = options.reset === true;
  return enqueueWrite(async () => {
    const current = reset ? { ...DEFAULT_SETTINGS } : await readSettings(file);
    const next = reset ? { ...DEFAULT_SETTINGS } : normalizeSettings({ ...current, ...patch }, current);
    await replaceTextFileAtomic(file, `${JSON.stringify(next, null, 2)}\n`);
    return next;
  });
}
