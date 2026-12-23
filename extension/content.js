/* Runs on instagram.com. The popup asks, this does the work in your logged-in tab. */

if (!window.__ifrLoaded) {
  window.__ifrLoaded = true;

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const cookie = (name) => (document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]+)`)) || [])[1] || "";

  /* The popup can be closed and opened again, so what's happening is kept here. */
  const job = { kind: null, running: false, stop: false, current: 0, total: 0, removed: 0, gone: 0, counts: {}, log: [], error: "", data: null };

  function note(text, type = "info") {
    job.log = [...job.log.slice(-200), { text, type }];
    update();
  }
  function update() {
    // Fails when the popup is closed. That's fine: it asks for the status when it opens.
    chrome.runtime.sendMessage({ type: "status", job: summary() }).catch(() => {});
  }
  const summary = () => ({ ...job, data: undefined, hasData: Boolean(job.data) });

  class Limited extends Error {}

  async function ask(path, form) {
    const headers = { "x-ig-app-id": "936619743392459", "x-csrftoken": cookie("csrftoken"), "x-requested-with": "XMLHttpRequest" };
    if (form) headers["content-type"] = "application/x-www-form-urlencoded";
    const res = await fetch(`/api/v1/friendships/${path}`, { method: form ? "POST" : "GET", headers, body: form });
    const data = await res.json().catch(() => null);
    if (res.ok && data && data.status !== "fail") return data;
    throw new Limited(data?.feedback_message || data?.message || `Instagram answered ${res.status}.`);
  }

  async function pause(ms) {
    for (let left = ms; left > 0 && !job.stop; left -= 500) await wait(Math.min(500, left));
  }

  // ── Load followers and who you follow ──

  async function load(me) {
    const lists = { followers: [], following: [] };
    for (const kind of ["followers", "following"]) {
      let cursor = "";
      while (!job.stop) {
        const data = await ask(`${me}/${kind}/?count=50${cursor ? `&max_id=${encodeURIComponent(cursor)}` : ""}`);
        lists[kind].push(...(data.users || []));
        job.counts = { ...job.counts, [kind]: lists[kind].length };
        update();
        if (!data.next_max_id || data.next_max_id === cursor) break;
        cursor = data.next_max_id;
        await pause(1500 + Math.random() * 2000);
      }
    }
    // Without all of "following" we can't say who isn't a friend, so leave it out.
    if (job.stop) lists.following = [];
    job.data = { ...lists, fetchedAt: new Date().toISOString() };
  }

  // ── Remove followers ──
  // "friendships/destroy" is a different action (it unfollows people YOU follow). Never use it here.

  async function find(me, name) {
    const data = await ask(`${me}/followers/?count=50&search_surface=follow_list_page&query=${encodeURIComponent(name)}`);
    return (data.users || []).find((u) => u.username.toLowerCase() === name) || null;
  }

  async function remove(me, names, { perDay = 200, waitMs = 60_000 }) {
    const saved = (await chrome.storage.local.get("removed")).removed || {};
    const today = new Date().toDateString();
    const todo = names.filter((n) => !(n in saved));
    job.total = todo.length;
    if (names.length > todo.length) note(`${names.length - todo.length} were already done`);
    for (const name of todo) {
      if (job.stop) break;
      if (Object.values(saved).filter((d) => d === today).length >= perDay) {
        note("That's today's limit. Start again tomorrow to continue.", "warn");
        break;
      }
      const person = await find(me, name);
      if (!person) {
        job.gone++;
        job.current++;
        note(`@${name} isn't following you`);
        await pause(waitMs / 20);
        continue;
      }
      const id = String(person.pk_id || person.pk);
      await ask(`remove_follower/${id}/`, `user_id=${id}`);
      await wait(waitMs / 40);
      if (await find(me, name)) throw new Error(`Instagram said yes, but @${name} still follows you.`);
      saved[name] = today;
      await chrome.storage.local.set({ removed: saved });
      job.removed++;
      job.current++;
      note(`@${name} removed`, "success");
      if (job.current < todo.length) await pause(waitMs * (0.65 + Math.random() * 0.7));
    }
  }

  async function run(kind, work) {
    Object.assign(job, { kind, running: true, stop: false, current: 0, total: 0, removed: 0, gone: 0, counts: {}, log: [], error: "", data: null });
    update();
    try {
      await work();
    } catch (err) {
      job.error = err instanceof Limited ? `${err.message} Wait at least 24 hours before trying again.` : err.message;
    }
    job.running = false;
    update();
  }

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    const me = cookie("ds_user_id");
    if (msg.action === "status") reply({ loggedIn: Boolean(me), job: summary() });
    else if (msg.action === "data") reply(job.data);
    else if (msg.action === "stop") {
      job.stop = true;
      reply({ ok: true });
    } else if (msg.action === "load" || msg.action === "remove") {
      if (!me) return reply({ error: "Log in to Instagram first." });
      if (job.running) return reply({ error: "Already busy. Stop it first." });
      if (msg.action === "load") run("load", () => load(me));
      else run("remove", () => remove(me, msg.names, msg.options || {}));
      reply({ ok: true });
    }
  });
}
