export interface AiAnalysis {
  verdict: "real" | "bot" | "suspicious" | "unknown";
  confidence: number;
  reasoning: string;
  analyzed_at: string;
  /** How much was known about them at the time. A later scan makes it worth asking again. */
  detail?: DetailLevel;
}

/**
 * How much we actually know about a follower:
 *   name  : only the username (Instagram's own data export)
 *   basic : plus name, photo, private, verified (Instagram's follower list)
 *   full  : plus post/follower/following counts and bio (after a profile scan)
 */
export type DetailLevel = "name" | "basic" | "full";

export interface Removal {
  status: "removed" | "gone" | "failed";
  at: string;
  error?: string;
}

export interface Follower {
  id: string;
  username: string;
  full_name: string;
  biography: string;
  /** null = not known. Never store 0 for "unknown": the rules would read it as a real zero. */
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
  detail: DetailLevel;
  /** You follow them too. undefined = not checked. */
  you_follow?: boolean;
  /** When they followed you (only Instagram's own data export has this). */
  followed_at?: string | null;
  /** Last time we saw them in your follower list. */
  seen_at?: string;
  /** Profile scan found that this account no longer exists. */
  missing?: boolean;

  // computed
  suspicion_score: number;
  suspicion_reasons: string[];
  reviewed: boolean;
  /** true = remove, false = keep, null = undecided */
  approved: boolean | null;
  notes: string;
  created_at: string;
  import_batch: string;

  removal?: Removal;

  // AI analysis result (optional)
  ai_analysis?: AiAnalysis | null;

  // Cross-check: still following or not?
  cross_check_status?: "pending" | "verified" | "unfollowed" | "error";
  cross_checked_at?: string;
}

export interface Rule {
  id: string;
  name: string;
  field: RuleField;
  operator: RuleOperator;
  value: string;
  points: number;
  enabled: boolean;
  color?: string;
}

export type RuleField =
  | "following_count"
  | "followers_count"
  | "posts_count"
  | "has_profile_pic"
  | "username"
  | "full_name"
  | "biography"
  | "account_age_days"
  | "is_verified"
  | "is_private"
  | "is_business"
  | "followers_following_ratio"
  | "username_digit_count"
  | "is_default_profile_pic"
  | "is_all_digits_username"
  | "is_username_gibberish"
  | "is_bio_empty"
  | "is_full_name_empty"
  | "is_followers_zero"
  | "is_following_zero"
  | "trailing_digit_count";

export type RuleOperator = "gt" | "lt" | "eq" | "neq" | "contains" | "not_contains" | "is_true" | "is_false";

export interface ImportBatch {
  id: string;
  filename: string;
  count: number;
  created_at: string;
}

export type SortField = "suspicion_score" | "followers_count" | "following_count" | "posts_count" | "username" | "created_at";
export type SortOrder = "asc" | "desc";

export interface ReviewFilters {
  search: string;
  sortField: SortField;
  sortOrder: SortOrder;
  minScore: number;
  maxScore: number;
  /** What was decided about them. "removed" shows people who no longer follow you. */
  decision: "undecided" | "all" | "remove" | "keep" | "removed";
}

export interface WhitelistEntry {
  id: string; // Instagram id, stable across renames
  username: string;
  full_name: string;
  profile_pic_url?: string;
  added_at: string;
}

export interface DashboardStats {
  total: number;
  reviewed: number;
  flagged: number;
  highRisk: number;
  avgScore: number;
  privateCount: number;
  verifiedCount: number;
  /** Known to have no posts (only counts scanned profiles). */
  zeroPosts: number;
  noProfilePic: number;
  scanned: number;
  removed: number;
  friends: number;
}
