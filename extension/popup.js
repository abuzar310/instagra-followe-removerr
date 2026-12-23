/* The popup only shows what the Instagram tab is doing. Closing it stops nothing. */

const $ = (id) => document.getElementById(id);
let tabId = null;
let saved = false;

for (const tab of document.querySelectorAll(".tab")) tab.addEventListener("click", () => showTab(tab.dataset.tab));

function showTab(name) {
  for (const tab of document.querySelectorAll(".tab")) tab.classList.toggle("active", tab.dataset.tab === name);
  $("tabFetch").classList.toggle("hidden", name !== "fetch");
  $("tabUnfollow").classList.toggle("hidden", name !== "unfollow");
}

function setStatus(id, type, text) {
  $(id).className = text ? `status ${type}` : "hidden";
  $(id).textContent = text;
}

const send = (msg) => chrome.tabs.sendMessage(tabId, msg);

async function connect() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url?.startsWith("https://www.instagram.com/")) {
    return setStatus("fetchStatus", "info", "Open www.instagram.com and log in, then open this again.");
  }
  tabId = tab.id;
  try {
    let state = await send({ action: "status" }).catch(() => null);
    if (!state) {
      // The tab was open before the extension was installed.
      await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
      state = await send({ action: "status" });
    }
    if (!state.loggedIn) return setStatus("fetchStatus", "warn", "Log in to Instagram in this tab first.");
    saved = state.job.kind === "load" && !state.job.running;
    draw(state.job);
    if (state.job.kind === "remove") showTab("unfollow");
  } catch {
    setStatus("fetchStatus", "err", "Can't reach the page. Reload the Instagram tab and open this again.");
  }
}

function readNames() {
  try {
    const list = JSON.parse($("queueInput").value);
    const names = (Array.isArray(list) ? list : list.accounts).map((e) => String(e?.username ?? e).trim().replace(/^@/, "").toLowerCase());
    return [...new Set(names)].filter((n) => /^[a-z0-9._]{1,30}$/.test(n));
  } catch {
    return [];
  }
}

function draw(job) {
  const busy = job.running;
  $("btnFetch").disabled = busy;
  $("btnUnfollow").disabled = busy || !readNames().length;
  $("btnStopFetch").disabled = !(busy && job.kind === "load");
  $("btnStopUnfollow").disabled = !(busy && job.kind === "remove");

  if (job.kind === "load") {
    $("fetchProgress").classList.remove("hidden");
    $("followerCount").textContent = (job.counts.followers || 0).toLocaleString();
    $("followingCount").textContent = (job.counts.following || 0).toLocaleString();
    if (busy) setStatus("fetchStatus", "info", job.stop ? "Stopping..." : "Loading. Keep the Instagram tab open.");
    else if (job.error) setStatus("fetchStatus", "err", job.error);
    else setStatus("fetchStatus", "ok", "Done. Import the saved file in the app.");
    if (!busy && job.hasData && !saved) {
      saved = true;
      saveFile();
    }
  }

  if (job.kind === "remove") {
    $("unfollowProgress").classList.remove("hidden");
    $("unfollowProgressText").textContent = `${job.current} / ${job.total}`;
    $("unfollowDoneCount").textContent = job.removed;
    $("unfollowProgressFill").style.width = `${job.total ? Math.round((job.current / job.total) * 100) : 0}%`;
    if (busy) setStatus("unfollowStatus", "info", job.stop ? "Stopping..." : "Removing. Keep the Instagram tab open.");
    else if (job.error) setStatus("unfollowStatus", "err", `Stopped. ${job.error}`);
    else setStatus("unfollowStatus", "ok", `${job.removed} removed, ${job.gone} weren't following you.`);
    $("unfollowLog").replaceChildren(...job.log.map(({ text, type }) => Object.assign(document.createElement("div"), { className: type, textContent: text })));
    $("unfollowLog").scrollTop = $("unfollowLog").scrollHeight;
  }
}

async function saveFile() {
  const data = await send({ action: "data" });
  if (!data?.followers?.length) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  await chrome.downloads.download({ url, filename: "instagram-followers.json", saveAs: true }).catch(() => { saved = false; });
}

async function start(msg, statusId) {
  saved = false;
  const answer = await send(msg).catch(() => ({ error: "Reload the Instagram tab and try again." }));
  if (answer.error) setStatus(statusId, "err", answer.error);
}

$("btnFetch").addEventListener("click", () => start({ action: "load" }, "fetchStatus"));
$("btnUnfollow").addEventListener("click", () => {
  const names = readNames();
  if (confirm(`Remove ${names.length} followers? This can't be undone.`)) start({ action: "remove", names }, "unfollowStatus");
});
$("btnStopFetch").addEventListener("click", () => send({ action: "stop" }));
$("btnStopUnfollow").addEventListener("click", () => send({ action: "stop" }));
$("queueInput").addEventListener("input", () => { $("btnUnfollow").disabled = !readNames().length || !$("btnStopUnfollow").disabled; });

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === "status" && sender.tab?.id === tabId) draw(msg.job);
});

connect();
