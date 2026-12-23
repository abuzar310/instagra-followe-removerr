/**
 * A script to paste into the console on instagram.com. It reads your followers and
 * who you follow, then saves them as a file this app can import. It changes nothing.
 */
export function generateScraperScript(): string {
  return `(async () => {
  const me = (document.cookie.match(/ds_user_id=(\\d+)/) || [])[1];
  if (!me) return console.error("Please log in on instagram.com first, then run this again.");
  const csrf = (document.cookie.match(/csrftoken=([^;]+)/) || [])[1] || "";
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const lists = { followers: [], following: [] };
  let complete = true;

  for (const kind of ["followers", "following"]) {
    let cursor = "", slowdowns = 0;
    for (;;) {
      const url = "/api/v1/friendships/" + me + "/" + kind + "/?count=50" + (cursor ? "&max_id=" + encodeURIComponent(cursor) : "");
      const res = await fetch(url, { headers: { "x-ig-app-id": "936619743392459", "x-csrftoken": csrf, "x-requested-with": "XMLHttpRequest" } }).catch(() => null);
      const data = res ? await res.json().catch(() => null) : null;
      if (!data || !Array.isArray(data.users)) {
        if (++slowdowns <= 2) {
          console.log("Instagram asked to slow down. Waiting " + slowdowns * 2 + " minutes...");
          await wait(slowdowns * 120000);
          continue;
        }
        console.warn("Stopped early: " + ((data && data.message) || "no answer from Instagram") + ". Saving what we have.");
        complete = false;
        break;
      }
      lists[kind].push(...data.users);
      console.log(kind + ": " + lists[kind].length);
      if (!data.next_max_id || data.next_max_id === cursor) break;
      cursor = data.next_max_id;
      await wait(1500 + Math.random() * 2000);
    }
  }

  const text = JSON.stringify({ ...lists, complete, fetchedAt: new Date().toISOString() });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  link.download = "instagram-followers.json";
  link.click();
  const copied = await navigator.clipboard.writeText(text).then(() => true, () => false);
  console.log("Finished: " + lists.followers.length + " followers. Saved as instagram-followers.json" + (copied ? " and copied." : "."));
})();`;
}
