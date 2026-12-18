// Read-only MCP server (Streamable HTTP, stateless, JSON responses) for the portfolio's public facts.
// No model runs here. The only outside call is GitHub's public search, cached for five minutes.
const data = require("../lib/profile.json");

const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SEARCH =
  "https://api.github.com/search/issues?q=author:gyanu2507+is:pr+is:public+is:merged&per_page=30&sort=updated";
const CACHE_MS = 5 * 60 * 1000;
let cache = { at: 0, value: null };

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };
const NO_ARGS = { type: "object", properties: {}, additionalProperties: false };

const TOOLS = [
  {
    name: "get_profile",
    title: "Profile",
    description: "Who Gyanu Mayank is: role, location, summary, education, competitive programming and contact links.",
    inputSchema: NO_ARGS,
    annotations: { ...READ_ONLY, openWorldHint: false },
    run: () => data.profile,
  },
  {
    name: "list_projects",
    title: "Projects",
    description: "The featured projects with one-line summaries and links.",
    inputSchema: NO_ARGS,
    annotations: { ...READ_ONLY, openWorldHint: false },
    run: () => data.projects,
    structured: (value) => ({ projects: value }),
  },
  {
    name: "get_project",
    title: "One project",
    description: "Details and links for one featured project, by id (see list_projects).",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", enum: data.projects.map((p) => p.id) } },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: { ...READ_ONLY, openWorldHint: false },
    run: (args) => {
      const project = data.projects.find((p) => p.id === args.id);
      if (!project) throw new ToolError(`Unknown project. Known ids: ${data.projects.map((p) => p.id).join(", ")}.`);
      return project;
    },
  },
  {
    name: "get_experience",
    title: "Experience",
    description: "Current role with highlights, plus earlier roles.",
    inputSchema: NO_ARGS,
    annotations: { ...READ_ONLY, openWorldHint: false },
    run: () => data.experience,
  },
  {
    name: "list_open_source_fixes",
    title: "Open-source fixes",
    description: "Selected merged upstream fixes with what each one changed.",
    inputSchema: NO_ARGS,
    annotations: { ...READ_ONLY, openWorldHint: false },
    run: () => data.open_source_fixes,
    structured: (value) => ({ fixes: value }),
  },
  {
    name: "list_merged_prs",
    title: "Recent merged pull requests",
    description: "Recent public merged pull requests, live from GitHub (cached for five minutes).",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 30, default: 10 } },
      additionalProperties: false,
    },
    annotations: { ...READ_ONLY, openWorldHint: true },
    run: async (args) => {
      const limit = args.limit === undefined ? 10 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 30) throw new ToolError("limit must be an integer from 1 to 30.");
      const found = await mergedPrs();
      return { total_merged: found.total, pull_requests: found.items.slice(0, limit) };
    },
  },
];

class ToolError extends Error {}

async function mergedPrs() {
  if (cache.value && Date.now() - cache.at < CACHE_MS) return cache.value;
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "portfolio-gyanu", "X-GitHub-Api-Version": "2022-11-28" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  let upstream;
  try {
    upstream = await fetch(SEARCH, { headers });
  } catch {
    throw new ToolError("GitHub is unreachable right now.");
  }
  if (!upstream.ok) throw new ToolError(`GitHub returned ${upstream.status}. Try again in a minute.`);
  const body = await upstream.json();
  const items = (Array.isArray(body.items) ? body.items : [])
    .map((item) => {
      const match = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)$/.exec(item.html_url || "");
      return match && { repo: match[1], number: Number(match[2]), title: String(item.title || ""), url: item.html_url, merged: item.closed_at || null };
    })
    .filter(Boolean);
  cache = { at: Date.now(), value: { total: typeof body.total_count === "number" ? body.total_count : items.length, items } };
  return cache.value;
}

const reply = (id, result) => ({ jsonrpc: "2.0", id, result });
const fail = (id, code, message) => ({ jsonrpc: "2.0", id: id === undefined ? null : id, error: { code, message } });

async function callTool(params) {
  const tool = TOOLS.find((t) => t.name === (params && params.name));
  if (!tool) return { protocolError: [-32602, `Unknown tool: ${params && params.name}`] };
  const args = params.arguments && typeof params.arguments === "object" ? params.arguments : {};
  try {
    const value = await tool.run(args);
    const result = { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
    if (tool.structured) result.structuredContent = tool.structured(value);
    else if (value && typeof value === "object" && !Array.isArray(value)) result.structuredContent = value;
    return { result };
  } catch (err) {
    if (!(err instanceof ToolError)) throw err;
    return { result: { content: [{ type: "text", text: err.message }], isError: true } };
  }
}

async function handle(message) {
  if (!message || typeof message !== "object" || Array.isArray(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return fail(message && message.id, -32600, "Invalid request");
  }
  const { id, method, params } = message;
  if (id === undefined) return null; // notification
  switch (method) {
    case "initialize": {
      const asked = params && params.protocolVersion;
      return reply(id, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "gyanu-portfolio", title: "Gyanu Mayank's portfolio", version: "1.0.0" },
        instructions: "Read-only facts about Gyanu Mayank: profile, projects, experience and open-source work. Everything here is also on https://portfolio-gyanu.vercel.app/.",
      });
    }
    case "ping":
      return reply(id, {});
    case "tools/list":
      return reply(id, { tools: TOOLS.map(({ run, structured, ...tool }) => tool) });
    case "tools/call": {
      const out = await callTool(params);
      return out.protocolError ? fail(id, ...out.protocolError) : reply(id, out.result);
    }
    default:
      return fail(id, -32601, `Method not found: ${method}`);
  }
}

function readBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === "string" || Buffer.isBuffer(req.body)) return JSON.parse(String(req.body));
    return req.body;
  }
  return new Promise((resolve, reject) => {
    let text = "";
    req.on("data", (chunk) => {
      text += chunk;
      if (text.length > 100000) reject(new SyntaxError("too large"));
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(text));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    res.status(405).json(fail(null, -32000, "This MCP server answers POST requests only. It has no event stream."));
    return;
  }
  let body;
  try {
    body = await readBody(req);
  } catch {
    res.status(400).json(fail(null, -32700, "Parse error"));
    return;
  }
  if (Array.isArray(body)) {
    if (!body.length || body.length > 20) {
      res.status(400).json(fail(null, -32600, "Batches hold 1 to 20 requests"));
      return;
    }
    const answers = (await Promise.all(body.map(handle))).filter(Boolean);
    if (!answers.length) res.status(202).end();
    else res.status(200).json(answers);
    return;
  }
  const answer = await handle(body);
  if (!answer) res.status(202).end();
  else res.status(200).json(answer);
};

module.exports._resetCache = () => {
  cache = { at: 0, value: null };
};
