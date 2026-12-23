/**
 * A tiny stand-in for instagram.com, so the scripts can be tested for real (real
 * browser, real clicks, real requests) without touching anyone's account.
 * Run it by hand with:  node tests/mock-instagram.mjs
 */

import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

export const ME = { id: "1000", username: "testme" };

export function makePeople(count, { prefix = "person", startId = 5000 } = {}) {
  return Array.from({ length: count }, (_, i) => ({
    id: String(startId + i),
    username: `${prefix}${i + 1}`,
    full_name: `${prefix} ${i + 1}`,
    anonymous: false,
    followers: 200 + i,
    following: 300,
    posts: 40,
    bio: "hello",
  }));
}

export async function startMock(options = {}) {
  const state = {
    followers: makePeople(5),
    following: [],
    extraProfiles: [],
    pageSize: 50,
    listEndsAfter: null, // the list stops early, like Instagram sometimes does
    listBlocksAfter: null, // the list answers "slow down" after this many pages
    pagesServed: [],
    removeRequest: "ok", // "ok" | "missing" (404 page) | "lies" (says ok, does nothing)
    blockAfterRemovals: null,
    searchGoesQuietAfter: null, // empty results with no error, after N searches
    confirmPopup: true,
    redraws: 0, // rebuild the Followers window this many times after each search, 40 ms apart
    reusesRows: false, // the clicked row turns into someone else before the popup opens
    autoLogin: true,
    challenges: 0, // ask "confirm it's you" this many times before letting requests through
    expired: false, // the saved login no longer works until the person logs in again
    log: [], // every write, to assert exactly who was touched
    searches: 0,
    ...options,
  };

  const json = (res, status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const html = (res, body, headers = {}, status = 200) => {
    res.writeHead(status, { "content-type": "text/html; charset=utf-8", ...headers });
    res.end(`<!doctype html><title>Instagram</title><body>${body}</body>`);
  };
  const listUser = (p) => ({
    pk: Number(p.id), pk_id: p.id, username: p.username, full_name: p.full_name,
    is_private: !!p.private, is_verified: !!p.verified,
    profile_pic_url: "", has_anonymous_profile_picture: p.anonymous,
  });
  const removals = () => state.log.filter((l) => l.action === "remove").length;

  function removeFollower(id, via, res) {
    if (state.blockAfterRemovals !== null && removals() >= state.blockAfterRemovals) {
      return json(res, 400, { message: "feedback_required", spam: true, feedback_title: "Try Again Later", feedback_message: "We restrict certain activity to protect our community.", status: "fail" });
    }
    state.log.push({ action: "remove", via, id, username: state.followers.find((f) => f.id === id)?.username });
    state.followers = state.followers.filter((f) => f.id !== id);
    json(res, 200, { friendship_status: { followed_by: false }, status: "ok" });
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const path = url.pathname;
    const cookies = Object.fromEntries((req.headers.cookie || "").split(/;\s*/).filter(Boolean).map((c) => c.split("=")));
    const loggedIn = cookies.sessionid === "secret";
    await new Promise((r) => req.resume().on("end", r));

    if (path === "/mock/login") {
      state.expired = false;
      res.writeHead(200, {
        "set-cookie": ["sessionid=secret; Path=/; HttpOnly; Max-Age=9999", `ds_user_id=${ME.id}; Path=/; Max-Age=9999`, "csrftoken=tok; Path=/; Max-Age=9999"],
      });
      return res.end("ok");
    }
    if (path === "/accounts/login/") {
      return html(res, `<form><input name="username"><input name="password" type="password"></form>
        <button id="go" onclick="fetch('/mock/login').then(()=>location='/')">Log in</button>
        ${state.autoLogin ? "<script>setTimeout(()=>document.getElementById('go').click(),300)</script>" : ""}`);
    }

    if (path.startsWith("/api/v1/")) {
      if (!loggedIn || state.expired) return json(res, 401, { message: "login_required", status: "fail" });
      if (state.challenges > 0) {
        state.challenges--;
        return json(res, 400, { message: "checkpoint_required", status: "fail" });
      }
      if (!req.headers["x-ig-app-id"]) return json(res, 400, { message: "useragent mismatch", status: "fail" });
      if (req.method === "POST" && req.headers["x-csrftoken"] !== cookies.csrftoken) return json(res, 403, { message: "CSRF token missing", status: "fail" });

      const everyone = [...state.followers, ...state.following, ...state.extraProfiles];
      let m;
      if ((m = path.match(/^\/api\/v1\/users\/(\d+)\/info\/$/))) {
        if (m[1] === ME.id) return json(res, 200, { user: { pk: 1000, username: ME.username, follower_count: state.followers.length, following_count: state.following.length }, status: "ok" });
        const p = everyone.find((x) => x.id === m[1]);
        if (!p) return json(res, 404, { message: "User not found", status: "fail" });
        return json(res, 200, { user: { ...listUser(p), follower_count: p.followers, following_count: p.following, media_count: p.posts, biography: p.bio }, status: "ok" });
      }
      if (path === "/api/v1/users/web_profile_info/") {
        const p = everyone.find((x) => x.username === url.searchParams.get("username"));
        if (!p) return json(res, 404, { status: "fail" });
        return json(res, 200, { data: { user: { id: p.id, username: p.username, full_name: p.full_name, biography: p.bio, edge_followed_by: { count: p.followers }, edge_follow: { count: p.following }, edge_owner_to_timeline_media: { count: p.posts } } }, status: "ok" });
      }
      if ((m = path.match(/^\/api\/v1\/friendships\/1000\/(followers|following)\/$/))) {
        const query = url.searchParams.get("query");
        if (query) {
          state.searches++;
          if (state.searchGoesQuietAfter !== null && state.searches > state.searchGoesQuietAfter) return json(res, 200, { users: [], status: "ok" });
          const q = query.toLowerCase();
          // Like the real one: matches names too, and similar accounts come back alongside.
          const hits = state.followers.filter((p) => p.username.startsWith(q) || p.full_name.toLowerCase().startsWith(q));
          return json(res, 200, { users: hits.slice(0, 50).map(listUser), status: "ok" });
        }
        if (state.listBlocksAfter !== null && state.pagesServed.length >= state.listBlocksAfter) return json(res, 429, { message: "Please wait a few minutes before you try again.", status: "fail" });
        state.pagesServed.push(`${m[1]}:${url.searchParams.get("max_id") || 0}`);
        let list = state[m[1]];
        if (m[1] === "followers" && state.listEndsAfter !== null) list = list.slice(0, state.listEndsAfter);
        const start = Number(url.searchParams.get("max_id") || 0);
        const users = list.slice(start, start + state.pageSize).map(listUser);
        const next = start + state.pageSize < list.length ? String(start + state.pageSize) : undefined;
        return json(res, 200, { users, next_max_id: next, status: "ok" });
      }
      if ((m = path.match(/^\/api\/v1\/friendships\/remove_follower\/(\d+)\/$/)) && req.method === "POST") {
        if (state.removeRequest === "missing") return html(res, "Page not found", {}, 404);
        if (state.removeRequest === "lies") return json(res, 200, { status: "ok" });
        return removeFollower(m[1], "request", res);
      }
      if ((m = path.match(/^\/api\/v1\/friendships\/destroy\/(\d+)\/$/))) {
        state.log.push({ action: "UNFOLLOW", id: m[1] });
        return json(res, 200, { status: "ok" });
      }
      return html(res, "Page not found", {}, 404);
    }
    if (path.startsWith("/mock/ui-remove/")) return removeFollower(path.split("/").pop(), "click", res);

    if (path === `/${ME.username}/` && loggedIn) return html(res, profilePage(state));
    return html(res, loggedIn ? `<a href="/${ME.username}/">Profile</a><script>window.x={"username":"someone_else"}</script>` : `<a href="/accounts/login/">Log in</a>`);
  });

  await new Promise((r) => server.listen(options.port ?? 0, "127.0.0.1", r));
  const { port } = server.address();
  return { state, url: `http://127.0.0.1:${port}`, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}

/** The Followers window: search box, rows with Remove buttons, and a confirm popup. */
function profilePage(state) {
  return `
  <a id="open" href="/${ME.username}/followers/">${state.followers.length} followers</a>
  <div id="root"></div>
  <script>
    const api = (q) => fetch("/api/v1/friendships/1000/followers/?count=50" + (q ? "&query=" + q : ""), { headers: { "x-ig-app-id": "1" } }).then(r => r.json());
    const root = document.getElementById("root");
    async function draw(q) {
      const { users } = await api(q);
      await new Promise(r => setTimeout(r, 250));
      show(users);
      for (let i = 0; i < ${state.redraws}; i++) {
        await new Promise(r => setTimeout(r, 40));
        if (document.getElementById("rows")) show(users);
      }
    }
    function show(users) {
      const rows = document.getElementById("rows");
      rows.innerHTML = "";
      for (const u of users) {
        const row = document.createElement("div");
        row.innerHTML = '<div><a href="/' + u.username + '/"><img alt=""></a><span><a href="/' + u.username + '/">' + u.username + '</a></span></div><div><button>Remove</button></div>';
        row.querySelector("button").onclick = () => ${state.confirmPopup ? "confirmRemove(u, row)" : "0"};
        rows.append(row);
      }
    }
    function confirmRemove(u, row) {
      if (${state.reusesRows}) row.querySelectorAll("a").forEach(a => a.setAttribute("href", "/someone_else/"));
      const pop = document.createElement("div");
      pop.setAttribute("role", "dialog");
      pop.innerHTML = "<p>Remove follower?</p><button>Remove</button><button>Cancel</button>";
      const [yes, no] = pop.querySelectorAll("button");
      yes.onclick = async () => { await fetch("/mock/ui-remove/" + u.pk, { method: "POST" }); pop.remove(); row.remove(); };
      no.onclick = () => pop.remove();
      setTimeout(() => document.body.append(pop), 400);
    }
    document.getElementById("open").onclick = (e) => {
      e.preventDefault();
      root.innerHTML = '<div role="dialog"><input placeholder="Search"><div id="rows"></div></div>';
      root.querySelector("input").oninput = (ev) => draw(ev.target.value);
      draw("");
    };
    addEventListener("keydown", (e) => { if (e.key === "Escape") root.innerHTML = ""; });
  </script>`;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const bots = makePeople(30, { prefix: "xkcdbt", startId: 9000 }).map((p, i) => ({ ...p, username: `xkrtz${80000 + i * 137}`, full_name: "", anonymous: true, followers: i % 7, following: 4000 + i, posts: 0, bio: "" }));
  const real = makePeople(60, { prefix: "friend" });
  const mock = await startMock({ port: Number(process.env.PORT) || 4010, followers: [...bots, ...real], following: real.slice(0, 20), pageSize: 25 });
  console.log(`Mock Instagram on ${mock.url}`);
}
