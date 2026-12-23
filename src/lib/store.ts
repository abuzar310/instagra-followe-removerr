import { v4 as uuid } from "uuid";
import type { DailyPlan } from "./daily.ts";
import { type RawRow, cleanUsername, readRow } from "./import-data.ts";
import { DEFAULT_RULES, withScore } from "./scoring.ts";
import type { AiAnalysis, DashboardStats, Follower, ImportBatch, Removal, ReviewFilters, Rule, WhitelistEntry } from "./types.ts";

export { scoreFollower } from "./scoring.ts";

const FOLLOWERS_KEY = "ifr_followers";
const RULES_KEY = "ifr_rules";
const BATCHES_KEY = "ifr_batches";
const WHITELIST_KEY = "ifr_whitelist";
const CLEANUP_UNDO_KEY = "ifr_cleanup_undo_ids";
const DAILY_KEY = "ifr_daily";

// ── Storage ──
// Values are parsed once and kept in memory, so pages with thousands of rows stay
// quick. `version` goes up on every change so React knows when to redraw.

const cache = new Map<string, unknown>();
const listeners = new Set<() => void>();
let version = 0;

function changed() {
  version++;
  for (const listener of listeners) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getVersion = () => version;

if (typeof window !== "undefined") {
  // Another tab changed something: forget our copy.
  window.addEventListener?.("storage", (e) => {
    if (e.key === null) cache.clear();
    else cache.delete(e.key);
    changed();
  });
}

function read<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  if (cache.has(key)) return cache.get(key) as T;
  let value = fallback;
  try {
    const raw = localStorage.getItem(key);
    if (raw) value = JSON.parse(raw) ?? fallback;
  } catch {}
  cache.set(key, value);
  return value;
}

function write<T>(key: string, value: T) {
  if (typeof window === "undefined") return;
  localStorage.setItem(key, JSON.stringify(value));
  cache.set(key, value);
  changed();
}

/** Browsers give each site about 5 MB. Photo links are the bulk of it, and they expire anyway. */
function writeFollowers(list: Follower[]) {
  try {
    write(FOLLOWERS_KEY, list);
  } catch {
    try {
      write(FOLLOWERS_KEY, list.map((f) => (f.profile_pic_url ? { ...f, profile_pic_url: "" } : f)));
    } catch {
      throw new Error("Your browser's storage is full. Download a backup, clear old data, then try again.");
    }
  }
}

// ── Followers ──

/** Older versions saved unknown counts as 0 and had no `detail`. */
function upgrade(f: Follower): Follower {
  if (f.detail) return f;
  const blank = !f.following_count && !f.followers_count && !f.posts_count && !f.biography;
  return {
    ...f,
    detail: blank ? "basic" : "full",
    followers_count: blank ? null : f.followers_count,
    following_count: f.following_count || null,
    posts_count: blank ? null : f.posts_count,
  };
}

export function getFollowers(): Follower[] {
  const list = read<Follower[]>(FOLLOWERS_KEY, EMPTY_FOLLOWERS);
  if (!list.some((f) => !f.detail)) return list;
  // Rebuild in memory only: reading must not write. The next save stores it.
  const rules = getRules();
  const upgraded = list.map((f) => (f.detail ? f : withScore(upgrade(f), rules)));
  cache.set(FOLLOWERS_KEY, upgraded);
  return upgraded;
}
const EMPTY_FOLLOWERS: Follower[] = [];

/** Still follows you, as far as we know. */
export function isActive(f: Follower): boolean {
  return f.cross_check_status !== "unfollowed" && f.removal?.status !== "removed" && f.removal?.status !== "gone";
}

export function getAccountsToRemove(list: Follower[] = getFollowers()): Follower[] {
  return list.filter((f) => f.approved === true && isActive(f));
}

export function updateFollowers(ids: Iterable<string>, patch: Partial<Follower>): Follower[] {
  const wanted = new Set(ids);
  const list = getFollowers().map((f) => (wanted.has(f.id) ? { ...f, ...patch } : f));
  writeFollowers(list);
  return list;
}

export function updateFollower(id: string, patch: Partial<Follower>): Follower[] {
  return updateFollowers([id], patch);
}

export function deleteFollowers(ids: string[]): Follower[] {
  const gone = new Set(ids);
  const list = getFollowers().filter((f) => !gone.has(f.id));
  writeFollowers(list);
  return list;
}

// ── Decisions ──

export function markForRemoval(ids: string[]) {
  removeFromWhitelist(ids);
  updateFollowers(ids, { reviewed: true, approved: true });
}

export function markKeep(ids: string[]) {
  const wanted = new Set(ids);
  addToWhitelist(getFollowers().filter((f) => wanted.has(f.id)));
  updateFollowers(ids, { reviewed: true, approved: false });
}

export function clearDecision(ids: string[]) {
  removeFromWhitelist(ids);
  updateFollowers(ids, { reviewed: false, approved: null });
}

/** People bulk cleanup must never touch, whatever their score. */
export function isProtected(f: Follower): boolean {
  return f.you_follow === true || f.is_verified || f.approved === false || isWhitelisted(f);
}

/** Nobody has decided about them yet, and nothing protects them. */
function isOpen(f: Follower): boolean {
  return f.approved === null && isActive(f) && !isProtected(f);
}

/** How sure the AI must be before its answer counts for bulk choices. */
export const AI_SURE = 70;
const aiSays = (f: Follower, verdict: AiAnalysis["verdict"]) => f.ai_analysis?.verdict === verdict && f.ai_analysis.confidence >= AI_SURE;

/** The AI is fairly sure a real person is behind them, so the score alone doesn't pick them. */
export const aiSaysReal = (f: Follower) => aiSays(f, "real");

export function getCleanupCandidates(threshold: number, list: Follower[] = getFollowers()): Follower[] {
  return list.filter((f) => f.suspicion_score >= threshold && isOpen(f) && !aiSaysReal(f));
}

/** Undecided people the AI is fairly sure are fake. */
export function getAiFakes(list: Follower[] = getFollowers()): Follower[] {
  return list.filter((f) => isOpen(f) && aiSays(f, "bot"));
}

/** Undecided people the AI hasn't judged yet, or judged before their profile was scanned. Most suspicious first. */
export function getAiQueue(list: Follower[] = getFollowers()): Follower[] {
  return list
    .filter((f) => isOpen(f) && (!f.ai_analysis || f.ai_analysis.verdict === "unknown" || (f.detail === "full" && f.ai_analysis.detail !== "full")))
    .sort((a, b) => b.suspicion_score - a.suspicion_score);
}

export function saveAiAnswers(answers: Map<string, AiAnalysis>) {
  if (!answers.size) return;
  writeFollowers(getFollowers().map((f) => (answers.has(f.id) ? { ...f, ai_analysis: answers.get(f.id) } : f)));
}

export function countAboveScore(threshold: number): number {
  return getCleanupCandidates(threshold).length;
}

/** Chooses many people at once, remembering them so it can be undone. */
function approveAll(list: Follower[]): { count: number; ids: string[] } {
  const ids = list.map((f) => f.id);
  if (ids.length) {
    updateFollowers(ids, { reviewed: true, approved: true });
    write(CLEANUP_UNDO_KEY, ids);
  }
  return { count: ids.length, ids };
}

/** Marks everyone at or above the score for removal. Returns their ids for undo. */
export const approveAboveScore = (threshold: number) => approveAll(getCleanupCandidates(threshold));

export const approveAiFakes = () => approveAll(getAiFakes());

export function revertApprovals(ids: string[]): number {
  const undo = new Set(ids);
  const affected = getFollowers().filter((f) => undo.has(f.id) && f.approved === true && isActive(f)).map((f) => f.id);
  updateFollowers(affected, { reviewed: false, approved: null });
  write(CLEANUP_UNDO_KEY, []);
  return affected.length;
}

export function getLastCleanupUndoIds(): string[] {
  return read<string[]>(CLEANUP_UNDO_KEY, []);
}

// ── Daily clean-up ──

export const getDaily = () => read<DailyPlan | null>(DAILY_KEY, null);
export const saveDaily = (plan: DailyPlan | null) => write(DAILY_KEY, plan);

// ── Scoring ──

export function scoreAll(rules: Rule[] = getRules()): Follower[] {
  const scored = getFollowers().map((f) => withScore(f, rules));
  writeFollowers(scored);
  return scored;
}

// ── Import ──

export interface ImportResult {
  count: number;
  updated: number;
  batchId: string;
  skippedWhitelisted: number;
  invalid: number;
}

const DETAIL_ORDER = { name: 0, basic: 1, full: 2 } as const;

/** Adds new people and refreshes ones already saved. Decisions, notes and scans are kept. */
export function importFollowers(raw: RawRow[], filename: string, seenAt?: string): ImportResult {
  const rules = getRules();
  const now = new Date().toISOString();
  const seen_at = seenAt ?? now;
  const batchId = uuid();
  const list = [...getFollowers()];
  const byId = new Map(list.map((f, i) => [f.id, i]));
  const byName = new Map(list.map((f, i) => [f.username.toLowerCase(), i]));
  const whitelist = getWhitelist();
  const keptIds = new Set(whitelist.map((w) => w.id));
  const keptNames = new Set(whitelist.map((w) => w.username.toLowerCase()));

  const added: Follower[] = [];
  const seen = new Set<string>();
  let updated = 0, skippedWhitelisted = 0, invalid = 0;

  for (const source of raw) {
    const row = readRow(source);
    if (!row) { invalid++; continue; }
    if (seen.has(row.username)) continue;
    seen.add(row.username);

    const { pk, username, detail, fields } = row;
    const extra = {
      ...(row.you_follow !== undefined ? { you_follow: row.you_follow } : {}),
      ...(row.followed_at !== undefined ? { followed_at: row.followed_at } : {}),
    };
    const at = (pk ? byId.get(pk) : undefined) ?? byName.get(username);
    if (at !== undefined) {
      const old = list[at];
      // A thinner source never erases what a richer one already told us.
      const known = detail === "full" ? fields
        : detail === "basic" ? {
            full_name: fields.full_name, is_private: fields.is_private, is_verified: fields.is_verified,
            has_profile_pic: fields.has_profile_pic, profile_pic_url: fields.profile_pic_url,
          }
        : {};
      list[at] = withScore({
        ...old, ...known, ...extra, username,
        id: pk || old.id,
        detail: DETAIL_ORDER[detail] > DETAIL_ORDER[old.detail] ? detail : old.detail,
        seen_at: old.seen_at && old.seen_at > seen_at ? old.seen_at : seen_at,
        // They're in a list newer than their removal, so they follow you again.
        ...(isActive(old) || seen_at < (old.removal?.at ?? old.cross_checked_at ?? "") ? {} : { removal: undefined, cross_check_status: undefined, reviewed: false, approved: null }),
      }, rules);
      updated++;
      continue;
    }
    if ((pk && keptIds.has(pk)) || keptNames.has(username)) { skippedWhitelisted++; continue; }
    added.push(withScore({
      id: pk || uuid(), username, ...fields, detail, ...extra, seen_at,
      suspicion_score: 0, suspicion_reasons: [], reviewed: false, approved: null, notes: "",
      created_at: now, import_batch: batchId,
    }, rules));
  }

  writeFollowers([...added, ...list]);
  write<ImportBatch[]>(BATCHES_KEY, [{ id: batchId, filename, count: added.length, created_at: now }, ...getBatches()].slice(0, 50));
  return { count: added.length, updated, batchId, skippedWhitelisted, invalid };
}

/** Save what a profile scan found. */
export function applyScans(scans: { username: string; profile?: RawRow; missing?: boolean }[]): number {
  if (!scans.length) return 0;
  const rules = getRules();
  const found = new Map(scans.map((s) => [s.username, s]));
  let updated = 0;
  const list = getFollowers().map((f) => {
    const scan = found.get(f.username.toLowerCase());
    if (!scan) return f;
    updated++;
    if (scan.missing) return { ...f, missing: true };
    const row = readRow(scan.profile ?? {});
    if (!row) return f;
    // A scan is always a full look, even when everything it found is empty.
    const { email, phone, account_age_days, profile_pic_url, ...fields } = row.fields;
    return withScore({
      ...f, ...fields, id: row.pk || f.id, detail: "full", missing: undefined,
      followers_count: fields.followers_count ?? toNumber(scan.profile?.followers_count),
      posts_count: fields.posts_count ?? toNumber(scan.profile?.posts_count),
      profile_pic_url: profile_pic_url || f.profile_pic_url,
      email: email ?? f.email, phone: phone ?? f.phone, account_age_days: account_age_days ?? f.account_age_days,
    }, rules);
  });
  writeFollowers(list);
  return updated;
}
const toNumber = (v: unknown) => (typeof v === "number" ? v : null);

/** People worth scanning next: not scanned yet, most suspicious first. */
export function getScanQueue(list: Follower[] = getFollowers()): Follower[] {
  return list
    .filter((f) => f.detail !== "full" && !f.missing && f.approved !== false && f.you_follow !== true && isActive(f))
    .sort((a, b) => b.suspicion_score - a.suspicion_score);
}

export function applyRemovals(results: { username: string; status: Removal["status"]; at?: string; error?: string }[]): number {
  if (!results.length) return 0;
  const now = new Date().toISOString();
  const found = new Map(results.map((r) => [r.username.toLowerCase(), r]));
  let updated = 0;
  const list = getFollowers().map((f) => {
    const r = found.get(f.username.toLowerCase());
    if (!r) return f;
    const at = r.at ?? now;
    // Old news: they were seen following you after this happened.
    if (f.seen_at && f.seen_at > at) return f;
    if (f.removal?.status === r.status && f.removal.at >= at) return f;
    updated++;
    return { ...f, removal: { status: r.status, at, ...(r.error ? { error: r.error } : {}) } };
  });
  if (updated) writeFollowers(list);
  return updated;
}

export function clearAll() {
  for (const key of [FOLLOWERS_KEY, BATCHES_KEY, CLEANUP_UNDO_KEY, DAILY_KEY]) {
    localStorage.removeItem(key);
    cache.delete(key);
  }
  changed();
}

// ── Rules ──

export function getRules(): Rule[] {
  return read<Rule[]>(RULES_KEY, DEFAULT_RULES);
}

export function saveRules(rules: Rule[]) {
  write(RULES_KEY, rules);
  scoreAll(rules);
}

export function resetRules() {
  saveRules(DEFAULT_RULES);
}

export function getBatches(): ImportBatch[] {
  return read<ImportBatch[]>(BATCHES_KEY, EMPTY_BATCHES);
}
const EMPTY_BATCHES: ImportBatch[] = [];

// ── Filters ──

export function getDefaultFilters(): ReviewFilters {
  return { search: "", sortField: "suspicion_score", sortOrder: "desc", minScore: 0, maxScore: 100, decision: "undecided" };
}

export function applyFilters(list: Follower[], filters: ReviewFilters): Follower[] {
  const q = filters.search.trim().replace(/^@/, "").toLowerCase();
  const matches = (f: Follower) => {
    if (q && !f.username.toLowerCase().includes(q) && !f.full_name.toLowerCase().includes(q)) return false;
    if (f.suspicion_score < filters.minScore || f.suspicion_score > filters.maxScore) return false;
    const active = isActive(f);
    switch (filters.decision) {
      case "undecided": return active && f.approved === null;
      case "remove": return active && f.approved === true;
      case "keep": return active && f.approved === false;
      case "removed": return !active;
      default: return active;
    }
  };

  const dir = filters.sortOrder === "asc" ? 1 : -1;
  const field = filters.sortField;
  return list.filter(matches).sort((a, b) => {
    if (field === "username" || field === "created_at") return a[field].localeCompare(b[field]) * dir;
    const x = a[field], y = b[field];
    // Unknown counts always go last, whichever way you sort.
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return (x - y) * dir || a.username.localeCompare(b.username);
  });
}

// ── Dashboard ──

export function getDashboardStats(all: Follower[]): DashboardStats {
  const list = all.filter(isActive);
  const count = (test: (f: Follower) => boolean) => list.filter(test).length;
  return {
    total: list.length,
    reviewed: count((f) => f.approved !== null),
    flagged: count((f) => f.suspicion_score >= 30),
    highRisk: count((f) => f.suspicion_score >= 60),
    avgScore: list.length ? Math.round(list.reduce((s, f) => s + f.suspicion_score, 0) / list.length) : 0,
    privateCount: count((f) => f.is_private),
    verifiedCount: count((f) => f.is_verified),
    zeroPosts: count((f) => f.posts_count === 0),
    noProfilePic: count((f) => f.detail !== "name" && !f.has_profile_pic),
    scanned: count((f) => f.detail === "full"),
    removed: all.filter((f) => f.removal?.status === "removed").length,
    friends: count((f) => f.you_follow === true),
  };
}

// ── Export ──

export function exportCSV(rows: Follower[]) {
  const headers = ["username", "full_name", "suspicion_score", "suspicion_reasons", "approved", "notes", "followers_count", "following_count", "posts_count", "is_private", "is_verified", "you_follow", "biography"] as const;
  const cell = (value: unknown) => {
    let text = Array.isArray(value) ? value.join("; ") : String(value ?? "");
    // Names and bios are written by strangers. Stop spreadsheets running them as formulas.
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return [headers.join(","), ...rows.map((f) => headers.map((h) => cell(f[h])).join(","))].join("\r\n");
}

export function exportJSON(rows: Follower[]) {
  return JSON.stringify(rows, null, 2);
}

// ── Whitelist: people you decided to keep ──

export function getWhitelist(): WhitelistEntry[] {
  return read<WhitelistEntry[]>(WHITELIST_KEY, EMPTY_WHITELIST);
}
const EMPTY_WHITELIST: WhitelistEntry[] = [];

export function isWhitelisted(f: { id: string; username: string }): boolean {
  const name = f.username.toLowerCase();
  return getWhitelist().some((w) => w.id === f.id || w.username.toLowerCase() === name);
}

export function addToWhitelist(entries: { id: string; username: string; full_name?: string; profile_pic_url?: string }[]): WhitelistEntry[] {
  const list = [...getWhitelist()];
  const existing = new Set(list.map((w) => w.id));
  const now = new Date().toISOString();
  for (const e of entries) {
    if (existing.has(e.id)) continue;
    existing.add(e.id);
    list.push({ id: e.id, username: e.username, full_name: e.full_name || "", profile_pic_url: e.profile_pic_url, added_at: now });
  }
  write(WHITELIST_KEY, list);
  return list;
}

/** Also matches by username, because an id can change from a placeholder to the real one. */
export function removeFromWhitelist(ids: string[]): WhitelistEntry[] {
  const current = getWhitelist();
  if (!current.length) return current;
  const wanted = new Set(ids);
  const names = new Set(getFollowers().filter((f) => wanted.has(f.id)).map((f) => f.username.toLowerCase()));
  const list = current.filter((w) => !wanted.has(w.id) && !names.has(w.username.toLowerCase()));
  if (list.length !== current.length) write(WHITELIST_KEY, list);
  return list;
}

export function clearWhitelist(): void {
  write(WHITELIST_KEY, []);
}

// ── Backup & restore ──

export interface AppBackup {
  version: 1;
  exportedAt: string;
  followers: Follower[];
  rules: Rule[];
  batches: ImportBatch[];
  whitelist: WhitelistEntry[];
}

export function exportBackup(): AppBackup {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    followers: getFollowers(),
    rules: getRules(),
    batches: getBatches(),
    whitelist: getWhitelist(),
  };
}

/** Replaces ALL current data. */
export function importBackup(backup: AppBackup) {
  if (!Array.isArray(backup?.followers)) throw new Error("This doesn't look like a backup file.");
  const rules = Array.isArray(backup.rules) && backup.rules.length ? backup.rules : DEFAULT_RULES;
  write(RULES_KEY, rules);
  write(BATCHES_KEY, backup.batches || []);
  write(WHITELIST_KEY, backup.whitelist || []);
  writeFollowers(backup.followers.filter((f) => f && cleanUsername(f.username)).map(upgrade));
  scoreAll(rules);
  return {
    followers: getFollowers().length,
    rules: rules.length,
    batches: getBatches().length,
    whitelist: getWhitelist().length,
  };
}

// ── Cross-check ──

export function batchUpdateCrossCheck(results: { username: string; status: "verified" | "unfollowed" | "error" }[], at = new Date().toISOString()): number {
  if (!results.length) return 0;
  const found = new Map(results.map((r) => [r.username.toLowerCase(), r.status]));
  let updated = 0;
  const list = getFollowers().map((f) => {
    const status = found.get(f.username.toLowerCase());
    if (!status) return f;
    updated++;
    return { ...f, cross_check_status: status, cross_checked_at: at, ...(status === "verified" ? { seen_at: at, removal: undefined } : {}) };
  });
  writeFollowers(list);
  return updated;
}

export function clearCrossCheckStatus(): void {
  writeFollowers(getFollowers().map((f) => ({ ...f, cross_check_status: undefined, cross_checked_at: undefined })));
}
