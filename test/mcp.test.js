const test = require("node:test");
const assert = require("node:assert/strict");

const handler = require("../api/mcp.js");

function call({ method = "POST", body, headers = {} } = {}) {
  const res = {
    statusCode: 200,
    headers: {},
    payload: undefined,
    ended: false,
    setHeader(key, value) {
      this.headers[key.toLowerCase()] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.payload = data;
      this.ended = true;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    },
  };
  return handler({ method, headers, body }, res).then(() => res);
}

const rpc = (method, params, id = 1) => ({ jsonrpc: "2.0", id, method, params });

function toolText(res) {
  return JSON.parse(res.payload.result.content[0].text);
}

test("initialize echoes a supported protocol version", async () => {
  const res = await call({ body: rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "0" } }) });
  assert.equal(res.statusCode, 200);
  assert.equal(res.payload.result.protocolVersion, "2025-03-26");
  assert.equal(res.payload.result.serverInfo.name, "gyanu-portfolio");
  assert.deepEqual(res.payload.result.capabilities.tools, { listChanged: false });
});

test("initialize falls back to the latest version for unknown ones", async () => {
  const res = await call({ body: rpc("initialize", { protocolVersion: "1999-01-01" }) });
  assert.equal(res.payload.result.protocolVersion, "2025-06-18");
});

test("notifications get 202 and no body", async () => {
  const res = await call({ body: { jsonrpc: "2.0", method: "notifications/initialized" } });
  assert.equal(res.statusCode, 202);
  assert.equal(res.payload, undefined);
});

test("tools/list names every tool and marks them read-only", async () => {
  const res = await call({ body: rpc("tools/list") });
  const names = res.payload.result.tools.map((t) => t.name).sort();
  assert.deepEqual(names, ["get_experience", "get_profile", "get_project", "list_merged_prs", "list_open_source_fixes", "list_projects"]);
  for (const tool of res.payload.result.tools) {
    assert.equal(tool.inputSchema.type, "object");
    assert.equal(tool.annotations.readOnlyHint, true);
  }
});

test("list_projects returns the four featured projects", async () => {
  const res = await call({ body: rpc("tools/call", { name: "list_projects", arguments: {} }) });
  const ids = toolText(res).map((p) => p.id);
  assert.deepEqual(ids, ["brief-desk", "agent-eval-suite", "rl-loophole", "agent-grading-channels"]);
  assert.deepEqual(res.payload.result.structuredContent.projects.map((p) => p.id), ids);
});

test("get_project finds a project by id and rejects unknown ids", async () => {
  const ok = await call({ body: rpc("tools/call", { name: "get_project", arguments: { id: "brief-desk" } }) });
  assert.match(toolText(ok).summary, /32\/32/);
  const missing = await call({ body: rpc("tools/call", { name: "get_project", arguments: { id: "nope" } }) });
  assert.equal(missing.payload.result.isError, true);
  assert.match(missing.payload.result.content[0].text, /brief-desk/);
});

test("get_profile and get_experience return public facts", async () => {
  const profile = toolText(await call({ body: rpc("tools/call", { name: "get_profile", arguments: {} }) }));
  assert.equal(profile.name, "Gyanu Mayank");
  assert.equal(profile.contact.email, "gyanumayank0@gmail.com");
  assert.equal(profile.contact.phone, "+91 79923 70360");
  const work = toolText(await call({ body: rpc("tools/call", { name: "get_experience", arguments: {} }) }));
  assert.equal(work.current.employer, "Accenture");
  assert.ok(work.current.highlights.length >= 4);
});

test("list_open_source_fixes returns the four curated fixes", async () => {
  const fixes = toolText(await call({ body: rpc("tools/call", { name: "list_open_source_fixes", arguments: {} }) }));
  assert.deepEqual(fixes.map((f) => f.project), ["MLX-LM", "Celery", "AG-UI", "asyncpg"]);
  assert.ok(fixes.every((f) => /^https:\/\/github\.com\/.+\/pull\/\d+$/.test(f.url)));
});

test("list_merged_prs trims GitHub results and respects the limit", async (t) => {
  const items = Array.from({ length: 5 }, (_, i) => ({
    title: `fix ${i}`,
    html_url: `https://github.com/o/r${i}/pull/${i + 1}`,
    closed_at: "2026-12-01T00:00:00Z",
    body: "long body that should not be returned",
  }));
  handler._resetCache();
  t.mock.method(global, "fetch", async () => ({ ok: true, status: 200, json: async () => ({ total_count: 40, items }) }));
  const res = await call({ body: rpc("tools/call", { name: "list_merged_prs", arguments: { limit: 2 } }) });
  const out = toolText(res);
  assert.equal(out.total_merged, 40);
  assert.deepEqual(out.pull_requests.map((p) => p.repo), ["o/r0", "o/r1"]);
  assert.equal(out.pull_requests[0].body, undefined);
});

test("list_merged_prs reports GitHub failure as a tool error", async (t) => {
  handler._resetCache();
  t.mock.method(global, "fetch", async () => ({ ok: false, status: 403, json: async () => ({}) }));
  const res = await call({ body: rpc("tools/call", { name: "list_merged_prs", arguments: {} }) });
  assert.equal(res.payload.result.isError, true);
});

test("list_merged_prs rejects a limit outside 1 to 30", async () => {
  const res = await call({ body: rpc("tools/call", { name: "list_merged_prs", arguments: { limit: 500 } }) });
  assert.equal(res.payload.result.isError, true);
});

test("unknown tool and unknown method are protocol errors", async () => {
  const tool = await call({ body: rpc("tools/call", { name: "delete_everything", arguments: {} }) });
  assert.equal(tool.payload.error.code, -32602);
  const method = await call({ body: rpc("resources/list") });
  assert.equal(method.payload.error.code, -32601);
});

test("malformed bodies give JSON-RPC errors", async () => {
  const bad = await call({ body: "{not json" });
  assert.equal(bad.statusCode, 400);
  assert.equal(bad.payload.error.code, -32700);
  const shape = await call({ body: { hello: "world" } });
  assert.equal(shape.payload.error.code, -32600);
});

test("batches return one response per request", async () => {
  const res = await call({ body: [rpc("ping", undefined, 1), { jsonrpc: "2.0", method: "notifications/initialized" }, rpc("tools/list", undefined, 2)] });
  assert.equal(res.payload.length, 2);
  assert.deepEqual(res.payload.map((r) => r.id), [1, 2]);
});

test("GET is refused, OPTIONS allows cross-origin POST", async () => {
  const get = await call({ method: "GET" });
  assert.equal(get.statusCode, 405);
  assert.equal(get.headers.allow, "POST, OPTIONS");
  const options = await call({ method: "OPTIONS" });
  assert.equal(options.statusCode, 204);
  assert.equal(options.headers["access-control-allow-origin"], "*");
});
