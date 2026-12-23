import type { DetailLevel, Follower, Rule, RuleField } from "./types.ts";

/**
 * Points add up, capped at 100. 30+ is flagged, 60+ is high risk.
 *
 * Things most real people share (being private, not being verified) are left out
 * on purpose: they raise everyone's score without telling anyone apart.
 */
export const DEFAULT_RULES: Rule[] = [
  // Known as soon as the list is loaded
  { id: "no-pic", name: "No profile picture", field: "has_profile_pic", operator: "is_false", value: "", points: 20, enabled: true, color: "#06b6d4" },
  { id: "digits", name: "Many numbers in username (5+)", field: "username_digit_count", operator: "gt", value: "4", points: 15, enabled: true, color: "#a855f7" },
  { id: "all-digits", name: "Username is only numbers", field: "is_all_digits_username", operator: "is_true", value: "", points: 25, enabled: true, color: "#ef4444" },
  { id: "gibberish", name: "Gibberish username (no vowels)", field: "is_username_gibberish", operator: "is_true", value: "", points: 15, enabled: true, color: "#8b5cf6" },
  { id: "no-name", name: "No full name", field: "is_full_name_empty", operator: "is_true", value: "", points: 10, enabled: true, color: "#6b7280" },
  // Known after a profile scan
  { id: "no-posts", name: "Zero posts", field: "posts_count", operator: "eq", value: "0", points: 20, enabled: true, color: "#ef4444" },
  { id: "few-followers", name: "Few followers (<20)", field: "followers_count", operator: "lt", value: "20", points: 15, enabled: true, color: "#f97316" },
  { id: "high-following", name: "High following (>1000)", field: "following_count", operator: "gt", value: "1000", points: 15, enabled: true, color: "#eab308" },
  { id: "ratio", name: "Follows 10× more than followers", field: "followers_following_ratio", operator: "lt", value: "0.1", points: 25, enabled: true, color: "#ec4899" },
  { id: "no-bio", name: "Empty bio", field: "is_bio_empty", operator: "is_true", value: "", points: 5, enabled: true, color: "#eab308" },
];

const LEVEL: Record<DetailLevel, number> = { name: 0, basic: 1, full: 2 };

/** What we must have loaded before a rule about this field means anything. */
const NEEDS: Partial<Record<RuleField, DetailLevel>> = {
  full_name: "basic",
  is_full_name_empty: "basic",
  has_profile_pic: "basic",
  is_default_profile_pic: "basic",
  is_private: "basic",
  is_verified: "basic",
  biography: "full",
  is_bio_empty: "full",
  is_business: "full",
};

/** The value a rule looks at, or null when we don't know it. */
export function fieldValue(f: Follower, field: RuleField): number | string | boolean | null {
  const needs = NEEDS[field];
  if (needs && LEVEL[f.detail] < LEVEL[needs]) return null;
  const digits = f.username.match(/\d/g)?.length ?? 0;
  switch (field) {
    case "following_count": return f.following_count;
    case "followers_count": return f.followers_count;
    case "posts_count": return f.posts_count;
    case "account_age_days": return f.account_age_days;
    case "has_profile_pic": return f.has_profile_pic;
    case "is_default_profile_pic": return !f.has_profile_pic;
    case "username": return f.username.toLowerCase();
    case "full_name": return f.full_name.toLowerCase();
    case "biography": return f.biography.toLowerCase();
    case "is_verified": return f.is_verified;
    case "is_private": return f.is_private;
    case "is_business": return f.is_business;
    case "username_digit_count": return digits;
    case "trailing_digit_count": return f.username.match(/\d+$/)?.[0].length ?? 0;
    case "is_all_digits_username": return /^\d+$/.test(f.username);
    case "is_username_gibberish": {
      // Numbers have their own rule, so judge only the letters. y counts as a vowel.
      const letters = f.username.replace(/[^a-z]/gi, "");
      return letters.length >= 5 && !/[aeiouy]/i.test(letters);
    }
    case "is_bio_empty": return f.biography.trim() === "";
    case "is_full_name_empty": return f.full_name.trim() === "";
    case "is_followers_zero": return f.followers_count === null ? null : f.followers_count === 0;
    case "is_following_zero": return f.following_count === null ? null : f.following_count === 0;
    case "followers_following_ratio":
      return f.followers_count === null || !f.following_count ? null : f.followers_count / f.following_count;
    default: return null;
  }
}

export function ruleMatches(f: Follower, rule: Rule): boolean {
  const value = fieldValue(f, rule.field);
  if (value === null) return false; // unknown is never held against someone
  const number = parseFloat(rule.value);
  const text = rule.value.toLowerCase();
  switch (rule.operator) {
    case "gt": return typeof value === "number" && value > number;
    case "lt": return typeof value === "number" && value < number;
    case "eq": return typeof value === "number" ? value === number : String(value) === text;
    case "neq": return typeof value === "number" ? value !== number : String(value) !== text;
    case "contains": return typeof value === "string" && text !== "" && value.includes(text);
    case "not_contains": return typeof value === "string" && text !== "" && !value.includes(text);
    case "is_true": return value === true;
    case "is_false": return value === false;
  }
}

export function scoreFollower(f: Follower, rules: Rule[]): { score: number; reasons: string[] } {
  const hits = rules.filter((r) => r.enabled && ruleMatches(f, r));
  return {
    score: Math.min(100, hits.reduce((sum, r) => sum + r.points, 0)),
    reasons: hits.map((r) => r.name),
  };
}

export function withScore(f: Follower, rules: Rule[]): Follower {
  const { score, reasons } = scoreFollower(f, rules);
  return { ...f, suspicion_score: score, suspicion_reasons: reasons };
}

/** True for the first version's default set, which flagged private and unverified people. */
export function hasOldDefaultRules(rules: Rule[]): boolean {
  return rules.some((r) => r.enabled && r.field === "is_verified" && r.operator === "is_false");
}
