/** Small helpers shared by every script. No Instagram or browser code here. */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Run data (removal history, last download). Git-ignored. */
export const DATA_DIR = process.env.IFR_DATA_DIR || join(PROJECT_ROOT, ".ifr-data");

/**
 * The browser profile holds a live Instagram login, so it lives in the home
 * folder. That way zipping or sharing the project never shares the login.
 */
export const PROFILE_DIR =
  process.env.IFR_PROFILE_DIR || join(homedir(), ".instagram-follower-remover", "browser-profile");

export const BASE_URL = (process.env.IFR_BASE_URL || "https://www.instagram.com").replace(/\/+$/, "");

/** Tests set IFR_SPEED=0 so waits do not take real time. */
const SPEED = process.env.IFR_SPEED === undefined ? 1 : Number(process.env.IFR_SPEED);

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, Math.max(0, ms * SPEED)));
}

export function between(min, max) {
  return min + Math.random() * (max - min);
}

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

/** Write to a temp file, then rename, so a crash never leaves a half-written file. */
export function writeJson(file, data) {
  const dir = dirname(file);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2));
  renameSync(tmp, file);
}

/**
 * Scripts talk to the app with one JSON object per line ("@@ifr {...}"), and to
 * a person in a terminal with plain text. Both come from the same call.
 */
const MACHINE = process.argv.includes("--json");

export function emit(type, data = {}) {
  if (MACHINE) process.stdout.write(`@@ifr ${JSON.stringify({ type, ...data })}\n`);
}

export function log(text) {
  if (MACHINE) emit("log", { text });
  else console.log(`[${new Date().toLocaleTimeString()}] ${text}`);
}

/** Minimal flag parser: `--name value`, `--name=value`, `--flag`, and positionals. */
export function parseArgs(argv, { booleans = [], aliases = {} } = {}) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("-") || arg === "-") {
      positional.push(arg);
      continue;
    }
    const [rawName, inline] = arg.replace(/^--?/, "").split(/=(.*)/s);
    const name = aliases[rawName] || rawName;
    if (inline !== undefined) flags[name] = inline;
    else if (booleans.includes(name)) flags[name] = true;
    else flags[name] = argv[++i];
  }
  return { flags, positional };
}

export function cleanUsername(value) {
  return String(value ?? "").trim().replace(/^@/, "").toLowerCase();
}

/** Accepts ["name"], [{username}], {accounts:[...]}, or plain text with one name per line. */
export function readAccounts(file) {
  const raw = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  let list;
  try {
    const parsed = JSON.parse(raw);
    list = Array.isArray(parsed) ? parsed : parsed.accounts || parsed.followers || [];
  } catch {
    list = raw.split(/\r?\n/);
  }
  const seen = new Set();
  const accounts = [];
  for (const item of list) {
    const entry = typeof item === "string" ? { username: item } : item || {};
    const username = cleanUsername(entry.username);
    if (!/^[a-z0-9._]{1,30}$/.test(username) || seen.has(username)) continue;
    seen.add(username);
    accounts.push({ ...entry, username });
  }
  return accounts;
}
