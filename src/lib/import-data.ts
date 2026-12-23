/** Turns any follower file we know about into plain rows. No browser or storage code here. */

import type { DetailLevel } from "./types.ts";

export type RawRow = Record<string, unknown>;

const USERNAME = /^[a-z0-9._]{1,30}$/;

export function cleanUsername(value: unknown): string {
  const name = String(value ?? "").trim().replace(/^@/, "").toLowerCase();
  return USERNAME.test(name) ? name : "";
}

function usernameFromUrl(value: unknown): string {
  const m = String(value ?? "").match(/instagram\.com\/(?:_u\/)?([^/?#"]+)/i);
  return m ? cleanUsername(m[1]) : "";
}

/** One entry of followers_1.json from Instagram's "Download your information". */
function fromOfficialExport(item: RawRow): RawRow | null {
  const link = (item.string_list_data as RawRow[] | undefined)?.[0];
  const username = cleanUsername(link?.value) || usernameFromUrl(link?.href) || cleanUsername(item.title);
  if (!username) return null;
  const seconds = Number(link?.timestamp);
  return { username, followed_at: seconds > 0 ? new Date(seconds * 1000).toISOString() : null };
}

export function parseFollowerJson(data: unknown): RawRow[] {
  let list: unknown = data;
  let following = new Set<string>();
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const obj = data as RawRow;
    if (Array.isArray(obj.relationships_following) && !obj.followers) {
      throw new Error("This is the list of people you follow. Please choose followers_1.json instead.");
    }
    list = obj.followers ?? obj.relationships_followers ?? obj.users ?? obj.accounts ?? obj.data;
    if (Array.isArray(obj.following)) {
      following = new Set(obj.following.map((f) => cleanUsername((f as RawRow)?.username)).filter(Boolean));
    }
  }
  if (!Array.isArray(list)) throw new Error("No follower list found in this file.");
  const rows: RawRow[] = [];
  for (const item of list) {
    if (typeof item === "string") {
      const username = cleanUsername(item);
      if (username) rows.push({ username });
    } else if (item && typeof item === "object") {
      const row = item as RawRow;
      if (Array.isArray(row.string_list_data)) {
        const parsed = fromOfficialExport(row);
        if (parsed) rows.push(parsed);
      } else if (following.size) {
        rows.push({ ...row, you_follow: following.has(cleanUsername(row.username)) });
      } else rows.push(row);
    }
  }
  if (!rows.length) throw new Error("No followers found in this file.");
  return rows;
}

/** followers_1.html, which is what Instagram's export gives you unless you pick JSON. */
export function parseFollowerHtml(html: string): RawRow[] {
  const names = [...html.matchAll(/href="(https?:\/\/(?:www\.)?instagram\.com\/[^"]+)"/gi)]
    .map((m) => usernameFromUrl(m[1]))
    .filter(Boolean);
  const unique = [...new Set(names)];
  if (!unique.length) throw new Error("No followers found in this page. Choose followers_1.html from your Instagram export.");
  return unique.map((username) => ({ username }));
}

const has = (v: unknown) => v !== undefined && v !== null && v !== "";

function first(row: RawRow, keys: string[]): unknown {
  return keys.map((k) => row[k]).find(has);
}

/** "1,234", "12.5K" and 1234 all work. Anything unclear is null, not 0. */
export function toCount(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? Math.round(value) : null;
  const m = String(value ?? "").trim().replace(/,/g, "").match(/^(\d+(?:\.\d+)?)\s*([kmb])?$/i);
  if (!m) return null;
  const scale = { k: 1e3, m: 1e6, b: 1e9 }[(m[2] || "").toLowerCase()] ?? 1;
  return Math.round(parseFloat(m[1]) * scale);
}

const toBool = (v: unknown) => v === true || /^(true|yes|1)$/i.test(String(v ?? "").trim());

export interface ParsedRow {
  pk: string;
  username: string;
  detail: DetailLevel;
  fields: {
    full_name: string;
    biography: string;
    followers_count: number | null;
    following_count: number | null;
    posts_count: number | null;
    is_private: boolean;
    is_verified: boolean;
    has_profile_pic: boolean;
    profile_pic_url: string;
    account_age_days: number | null;
    external_url: string | null;
    is_business: boolean;
    email: string | null;
    phone: string | null;
  };
  you_follow?: boolean;
  followed_at?: string | null;
}

export function readRow(row: RawRow): ParsedRow | null {
  const username = cleanUsername(first(row, ["username", "user", "handle", "Username"]));
  if (!username) return null;
  const pk = String(first(row, ["pk", "pk_id", "id"]) ?? "");

  const followers = toCount(first(row, ["followers_count", "follower_count", "followerCount", "followers"]));
  let following = toCount(first(row, ["following_count", "followingCount", "following"]));
  const posts = toCount(first(row, ["posts_count", "media_count", "mediaCount", "postCount", "posts"]));
  const bio = first(row, ["biography", "bio", "about"]);
  // They follow you, so they follow at least one account. A 0 here is a blank, not a fact.
  if (following === 0) following = null;
  const countsAreBlank = following === null && !followers && !posts && !bio;

  const picUrl = String(first(row, ["profile_pic_url", "profilePicUrl", "avatar"]) ?? "");
  const anonymous = row.has_anonymous_profile_picture;
  const picFlag = first(row, ["has_profile_pic", "has_profile_picture", "hasProfilePic"]);
  const hasPic = has(anonymous) ? !toBool(anonymous) : has(picFlag) ? toBool(picFlag) : picUrl !== "";
  const knowsBasics = ["full_name", "name", "fullName", "profile_pic_url", "profilePicUrl", "is_private", "is_verified", "has_profile_pic", "has_anonymous_profile_picture"].some((k) => k in row);

  const text = (v: unknown) => (has(v) ? String(v) : null);
  return {
    pk: /^\d+$/.test(pk) ? pk : "",
    username,
    detail: !countsAreBlank ? "full" : knowsBasics ? "basic" : "name",
    fields: {
      full_name: String(first(row, ["full_name", "name", "fullName"]) ?? ""),
      biography: String(bio ?? ""),
      followers_count: countsAreBlank ? null : followers,
      following_count: following,
      posts_count: countsAreBlank ? null : posts,
      is_private: toBool(first(row, ["is_private", "isPrivate", "private"])),
      is_verified: toBool(first(row, ["is_verified", "isVerified", "verified"])),
      has_profile_pic: hasPic,
      profile_pic_url: picUrl,
      account_age_days: toCount(first(row, ["account_age_days", "accountAgeDays"])),
      external_url: text(first(row, ["external_url", "externalUrl"])),
      is_business: toBool(first(row, ["is_business", "isBusiness", "business"])),
      email: text(row.email),
      phone: text(first(row, ["phone", "phone_number"])),
    },
    ...(typeof row.you_follow === "boolean" ? { you_follow: row.you_follow } : {}),
    ...("followed_at" in row ? { followed_at: text(row.followed_at) } : {}),
  };
}
