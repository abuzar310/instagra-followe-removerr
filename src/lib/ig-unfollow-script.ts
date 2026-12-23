/**
 * A script to paste into the console on instagram.com. It removes the given people
 * from your followers, one a minute, and stops at the first sign of a limit.
 *
 * Note: Instagram's "friendships/destroy" is a different action (it unfollows people
 * YOU follow), so it must never be used here.
 */
export function generateUnfollowScript(people: { username: string }[], options: { perDay?: number; waitMs?: number } = {}): string {
  const { perDay = 200, waitMs = 60_000 } = options;
  return `(async () => {
  const NAMES = ${JSON.stringify(people.map((p) => p.username.toLowerCase()))};
  const PER_DAY = ${perDay}, WAIT = ${waitMs};
  const me = (document.cookie.match(/ds_user_id=(\\d+)/) || [])[1];
  if (!me) return console.error("Please log in on instagram.com first, then run this again.");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  async function ask(path, form) {
    const csrf = (document.cookie.match(/csrftoken=([^;]+)/) || [])[1] || "";
    const headers = { "x-ig-app-id": "936619743392459", "x-csrftoken": csrf, "x-requested-with": "XMLHttpRequest" };
    if (form) headers["content-type"] = "application/x-www-form-urlencoded";
    const res = await fetch("/api/v1/friendships/" + path, { method: form ? "POST" : "GET", headers, body: form });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || data.status === "fail") throw new Error((data && (data.feedback_message || data.message)) || "Instagram answered " + res.status);
    return data;
  }
  // Only an exact name in your own follower list counts.
  async function find(name) {
    const data = await ask(me + "/followers/?count=50&search_surface=follow_list_page&query=" + encodeURIComponent(name));
    return (data.users || []).find((u) => u.username.toLowerCase() === name) || null;
  }

  // What this browser already did, so running it again continues.
  const KEY = "ifr_console_removed";
  const done = JSON.parse(localStorage.getItem(KEY) || "{}");
  const today = new Date().toDateString();
  const removedToday = () => Object.values(done).filter((d) => d === today).length;
  const todo = NAMES.filter((n) => !(n in done));
  if (!todo.length) return console.log("Everyone on this list is already done.");
  if (!confirm("Remove " + todo.length + " followers, one a minute and at most " + PER_DAY + " a day? This can't be undone. Keep this tab open.")) return console.log("Cancelled.");

  let removed = 0, gone = 0;
  try {
    for (let i = 0; i < todo.length; i++) {
      if (removedToday() >= PER_DAY) { console.log("That's today's limit. Paste the script again tomorrow to continue."); break; }
      const name = todo[i], at = "[" + (i + 1) + "/" + todo.length + "] @" + name;
      const person = await find(name);
      if (!person) { gone++; console.log(at + " isn't following you"); await wait(WAIT / 20); continue; }
      const id = String(person.pk_id || person.pk);
      await ask("remove_follower/" + id + "/", "user_id=" + id);
      await wait(WAIT / 40);
      if (await find(name)) throw new Error("Instagram said yes, but @" + name + " still follows you.");
      done[name] = today;
      localStorage.setItem(KEY, JSON.stringify(done));
      removed++;
      console.log(at + " removed");
      if (i < todo.length - 1) await wait(WAIT * (0.65 + Math.random() * 0.7));
    }
  } catch (err) {
    console.error("Stopped: " + err.message + " Wait at least 24 hours before trying again. Pasting the script again continues from here.");
  }
  console.log("Finished: " + removed + " removed, " + gone + " weren't following you.");
})();`;
}
