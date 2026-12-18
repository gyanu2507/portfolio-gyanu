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

// "For agents" console: a real MCP session with /api/mcp, played once when it scrolls into view.
(() => {
  const box = document.getElementById("console");
  const trace = document.getElementById("trace");
  const state = document.getElementById("console-state");
  const buttons = document.getElementById("tool-buttons");
  if (!box || !trace || !state || !buttons) return;

  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pause = (ms) => (still ? Promise.resolve() : new Promise((r) => setTimeout(r, ms)));
  const SAMPLE_ARGS = { get_project: { id: "brief-desk" }, list_merged_prs: { limit: 5 } };
  let nextId = 1;
  let busy = false;

  function block(direction, text) {
    const wrap = document.createElement("div");
    wrap.className = `msg ${direction}`;
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = direction === "out" ? "→ request" : "← response";
    const pre = document.createElement("pre");
    pre.textContent = text;
    wrap.append(tag, pre);
    return wrap;
  }

  async function send(message) {
    const li = document.createElement("li");
    li.append(block("out", JSON.stringify(message, null, 2)));
    trace.append(li);
    while (trace.children.length > 8) trace.firstElementChild.remove();
    trace.scrollTo({ top: trace.scrollHeight, behavior: still ? "auto" : "smooth" });
    await pause(450);
    let shown;
    let body = null;
    try {
      const res = await fetch("/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "Mcp-Protocol-Version": "2025-06-18" },
        body: JSON.stringify(message),
      });
      if (res.status === 202) shown = "202 Accepted (notification, no body)";
      else {
        body = await res.json();
        shown = JSON.stringify(body, null, 2);
      }
    } catch (err) {
      shown = "The server is not reachable from here. On a local file, run the site on Vercel or the dev server.";
    }
    li.append(block("in", shown));
    trace.scrollTo({ top: li.offsetTop - trace.offsetTop, behavior: still ? "auto" : "smooth" });
    return body;
  }

  const request = (method, params) => ({ jsonrpc: "2.0", id: nextId++, method, ...(params ? { params } : {}) });

  function addButtons(tools) {
    buttons.replaceChildren();
    tools.forEach((tool) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = tool.name;
      b.title = tool.description || "";
      b.addEventListener("click", async () => {
        if (busy) return;
        busy = true;
        state.textContent = `Calling ${tool.name}`;
        await send(request("tools/call", { name: tool.name, arguments: SAMPLE_ARGS[tool.name] || {} }));
        state.textContent = "Connected";
        busy = false;
      });
      buttons.append(b);
    });
  }

  async function play() {
    busy = true;
    state.textContent = "Connecting";
    const init = await send(request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "portfolio-console", version: "1.0.0" } }));
    if (!init || !init.result) {
      state.textContent = "Offline";
      busy = false;
      return;
    }
    await pause(350);
    await send({ jsonrpc: "2.0", method: "notifications/initialized" });
    await pause(350);
    const listed = await send(request("tools/list"));
    await pause(350);
    state.textContent = "Calling list_projects";
    await send(request("tools/call", { name: "list_projects", arguments: {} }));
    if (listed && listed.result) addButtons(listed.result.tools);
    state.textContent = "Connected · try a tool";
    busy = false;
  }

  if ("IntersectionObserver" in window) {
    const seen = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        seen.disconnect();
        play();
      }
    }, { threshold: 0.25 });
    seen.observe(box);
  } else {
    play();
  }

  document.querySelectorAll(".install .copy").forEach((button) => {
    button.addEventListener("click", async () => {
      const text = button.previousElementSibling.textContent;
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = "Copied";
      } catch {
        button.textContent = "Select and copy";
      }
      setTimeout(() => (button.textContent = "Copy"), 1800);
    });
  });
})();
