/**
 * Trigger a file download in the browser.
 * Works for CSV, JSON, and any text-based content type.
 */
export function downloadFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Get the absolute path to a script in the scripts/ directory.
 * Uses dynamic string concat (not path.join) to prevent Next.js Turbopack
 * from statically tracing the path and trying to bundle runtime scripts.
 */
export function getScriptPath(name: string): string {
  const base = process.cwd()
  return base + "/scripts/" + name
}

/** A count for people to read. Unknown is a dash, never 0. */
export function count(n: number | null | undefined): string {
  return n === null || n === undefined ? "—" : n.toLocaleString();
}

/** "1 person", "3 people" */
export function people(n: number): string {
  return `${n.toLocaleString()} ${n === 1 ? "person" : "people"}`;
}

export function scoreColor(score: number): string {
  return score >= 60 ? "#ef4444" : score >= 30 ? "#eab308" : "#22c55e";
}

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function duration(minutes: number): string {
  if (minutes < 60) return `about ${Math.max(1, Math.round(minutes))} min`;
  const hours = Math.round(minutes / 30) / 2;
  return `about ${hours} hour${hours === 1 ? "" : "s"}`;
}
