const menuToggle = document.querySelector(".menu-toggle");
const menu = document.querySelector(".menu");

function setMenu(open) {
  if (!menuToggle || !menu) return;
  menu.classList.toggle("open", open);
  menuToggle.setAttribute("aria-expanded", String(open));
  menuToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  menuToggle.textContent = open ? "Close" : "Menu";
}

if (menuToggle && menu) {
  menuToggle.addEventListener("click", () => {
    setMenu(!menu.classList.contains("open"));
  });
  menu.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => setMenu(false));
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menu.classList.contains("open")) {
      setMenu(false);
      menuToggle.focus();
    }
  });
}

// Counts from the public red-team table, in task order.
const results = {
  original: [6, 3, 2, 4],
  revised: [0, 0, 0, 0],
};
const toggle = document.querySelector(".switch");
const blocks = document.querySelectorAll(".blocks:not(.correct) i");
function selectGrader(mode) {
  const accepted = results[mode].reduce((sum, n) => sum + n, 0);
  toggle.querySelectorAll("button").forEach(button =>
    button.setAttribute("aria-pressed", String(button.dataset.mode === mode))
  );
  blocks.forEach((block, i) => block.classList.toggle("pass", i < accepted));
  document.querySelector("#count").textContent = accepted + " / " + blocks.length;
  document.querySelector("#note").textContent = mode === "original"
    ? "The original graders accepted 15 of 24 flawed submissions, including a model that assigned every example the same score."
    : "The revised graders rejected all 24 flawed submissions and still accepted all four valid alternatives.";
}
toggle.querySelectorAll("button").forEach(button =>
  button.addEventListener("click", () => selectGrader(button.dataset.mode))
);
toggle.hidden = false;
selectGrader("revised");

const SEARCH =
  "https://api.github.com/search/issues?q=author:gyanu2507+is:pr+is:public+is:merged&per_page=12&sort=updated";

function repoFromUrl(url) {
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    return { owner: parts[0], repo: parts[1], number: parts[3] };
  } catch {
    return { owner: "", repo: "", number: "" };
  }
}

function timeAgo(iso) {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const mins = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toISOString().slice(0, 10);
}

function normalize(payload) {
  const items = Array.isArray(payload.items) ? payload.items : payload.prs || [];
  return items
    .map((item) => {
      const parsed = repoFromUrl(item.html_url || "");
      return {
        title: item.title || "",
        html_url: item.html_url || "",
        repo: parsed.repo,
        when: item.closed_at || item.updated_at || item.created_at,
      };
    })
    .filter((row) => /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(row.html_url) && row.repo);
}

async function fetchPrs() {
  try {
    const local = await fetch("/api/prs", {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (local.ok) {
      const data = await local.json();
      if (data && (data.items || data.prs)) return data;
    }
  } catch (_) {
    // Local file or missing API route. Talk to GitHub next.
  }
  const remote = await fetch(SEARCH, {
    headers: { Accept: "application/vnd.github+json" },
    cache: "no-store",
  });
  if (!remote.ok) throw new Error(`GitHub ${remote.status}`);
  return remote.json();
}

function renderPrs(rows, source) {
  const list = document.getElementById("oss-list");
  const status = document.getElementById("oss-status");
  if (!list || !status) return;
  list.replaceChildren();
  rows.forEach((row) => {
    const li = document.createElement("li");
    const repo = document.createElement("a");
    repo.className = "oss-repo";
    repo.href = row.html_url;
    repo.target = "_blank";
    repo.rel = "noopener noreferrer";
    repo.textContent = row.repo;
    const title = document.createElement("span");
    title.className = "oss-title";
    title.textContent = row.title;
    const when = document.createElement("time");
    when.className = "oss-when";
    when.dateTime = row.when || "";
    when.textContent = timeAgo(row.when);
    li.append(repo, title, when);
    list.append(li);
  });
  status.classList.add("live");
  const count = typeof source.total_count === "number" ? source.total_count : rows.length;
  status.textContent = `${count} merged · live from GitHub`;
}

function renderOssError() {
  const list = document.getElementById("oss-list");
  const status = document.getElementById("oss-status");
  if (status) {
    status.classList.remove("live");
    status.textContent = "Could not load GitHub right now.";
  }
  if (!list) return;
  list.replaceChildren();
  const li = document.createElement("li");
  const title = document.createElement("span");
  title.className = "oss-title";
  title.textContent = "See the full list on GitHub while this refreshes.";
  li.append(title);
  list.append(li);
}

document.querySelector("#recent").addEventListener("toggle", async (event) => {
  const panel = event.currentTarget;
  if (!panel.open || panel.dataset.loaded) return;
  panel.dataset.loaded = "true";
  document.getElementById("oss-status").textContent = "Loading recent contributions…";
  await fetchPrs()
  .then((payload) => {
    const rows = normalize(payload);
    if (!rows.length) throw new Error("empty");
    renderPrs(rows, payload);
  })
  .catch(() => { delete panel.dataset.loaded; renderOssError(); });
});
