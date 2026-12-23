/** What the scripts report while they run. Shared by the server and the pages. */

export type JobKind = "login" | "collect" | "scan" | "check" | "remove";

export type JobErrorKind =
  | "blocked" | "challenge" | "logged_out" | "cooldown" | "unsupported" | "network" | "not_found" | "error";

type Data =
  | { type: "start"; kind: JobKind; total: number }
  | { type: "stopping" }
  | { type: "log"; text: string }
  | { type: "progress"; phase: string; current: number; total: number | null; today?: number; maxToday?: number }
  | { type: "result"; username: string; status: "removed" | "gone" | "failed"; error?: string }
  | { type: "checks"; results: { username: string; status: "verified" | "unfollowed" }[] }
  | { type: "profile"; username: string; profile?: Record<string, unknown>; missing?: boolean }
  | { type: "done"; stopped: boolean; stoppedBy?: "user" | "limit" | "daily" | null } & Record<string, unknown>
  | { type: "error"; kind: JobErrorKind; message: string };

export type JobEvent = Data & { job: string; seq: number; at: string };
export type JobEventData = Data;
