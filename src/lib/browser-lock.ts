/**
 * Single-flight lock for Playwright operations that open the real Brave/Chrome
 * user-data directory. Concurrent auth + collect would taskkill each other.
 */

type Holder = {
  owner: string
  startedAt: number
  cancel?: () => void
}

let holder: Holder | null = null

export function tryAcquireBrowserLock(owner: string, cancel?: () => void): { ok: true } | { ok: false; owner: string } {
  if (holder) {
    return { ok: false, owner: holder.owner }
  }
  holder = { owner, startedAt: Date.now(), cancel }
  return { ok: true }
}

export function updateBrowserLockCancel(owner: string, cancel: () => void) {
  if (holder?.owner === owner) holder.cancel = cancel
}

export function releaseBrowserLock(owner: string) {
  if (holder?.owner === owner) holder = null
}

export function getBrowserLockOwner(): string | null {
  return holder?.owner ?? null
}

/** Cancel whatever holds the lock (auth browser / collect child). */
export function cancelBrowserLock(): { cancelled: boolean; owner: string | null } {
  if (!holder) return { cancelled: false, owner: null }
  const owner = holder.owner
  try { holder.cancel?.() } catch {}
  holder = null
  return { cancelled: true, owner }
}
