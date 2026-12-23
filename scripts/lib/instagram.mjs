/**
 * Talks to Instagram from inside the logged-in instagram.com page, using the same
 * requests the website makes. Cookies never leave the browser.
 */

import { BASE_URL, cleanUsername, sleep } from "./util.mjs";

const APP_ID = "936619743392459"; // instagram.com's own public web app id
const REQUEST_TIMEOUT_MS = 25_000;

// Instagram serves this one image to everyone without a profile photo.
const DEFAULT_AVATAR = "44884218_345707102882519_2446069589734326272_n";

/**
 * kind: "blocked"     Instagram says slow down (stop, do not retry quickly)
 *       "challenge"   Instagram wants the person to confirm something
 *       "logged_out"  session ended
 *       "not_found"   account or address does not exist
 *       "unsupported" answer was not what we expect (address or format changed)
 *       "network"     no answer
 */
export class IgError extends Error {
  constructor(kind, message) {
    super(message);
    this.name = "IgError";
    this.kind = kind;
  }
}

export const STOP_KINDS = new Set(["blocked", "challenge", "logged_out"]);

export function classify(status, body, isJson) {
  const text = `${body?.message ?? ""} ${body?.error_type ?? ""} ${body?.feedback_title ?? ""}`.toLowerCase();
  if (/checkpoint_required|challenge_required|consent_required/.test(text)) {
    return new IgError("challenge", "Instagram wants you to confirm it's you. Start again and finish that step in the window that opens.");
  }
  if (/login_required|not authorized|user_has_logged_out/.test(text) || status === 401) {
    // Instagram also uses 401 for "Please wait a few minutes".
    if (/wait|try again later/.test(text)) return new IgError("blocked", body.message);
    return new IgError("logged_out", "Your Instagram login has ended. Start again to log back in.");
  }
  if (
    status === 429 || body?.spam === true ||
    /feedback_required|please wait|too many|rate limit|try again later|restrict certain|temporarily blocked/.test(text)
  ) {
    return new IgError("blocked", body?.feedback_message || body?.message || "Instagram asked to slow down.");
  }
  if (status === 404) return new IgError("not_found", "Not found on Instagram.");
  if (status === 0 || status >= 500) return new IgError("network", `Instagram did not answer (${status || "no connection"}).`);
  if (!isJson) return new IgError("unsupported", "Instagram returned a web page instead of data.");
  if (status >= 400 || body?.status === "fail") {
    return new IgError("unsupported", body?.message || `Instagram returned an error (${status}).`);
  }
  return null;
}

export function normalizeUser(u) {
  const pic = u.profile_pic_url || "";
  const anonymous =
    typeof u.has_anonymous_profile_picture === "boolean"
      ? u.has_anonymous_profile_picture
      : !pic || pic.includes(DEFAULT_AVATAR);
  return {
    pk: String(u.pk_id ?? u.pk ?? u.id ?? ""),
    username: cleanUsername(u.username),
    full_name: u.full_name || "",
    profile_pic_url: pic,
    has_profile_pic: !anonymous,
    is_private: u.is_private === true,
    is_verified: u.is_verified === true,
  };
}

const numberOrNull = (...values) => values.find((v) => typeof v === "number") ?? null;

export class Instagram {
  constructor(page, userId) {
    this.page = page;
    this.userId = String(userId);
    this.username = "";
    this.known = null;
  }

  async #fetchInPage(path, method, form) {
    const run = () =>
      this.page.evaluate(
        async ({ url, method, form, appId, timeoutMs }) => {
          const abort = new AbortController();
          const timer = setTimeout(() => abort.abort(), timeoutMs);
          const csrf = (document.cookie.match(/csrftoken=([^;]+)/) || [])[1] || "";
          try {
            const res = await fetch(url, {
              method,
              credentials: "include",
              signal: abort.signal,
              headers: {
                "x-ig-app-id": appId,
                "x-csrftoken": csrf,
                "x-requested-with": "XMLHttpRequest",
                ...(method === "POST" ? { "content-type": "application/x-www-form-urlencoded" } : {}),
              },
              body: method === "POST" ? new URLSearchParams(form || {}).toString() : undefined,
            });
            return { status: res.status, text: await res.text() };
          } catch (e) {
            return { status: 0, text: String(e) };
          } finally {
            clearTimeout(timer);
          }
        },
        { url: `${BASE_URL}${path}`, method, form, appId: APP_ID, timeoutMs: REQUEST_TIMEOUT_MS },
      );
    try {
      return await run();
    } catch (err) {
      if (this.page.isClosed()) throw new IgError("network", "The browser window was closed.");
      // The page navigated while we were asking. Reads can safely ask again.
      if (method === "GET" && /context was destroyed|navigation/i.test(String(err))) {
        await this.page.waitForLoadState("domcontentloaded").catch(() => {});
        return run();
      }
      throw new IgError("network", String(err?.message || err).split("\n")[0]);
    }
  }

  async request(path, { method = "GET", form, retries = 2 } = {}) {
    for (let attempt = 0; ; attempt++) {
      const { status, text } = await this.#fetchInPage(path, method, form);
      let body = null;
      try { body = JSON.parse(text); } catch {}
      const error = classify(status, body, body !== null);
      if (!error) return body;
      // Only reads are repeated: repeating a write could do it twice.
      if (error.kind !== "network" || method !== "GET" || attempt >= retries || this.page.isClosed()) throw error;
      await sleep(3000 * (attempt + 1));
    }
  }

  /** Your own username and totals. Throws only when we must stop. */
  async me() {
    if (this.known) return this.known;
    const me = { id: this.userId, username: "", followers: null, following: null };
    try {
      const { user } = await this.request(`/api/v1/users/${this.userId}/info/`);
      me.username = cleanUsername(user?.username);
      me.followers = numberOrNull(user?.follower_count);
      me.following = numberOrNull(user?.following_count);
    } catch (err) {
      if (STOP_KINDS.has(err.kind)) throw err;
    }
    if (!me.username) {
      const data = await this.request("/api/v1/accounts/edit/web_form_data/");
      me.username = cleanUsername(data?.form_data?.username);
    }
    if (!me.username) throw new IgError("unsupported", "Could not read your username from Instagram.");
    this.username = me.username;
    this.known = me;
    return me;
  }

  /** One page of your followers or of who you follow. */
  async listPage(kind, cursor) {
    const params = new URLSearchParams({ count: "50" });
    if (cursor) params.set("max_id", cursor);
    if (kind === "followers") params.set("search_surface", "follow_list_page");
    const data = await this.request(`/api/v1/friendships/${this.userId}/${kind}/?${params}`);
    if (!Array.isArray(data.users)) throw new IgError("unsupported", "Instagram's follower list has a new format.");
    return { users: data.users.map(normalizeUser).filter((u) => u.username), next: data.next_max_id || null };
  }

  async searchFollowers(query) {
    const params = new URLSearchParams({ count: "50", query, search_surface: "follow_list_page" });
    const data = await this.request(`/api/v1/friendships/${this.userId}/followers/?${params}`);
    if (!Array.isArray(data.users)) throw new IgError("unsupported", "Instagram's follower search has a new format.");
    return data.users.map(normalizeUser).filter((u) => u.username);
  }

  /** Exact username match inside YOUR follower list, or null. */
  async findFollower(username) {
    const wanted = cleanUsername(username);
    return (await this.searchFollowers(wanted)).find((u) => u.username === wanted) || null;
  }

  /** Full profile: post, follower and following counts, bio. null = account no longer exists. */
  async profile({ pk, username }) {
    if (/^\d+$/.test(pk || "")) {
      try {
        const { user } = await this.request(`/api/v1/users/${pk}/info/`);
        // An imported id can be stale or wrong, so only trust it if the name agrees.
        if (user && (!username || cleanUsername(user.username) === cleanUsername(username))) {
          return {
            ...normalizeUser(user),
            biography: user.biography || "",
            followers_count: numberOrNull(user.follower_count),
            following_count: numberOrNull(user.following_count),
            posts_count: numberOrNull(user.media_count),
            is_business: user.is_business === true,
            external_url: user.external_url || null,
          };
        }
      } catch (err) {
        if (STOP_KINDS.has(err.kind)) throw err;
      }
    }
    try {
      const data = await this.request(`/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`);
      const user = data?.data?.user;
      if (!user) return null;
      return {
        ...normalizeUser(user),
        biography: user.biography || "",
        followers_count: numberOrNull(user.edge_followed_by?.count, user.follower_count),
        following_count: numberOrNull(user.edge_follow?.count, user.following_count),
        posts_count: numberOrNull(user.edge_owner_to_timeline_media?.count, user.media_count),
        is_business: user.is_business_account === true,
        external_url: user.external_url || null,
      };
    } catch (err) {
      if (err.kind === "not_found") return null;
      throw err;
    }
  }

  /**
   * Remove one follower by request. Note: `friendships/destroy` is the opposite
   * action (it unfollows someone YOU follow), so it must never be used here.
   * Returns true once Instagram confirms, or null if it did not say either way.
   */
  async removeByRequest(pk) {
    const data = await this.request(`/api/v1/friendships/remove_follower/${pk}/`, {
      method: "POST",
      form: { user_id: pk },
    });
    const followedBy = data?.friendship_status?.followed_by;
    return typeof followedBy === "boolean" ? !followedBy : null;
  }

  // ── The same thing by clicking, as a person would ──

  async #openFollowersDialog() {
    const search = this.page.locator('div[role="dialog"] input').first();
    if (await search.isVisible().catch(() => false)) return search;
    await this.page.goto(`${BASE_URL}/${this.username}/`, { waitUntil: "domcontentloaded", timeout: 45_000 });
    const link = this.page.locator(`a[href^="/${this.username}/followers"]`).first();
    try {
      await link.click({ timeout: 20_000 });
      await search.waitFor({ state: "visible", timeout: 20_000 });
    } catch {
      throw new IgError("unsupported", "Could not open your Followers window. Instagram's page may have changed.");
    }
    return search;
  }

  async closeDialogs() {
    for (let i = 0; i < 3; i++) {
      if (!(await this.page.locator('div[role="dialog"]').first().isVisible().catch(() => false))) return;
      await this.page.keyboard.press("Escape");
      await this.page.waitForTimeout(250);
    }
  }

  /** Clicks Remove for exactly this person. Never clicks a button it can't tie to the username. */
  async removeByClicking(username) {
    const search = await this.#openFollowersDialog();
    const answered = this.page
      .waitForResponse((r) => r.url().includes("/followers/") && r.url().includes(`query=${username}`), { timeout: 10_000 })
      .catch(() => null);
    await search.fill("");
    await search.fill(username);
    await answered;

    const list = this.page.locator('div[role="dialog"]').filter({ has: this.page.locator("input") }).first();
    const profileLink = list.locator(`a[href="/${username}/"]`).first();
    await profileLink.waitFor({ state: "attached", timeout: 10_000 }).catch(() => {
      throw new IgError("unsupported", `@${username} did not show up in the Followers window.`);
    });

    // Climb from the profile link to the first box holding a Remove button. If that
    // box also links to someone else, it's more than one row, so refuse to click.
    const findButton = (link, wanted) => {
      const isRemove = (b) => b.textContent?.trim().toLowerCase() === "remove";
      for (let box = link.parentElement; box && box.getAttribute("role") !== "dialog"; box = box.parentElement) {
        const buttons = [...box.querySelectorAll('button, [role="button"]')].filter(isRemove);
        if (buttons.length === 0) continue;
        const people = new Set(
          [...box.querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute("href").toLowerCase()),
        );
        return people.size === 1 && people.has(`/${wanted}/`) ? buttons[0] : null;
      }
      return null;
    };
    // The list redraws often. If that happens before the click lands, nothing was
    // clicked, so find this person's button again in the new list.
    let button = null;
    for (const deadline = Date.now() + 12_000; ; await this.page.waitForTimeout(150)) {
      try {
        button = (await profileLink.evaluateHandle(findButton, username, { timeout: 5000 })).asElement();
        if (button) {
          await button.click({ timeout: 5000 });
          break;
        }
      } catch (err) {
        if (!/not attached|detached/i.test(err.message) || Date.now() > deadline) throw err;
        continue;
      }
      if (Date.now() > deadline) {
        throw new IgError("unsupported", `Could not find a Remove button that belongs only to @${username}.`);
      }
    }

    const confirm = this.page
      .locator('div[role="dialog"]')
      .filter({ has: this.page.getByText("Cancel", { exact: true }) })
      .last()
      .locator('button, [role="button"]')
      .filter({ hasText: /^\s*Remove\s*$/ })
      .first();
    try {
      await confirm.waitFor({ state: "visible", timeout: 6000 });
    } catch {
      await this.closeDialogs();
      throw new IgError("unsupported", "The confirmation popup did not appear, so nothing was removed.");
    }
    // The list can redraw while the popup opens. Only confirm if that button is still theirs.
    const stillTheirs = await button.evaluate((b, wanted) => {
      for (let box = b.parentElement; box; box = box.parentElement) {
        const links = [...box.querySelectorAll('a[href^="/"]')];
        if (links.length) return links.every((a) => a.getAttribute("href").toLowerCase() === `/${wanted}/`);
      }
      return false;
    }, username);
    if (!stillTheirs) {
      await this.closeDialogs();
      throw new IgError("unsupported", "The list changed while removing, so I backed out.");
    }
    await confirm.click({ timeout: 6000 });
    await this.page.waitForTimeout(800);
  }
}
