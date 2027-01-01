import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { makeCanonicalTempRoot } from "./support/canonical-temp-root.mjs";
import { pathToFileURL } from "node:url";

const root = path.resolve(".");
const server = process.env.KDNA_MCP_TEST_SERVER || path.join(root, "bin/kdna-mcp.mjs");
const cli = process.env.KDNA_MCP_TEST_CLI || path.join(root, "node_modules/@aikdna/kdna-cli/src/cli.js");
const fixtures = process.env.KDNA_PUBLIC_FIXTURES || path.join(root, "test/fixtures/public-read-native");
assert.ok(fixtures, "KDNA_PUBLIC_FIXTURES must name the fixed public corpus");
const recordRoot = process.env.KDNA_MCP_TEST_RECORD_ROOT ? path.join(process.env.KDNA_MCP_TEST_RECORD_ROOT, "stdio", process.env.KDNA_TEST_PHASE || "source") : null;
if (recordRoot) fs.mkdirSync(recordRoot, { recursive: true, mode: 0o700 });
const SUPPORTED_PROTOCOL_VERSIONS = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const init = { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "local-stdio-verifier", version: "1.0.0" } };
const budget = { budget_bytes: 1000000 };
const toolNames = JSON.parse(fs.readFileSync(path.join(root,"../docs/agent-support-matrix.json"),"utf8")).tool_surface;
const decoded = response => { assert.ok(!response.error, JSON.stringify(response)); return JSON.parse(response.result.content[0].text); };
const ready = response => { const value = decoded(response); assert.notEqual(response.result.isError, true, JSON.stringify(value)); assert.equal(value.envelope?.status, value.envelope?.mode === "catalog" ? "catalog_only" : "ready"); return value.envelope; };
// The default presentation of kdna.catalog, kdna.catalog_all, resources/read .../catalog,
// and kdna.read is the compact projection (kdna.read.compact/1.2.0); explicit
// presentation: "body" returns kdna.read.model-view/0.2.0 (also the default for full-handle kdna.expand).
const bodyView = response => {
  const value = decoded(response); assert.notEqual(response.result.isError, true, JSON.stringify(value));
  assert.equal(value.view_contract, "kdna.read.model-view/0.2.0");
  assert.equal(value.view, "body");
  assert.equal(value.status, value.fingerprint?.recovery?.mode === "catalog" ? "catalog_only" : "ready");
  assert.equal(value.fingerprint?.recovery?.view, "full");
  return value;
};
const compactCatalogView = response => {
  const value = decoded(response); assert.notEqual(response.result.isError, true, JSON.stringify(value));
  assert.equal(value.compact, "kdna.read.compact/1.2.0");
  assert.equal(value.view_contract, "kdna.read.model-view/0.2.0");
  assert.equal(value.view, "body");
  assert.equal(value.status, "catalog_only");
  assert.ok(Array.isArray(value.catalog));
  return value;
};
const compactViewResult = response => {
  const value = decoded(response); assert.notEqual(response.result.isError, true, JSON.stringify(value));
  assert.equal(value.compact, "kdna.read.compact/1.2.0");
  assert.equal(value.view_contract, "kdna.read.model-view/0.2.0");
  assert.equal(value.view, "body");
  assert.equal(value.status, "ready");
  return value;
};

function launch(t, options = {}) {
  const temporary = makeCanonicalTempRoot("agent-stdio-case-");
  const tmp = path.join(temporary, "tmp"); fs.mkdirSync(tmp, { mode: 0o700 });
  const selected = path.join(temporary, "selected.kdna");
  if (options.fixture) fs.copyFileSync(path.join(fixtures, options.fixture), selected);
  const argv = [server, ...(options.argv ?? (options.fixture ? ["--asset", selected, "--allow-read"] : []))];
  const environment = { ...process.env, TMPDIR: tmp, ...(options.env || {}) };
  const started = new Date().toISOString();
  const child = spawn(process.execPath, argv, { cwd: root, env: environment, stdio: ["pipe", "pipe", "pipe", ...(options.extraFds ?? [])] });
  const inputParts = [];
  let stdout = "", stderr = "", pendingText = "", counter = 0, final = null;
  const waiting = new Map(), received = [];
  const exited = new Promise(resolve => child.once("close", (code, signal) => {
    final = { code, signal, at: new Date().toISOString() };
    for (const waiter of waiting.values()) { clearTimeout(waiter.timer); waiter.reject(new Error("MCP exited before response: " + stderr)); }
    waiting.clear(); resolve(final);
  }));
  child.stdin.on("error", () => undefined);
  child.stderr.setEncoding("utf8"); child.stderr.on("data", chunk => { stderr += chunk; });
  child.stdout.setEncoding("utf8"); child.stdout.on("data", chunk => {
    stdout += chunk; pendingText += chunk;
    let newline;
    while ((newline = pendingText.indexOf("\n")) !== -1) {
      const line = pendingText.slice(0, newline); pendingText = pendingText.slice(newline + 1);
      const response = JSON.parse(line); received.push(response);
      const waiter = waiting.get(response.id);
      if (waiter) { waiting.delete(response.id); clearTimeout(waiter.timer); waiter.resolve(response); }
    }
  });
  function send(message) {
    const id = message.id ?? ++counter; message = { ...message, id };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiting.delete(id); reject(new Error("MCP response timeout: " + stderr)); }, 8000);
      waiting.set(id, { resolve, reject, timer });
      const line = JSON.stringify(message) + "\n"; inputParts.push(Buffer.from(line)); child.stdin.write(line);
    });
  }
  const api = {
    child, selected, tmp, received, exited,
    rpc: (method, params = {}) => send({ jsonrpc: "2.0", method, params }),
    call: (name, args = {}) => send({ jsonrpc: "2.0", method: "tools/call", params: { name, arguments: args } }),
    notify(method, params = {}) { const line = JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n"; inputParts.push(Buffer.from(line)); child.stdin.write(line); },
    raw(bytes) { inputParts.push(Buffer.isBuffer(bytes) ? Buffer.from(bytes) : Buffer.from(bytes)); child.stdin.write(bytes); },
    async initialize(extra = {}) { const requested = extra.protocolVersion ?? init.protocolVersion; const expected = SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : "2026-07-28"; const response = await this.rpc("initialize", { ...init, ...extra }); assert.equal(response.result?.protocolVersion, expected, JSON.stringify(response)); this.notify("notifications/initialized"); },
    async close(expected = 0) {
      if (!final) child.stdin.end();
      const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
      const exit = await exited; clearTimeout(timer);
      if (expected !== null) assert.equal(exit.code, expected, stderr);
      assert.deepEqual(fs.readdirSync(tmp), [], "private binding snapshots must be cleaned up");
      return exit;
    },
  };
  t.after(async () => {
    try { await api.close(null); } finally {
      if (recordRoot) {
        const prefix = path.join(recordRoot, randomUUID());
        fs.writeFileSync(prefix + ".stdin", Buffer.concat(inputParts));
        fs.writeFileSync(prefix + ".stdout", stdout);
        fs.writeFileSync(prefix + ".stderr", stderr);
        fs.writeFileSync(prefix + ".json", JSON.stringify({ started, completed: final, pid: child.pid, argv: [process.execPath, ...argv], cwd: root, node: process.version, temporary, received: received.length }, null, 2) + "\n");
      }
      fs.rmSync(temporary, { recursive: true, force: true });
    }
  });
  return api;
}
function cliReferenceResult(fixture, selection, view) {
  const argv = [cli, "read", path.join(fixtures, fixture), "--mode", selection ? "exact_selection" : "catalog", "--budget", "1000000", "--allow-read", ...(view ? ["--view", view] : [])];
  if (selection) argv.push("--asset-id", selection.asset_id, "--asset-version", selection.asset_version, "--judgment-id", selection.judgment_id);
  const started = new Date().toISOString();
  const response = spawnSync(process.execPath, argv, { encoding: "utf8", env: process.env, timeout: 30000 });
  if (recordRoot) {
    const prefix=path.join(recordRoot,"cli-reference-"+randomUUID());
    fs.writeFileSync(prefix+".stdout",response.stdout ?? "");
    fs.writeFileSync(prefix+".stderr",response.stderr ?? "");
    fs.writeFileSync(prefix+".json",JSON.stringify({started,completed:new Date().toISOString(),pid:response.pid,argv:[process.execPath,...argv],cwd:process.cwd(),node:process.version,status:response.status,signal:response.signal,error:response.error?.message},null,2)+"\n");
  }
  assert.equal(response.status, 0, response.stderr || response.stdout);
  return JSON.parse(response.stdout);
}
// The enveloped comparison reference: envelope fields asserted field by field.
function reference(fixture, selection = null) { return cliReferenceResult(fixture, selection, "raw").envelope; }
// The default-surface comparison reference: exactly what this CLI prints for a
// read with no view flag, which is the surface the adapter must deliver.
function bodyReference(fixture, selection = null) { return cliReferenceResult(fixture, selection, null); }
function absent(pid) { assert.throws(() => process.kill(pid, 0), error => error.code === "ESRCH"); }

test("unbound initialization, exact declared tool list and no parameter-created authority", async t => {
  const s = launch(t);
  assert.equal((await s.rpc("tools/list")).error.code, -32002);
  await s.initialize({ asset: path.join(fixtures, "graph-cross.kdna"), allow_read: true, binding: { approved: true } });
  const list = await s.rpc("tools/list"); assert.deepEqual(list.result.tools.map(tool => tool.name), toolNames);
  assert.ok(list.result.tools.every(tool => !JSON.stringify(tool.inputSchema).includes('"path"')));
  assert.equal(decoded(await s.call("kdna.binding-status")).state, "unbound");
  for (const [name, args] of [["kdna.inspect", {}], ["kdna.catalog", budget], ["kdna.read", { ...budget, selection: { asset_id: "asset:bytes", asset_version: "1.0.0", judgment_id: "j:0" } }], ["kdna.expand", { ...budget, handle: {} }]]) {
    const response = await s.call(name, args); assert.equal(response.result.isError, true); assert.equal(decoded(response).code, "MCP_BINDING_REQUIRED");
  }
  for (const args of [{ ...budget, path: path.join(fixtures, "graph-cross.kdna") }, { ...budget, allow_read: true }, { ...budget, approved: true }, { ...budget, cwd: fixtures }]) assert.equal((await s.call("kdna.catalog", args)).error.code, -32602);
  assert.equal((await s.rpc("initialize", init)).error.code, -32600);
  assert.equal(decoded(await s.call("kdna.binding-status")).state, "unbound");
  await s.close();
});

test("initialize negotiates supported protocol versions cleanly without enabling unoffered capabilities", async t => {
  for (const [requested, expected] of [
    ["2026-07-28", "2026-07-28"],
    ["2025-11-25", "2025-11-25"],
    ["2025-06-18", "2025-06-18"],
    ["2025-03-26", "2025-03-26"],
    ["2024-11-05", "2024-11-05"],
    ["2099-01-01", "2026-07-28"],
  ]) await t.test(requested, async t => {
    const s = launch(t);
    s.notify("notifications/initialized");
    assert.equal((await s.rpc("tools/list")).error.code, -32002);
    const response = await s.rpc("initialize", {
      protocolVersion: requested,
      capabilities: { experimental: {}, elicitation: {} },
      clientInfo: { name: "example-mcp-client", title: "Example Client", version: "1.0.0" },
    });
    assert.equal(response.result?.protocolVersion, expected, JSON.stringify(response));
    assert.deepEqual(response.result.capabilities, {
      tools: {},
      resources: { subscribe: true, listChanged: true },
    });
    assert.equal((await s.rpc("tools/list")).error.code, -32002);
    s.notify("notifications/initialized");
    assert.deepEqual((await s.rpc("tools/list")).result.tools.map(tool => tool.name), toolNames);
    assert.equal(decoded(await s.call("kdna.binding-status")).state, "unbound");
    assert.equal(decoded(await s.call("kdna.catalog", budget)).code, "MCP_BINDING_REQUIRED");
    assert.equal((await s.rpc("initialize", init)).error.code, -32600);
    await s.close();
  });
});

test("malformed initialization cannot establish transport readiness or consume initialization", async t => {
  const s = launch(t);
  const invalid = [
    {}, { ...init, protocolVersion: undefined }, { ...init, protocolVersion: null },
    { ...init, protocolVersion: 20241105 }, { ...init, protocolVersion: [] },
    { ...init, protocolVersion: "" }, { ...init, capabilities: undefined },
    { ...init, capabilities: null }, { ...init, capabilities: [] },
    { ...init, clientInfo: undefined }, { ...init, clientInfo: null },
    { ...init, clientInfo: [] }, { ...init, clientInfo: {} },
    { ...init, clientInfo: { name: "example-client" } },
    { ...init, clientInfo: { version: "1.0.0" } },
    { ...init, clientInfo: { name: 1, version: "1.0.0" } },
    { ...init, clientInfo: { name: "example-client", version: null } },
  ];
  for (const params of invalid) {
    assert.equal((await s.rpc("initialize", params)).error?.code, -32602, JSON.stringify(params));
    s.notify("notifications/initialized");
    assert.equal((await s.rpc("tools/list")).error.code, -32002);
  }
  await s.initialize();
  assert.deepEqual((await s.rpc("tools/list")).result.tools.map(tool => tool.name), toolNames);
  await s.close();
});

test("request metadata is transport-only across initialize, ping, tool discovery and calls", async t => {
  const s = launch(t);
  assert.equal((await s.rpc("initialize", { ...init, protocolVersion: "2025-06-18", _meta: { progressToken: 0 } })).result?.protocolVersion, "2025-06-18");
  assert.equal((await s.rpc("tools/list", { _meta: { progressToken: 0 } })).error.code, -32002);
  s.notify("notifications/initialized");
  for (const _meta of [{}, { progressToken: 0 }, { progressToken: 1.5 }, { progressToken: "request-token" }, { "example.com/trace": "opaque", asset: "/unselected.kdna", allow_read: true }]) {
    assert.deepEqual((await s.rpc("tools/list", { _meta })).result?.tools.map(tool => tool.name), toolNames);
    assert.deepEqual((await s.rpc("ping", { _meta })).result, {});
    const response = await s.rpc("tools/call", { name: "kdna.binding-status", arguments: {}, _meta });
    assert.equal(decoded(response).state, "unbound");
    assert.equal(decoded(await s.rpc("tools/call", { name: "kdna.catalog", arguments: budget, _meta })).code, "MCP_BINDING_REQUIRED");
  }
  for (const method of ["ping", "tools/list"]) assert.equal((await s.rpc(method, { _meta: { progressToken: 0 }, approved: true })).error.code, -32602);
  assert.equal((await s.rpc("tools/call", { name: "kdna.binding-status", arguments: {}, _meta: {}, path: "/unselected.kdna" })).error.code, -32602);
  for (const argumentsValue of [{ _meta: {} }, { path: "/unselected.kdna" }, { cwd: "/" }, { approved: true }, { allow_read: true }]) {
    assert.equal((await s.rpc("tools/call", { name: "kdna.binding-status", arguments: argumentsValue, _meta: { progressToken: 0 } })).error.code, -32602);
  }
  await s.close();
});

test("malformed request metadata fails before initialization and on every ready request", async t => {
  const s = launch(t);
  const invalid = [null, [], "metadata", false, 0, { progressToken: null }, { progressToken: true }, { progressToken: {} }, { progressToken: [] }];
  for (const _meta of invalid) assert.equal((await s.rpc("initialize", { ...init, _meta })).error?.code, -32602);
  await s.initialize();
  for (const _meta of invalid) {
    for (const method of ["ping", "tools/list"]) assert.equal((await s.rpc(method, { _meta })).error?.code, -32602);
    assert.equal((await s.rpc("tools/call", { name: "kdna.binding-status", arguments: {}, _meta })).error?.code, -32602);
  }
  assert.equal(decoded(await s.call("kdna.binding-status")).state, "unbound");
  await s.close();
});

test("metadata leaves bound public Read and cancellation semantics unchanged", async t => {
  const s = launch(t, { fixture: "graph-cross.kdna" }); await s.initialize({ protocolVersion: "2025-06-18" });
  const catalog = compactCatalogView(await s.rpc("tools/call", { name: "kdna.catalog", arguments: budget, _meta: { progressToken: 0 } }));
  const catalogBody = bodyView(await s.rpc("tools/call", { name: "kdna.catalog", arguments: { ...budget, presentation: "body" }, _meta: { progressToken: 0 } }));
  assert.deepEqual(catalogBody.content, bodyReference("graph-cross.kdna").content);
  assert.equal(catalog.snapshot_id, catalogBody.fingerprint.snapshot_id);
  const selection = { asset_id: catalog.asset.asset_id, asset_version: catalog.asset.asset_version, judgment_id: catalog.catalog[0].judgment_id };
  const selected = compactViewResult(await s.rpc("tools/call", { name: "kdna.read", arguments: { ...budget, selection }, _meta: { progressToken: "read" } }));
  assert.deepEqual(selected.judgments.map(j => j.id), [selection.judgment_id]);
  assert.equal(selected.snapshot_id, catalog.snapshot_id);
  const selectedBody = bodyView(await s.rpc("tools/call", { name: "kdna.read", arguments: { ...budget, selection, presentation: "body" }, _meta: { progressToken: "read" } }));
  const expected = reference("graph-cross.kdna", selection);
  for (const field of ["declarations", "catalog", "selected", "closure", "references", "relationships", "missing", "provenance"]) assert.deepEqual(selectedBody.content[field], expected.content[field]);
  assert.equal(selectedBody.fingerprint.snapshot_id, catalog.snapshot_id);
  // Expansion handles are audit machinery the body view omits; the
  // fingerprint names that omission and the explicit full surface still
  // carries them in the same session.
  assert.ok(selectedBody.fingerprint.omitted.content.includes("expansion_handles"));
  const selectedFull = ready(await s.rpc("tools/call", { name: "kdna.read", arguments: { ...budget, selection, presentation: "full" }, _meta: { progressToken: "read" } }));
  for (const field of ["declarations", "catalog", "selected", "closure", "references", "relationships", "missing", "provenance"]) assert.deepEqual(selectedFull.content[field], expected.content[field]);
  const expanded = bodyView(await s.rpc("tools/call", { name: "kdna.expand", arguments: { ...budget, handle: selectedFull.content.expansion_handles[0] }, _meta: { progressToken: 0 } }));
  assert.equal(expanded.fingerprint.snapshot_id, selected.snapshot_id);
  const inspection = decoded(await s.rpc("tools/call", { name: "kdna.inspect", arguments: {}, _meta: {} }));
  assert.equal(inspection.status, "accepted"); assert.equal(inspection.states.action_authorization, "not_evaluated");
  assert.equal(decoded(await s.rpc("tools/call", { name: "kdna.cancel", arguments: {}, _meta: {} })).binding_closed, true);
  assert.equal(decoded(await s.call("kdna.catalog", budget)).code, "MCP_BINDING_CANCELLED");
  await s.close();
});

test("the default presentation is compact for kdna.catalog and kdna.read with body/full/raw recovery", async t => {
  const s = launch(t, { fixture: "graph-cross.kdna" }); await s.initialize();
  const catalog = compactCatalogView(await s.call("kdna.catalog", budget));
  assert.ok(catalog.catalog_routing_summary, "default compact catalog carries catalog_routing_summary");
  assert.ok(catalog.catalog.every(row => typeof row.when === "string" && row.when.length > 0), "default compact catalog carries when cues");
  const explicitBody = bodyView(await s.call("kdna.catalog", { ...budget, presentation: "body" }));
  assert.deepEqual(explicitBody.content, bodyReference("graph-cross.kdna").content, "explicit presentation:body matches CLI body view");
  assert.equal(explicitBody.fingerprint.snapshot_id, catalog.snapshot_id);
  const selection = { asset_id: catalog.asset.asset_id, asset_version: catalog.asset.asset_version, judgment_id: catalog.catalog[0].judgment_id };
  const selectedCompact = compactViewResult(await s.call("kdna.read", { ...budget, selection }));
  assert.deepEqual(selectedCompact.judgments.map(j => j.id), [selection.judgment_id]);
  assert.equal(selectedCompact.snapshot_id, catalog.snapshot_id);
  const selectedBody = bodyView(await s.call("kdna.read", { ...budget, selection, presentation: "body" }));
  const normalizeHandles = value => JSON.parse(JSON.stringify(value).replace(/"retained-handle:[0-9a-f-]{36}"/gu, '"retained-handle:<minted>"'));
  assert.deepEqual(normalizeHandles(selectedBody.content), normalizeHandles(bodyReference("graph-cross.kdna", selection).content));
  assert.equal(selectedBody.fingerprint.snapshot_id, catalog.snapshot_id);
  assert.ok(JSON.stringify(selectedCompact).length < JSON.stringify(selectedBody).length, "default compact kdna.read must be smaller than body view");
  const enveloped = ready(await s.call("kdna.catalog", { ...budget, presentation: "full" }));
  assert.deepEqual(enveloped.content.catalog.map(c => c.judgment_id), catalog.catalog.map(c => c.judgment_id));
  // No second copy of the full object travels beside the projected one: the
  // single text channel is the compact view, measurably smaller than the envelope.
  assert.ok(JSON.stringify(catalog).length < JSON.stringify(enveloped).length);
  for (const key of ["channel", "envelope", "contract", "receipt", "verification", "digests"]) assert.equal(Object.hasOwn(catalog, key), false, key);
  const status = decoded(await s.call("kdna.binding-status"));
  assert.equal(status.presentation_default, "body");
  assert.equal(status.catalog_presentation_default, "compact");
  assert.equal(status.read_presentation_default, "compact");
  assert.equal(status.body_view_contract, "kdna.read.model-view/0.2.0");
  await s.close();
});
test("the projected default carries the official reduced members and their handle ids", async t => {
  // A selection whose closure holds a non-selected judgment must deliver the
  // reduction verbatim: focus, core expression and the six markers stay,
  // the body is deferred, and the entry names the official handle it expands
  // through. Both default compact and explicit body views preserve them.
  const s = launch(t, { fixture: "graph-dedup-support.kdna" }); await s.initialize();
  const catalog = compactCatalogView(await s.call("kdna.catalog", budget));
  const selection = { asset_id: catalog.asset.asset_id, asset_version: catalog.asset.asset_version, judgment_id: catalog.catalog[0].judgment_id };
  const selectedCompact = compactViewResult(await s.call("kdna.read", { ...budget, selection }));
  const compactReduced = selectedCompact.related_judgments.filter(entry => entry.state === "reduced");
  assert.ok(compactReduced.length > 0, "compact default must carry reduced closure members");
  for (const entry of compactReduced) {
    assert.equal(typeof entry.handle_id, "string");
    assert.ok(entry.handle_id.startsWith("retained-handle:"));
    if (entry.deferred === true && entry.relation === "support") {
      assert.equal(entry.body, undefined);
    } else {
      assert.deepEqual(Object.keys(entry.body.markers).sort(), ["answer_kind", "boundaries", "exceptions", "form", "method_term", "undecided"]);
    }
  }
  const selected = bodyView(await s.call("kdna.read", { ...budget, selection, presentation: "body" }));
  const reduced = selected.content.closure.filter(entry => entry.state === "reduced");
  assert.ok(reduced.length > 0, "this fixture closes over a non-selected member");
  for (const entry of reduced) {
    assert.equal(entry.role, "judgment");
    assert.equal(entry.body_delivery, "deferred");
    assert.equal(typeof entry.handle_id, "string");
    assert.ok(entry.handle_id.startsWith("retained-handle:"));
    assert.deepEqual(Object.keys(entry.value.markers).sort(), ["answer_kind", "boundaries", "exceptions", "form", "method_term", "undecided"]);
  }
  // Each delivery mints its own handle identifiers, exactly like the CLI's own
  // runs do; everything else in the reduced surface must match the official
  // body default byte for byte, so only the minted identifier is normalized away.
  const normalize = value => JSON.parse(JSON.stringify(value).replace(/"retained-handle:[0-9a-f-]{36}"/gu, '"retained-handle:<minted>"'));
  assert.deepEqual(normalize(selected.content), normalize(bodyReference("graph-dedup-support.kdna", selection).content), "the reduced surface is exactly what the official CLI prints");
  await s.close();
});

test("operator-selected path without allow-read neither binds nor opens a nonexistent file", async t => {
  const s = launch(t, { argv: ["--asset", "/definitely-not-selected-or-readable.kdna"] });
  await s.initialize();
  assert.equal(decoded(await s.call("kdna.binding-status")).state, "unbound");
  assert.equal(decoded(await s.call("kdna.catalog", budget)).code, "MCP_BINDING_REQUIRED");
});

test("adapter rejects malformed selection/budget and all old arbitrary-path tools", async t => {
  const s = launch(t, { fixture: "graph-cross.kdna" }); await s.initialize();
  for (const value of [-1, 1.5, "100", null, 1000001]) assert.equal((await s.call("kdna.catalog", { budget_bytes: value })).error.code, -32602);
  for (const selection of [null, {}, { asset_id: "a", asset_version: "b", judgment_id: "c", approved: true }]) assert.equal((await s.call("kdna.read", { ...budget, selection })).error.code, -32602);
  for (const name of ["kdna.workspace-load", "kdna.workspace-status", "kdna.load", "kdna.discover"]) assert.equal((await s.call(name, { path: s.selected })).error.code, -32602);
  assert.equal((await s.rpc("tools/list", null)).error.code, -32602);
});

for (const fixture of ["graph-cross.kdna", "graph-same.kdna", "graph-method.kdna", "graph-asset.kdna", "graph-null.kdna", "graph-dedup-support.kdna"]) {
  test("official catalog and every canonical selection/mandatory closure stay exact: " + fixture, async t => {
    const s = launch(t, { fixture }); await s.initialize();
    // This matrix asserts the enveloped surface field by field, so every read
    // asks for it explicitly; the projected default is covered separately.
    const catalog = ready(await s.call("kdna.catalog", { ...budget, presentation: "full" }));
    assert.deepEqual(catalog.content, reference(fixture).content);
    let last;
    for (const item of catalog.content.catalog) {
      const selection = { asset_id: catalog.asset.asset_id, asset_version: catalog.asset.asset_version, judgment_id: item.judgment_id };
      last = ready(await s.call("kdna.read", { ...budget, selection, presentation: "full" }));
      const expected = reference(fixture, selection);
      for (const field of ["declarations", "catalog", "selected", "closure", "references", "relationships", "missing", "provenance"]) assert.deepEqual(last.content[field], expected.content[field]);
      assert.equal(last.snapshot_id, catalog.snapshot_id); assert.equal(last.receipt.host_epoch, catalog.receipt.host_epoch);
      const ids = new Set(last.content.closure.map(node => node.id));
      for (const ref of last.content.references.filter(ref => ref.mandatory)) assert.ok(ids.has(ref.target_node), ref.target_node);
      assert.deepEqual(last.states, expected.states);
      assert.equal(last.states.writer, "not_evaluated");
      assert.ok(["not_evaluated", "claimed_unverified"].includes(last.states.confirmation));
      assert.equal(last.states.action_authorization, "not_evaluated");
    }
    assert.deepEqual(ready(await s.call("kdna.catalog", { ...budget, presentation: "full" })).content.catalog, catalog.content.catalog);
    const pid = Number(last.receipt.host_epoch.split(":")[1]); await s.close(); absent(pid);
  });
}

test("issued handles expand only in the original official CLI process", async t => {
  const first = launch(t, { fixture: "graph-cross.kdna" }); await first.initialize();
  const catalog = ready(await first.call("kdna.catalog", { ...budget, presentation: "full" }));
  const selection = { asset_id: catalog.asset.asset_id, asset_version: catalog.asset.asset_version, judgment_id: catalog.content.catalog[0].judgment_id };
  const selected = ready(await first.call("kdna.read", { ...budget, selection, presentation: "full" }));
  assert.ok(selected.content.expansion_handles.length > 0);
  const handle = selected.content.expansion_handles[0];
  const expanded = ready(await first.call("kdna.expand", { ...budget, handle, presentation: "full" }));
  assert.equal(expanded.snapshot_id, selected.snapshot_id); assert.ok(expanded.content.closure.some(node => node.role === handle.target.kind && node.value.id === handle.target.id));
  const second = launch(t, { fixture: "graph-cross.kdna" }); await second.initialize(); ready(await second.call("kdna.catalog", { ...budget, presentation: "full" }));
  const foreign = await second.call("kdna.expand", { ...budget, handle });
  assert.equal(foreign.result.isError, true); assert.equal(decoded(foreign).diagnostic.code, "READ_HANDLE_STALE"); assert.equal(decoded(foreign).body, null);
  const tampered = await first.call("kdna.expand", { ...budget, handle: { ...handle, A: "sha256:" + "0".repeat(64) } });
  assert.equal(tampered.result.isError, true);
  assert.equal(ready(await first.call("kdna.catalog", { ...budget, presentation: "full" })).snapshot_id, selected.snapshot_id);
});

test("startup bytes remain fixed across original-file replacement; restart creates a new snapshot", async t => {
  const s = launch(t, { fixture: "graph-cross.kdna" }); await s.initialize();
  const before = ready(await s.call("kdna.catalog", { ...budget, presentation: "full" }));
  fs.writeFileSync(s.selected, "corrupted after operator binding");
  const after = ready(await s.call("kdna.catalog", { ...budget, presentation: "full" }));
  assert.equal(after.snapshot_id, before.snapshot_id); assert.deepEqual(after.digests, before.digests); assert.deepEqual(after.content, before.content);
  await s.close();
  const fresh = launch(t, { fixture: "graph-cross.kdna" }); await fresh.initialize();
  assert.notEqual(ready(await fresh.call("kdna.catalog", { ...budget, presentation: "full" })).snapshot_id, before.snapshot_id);
});

test("public rejection and no-body budget results remain explicit without invented content", async t => {
  const s = launch(t, { fixture: "graph-cross.kdna" }); await s.initialize();
  const none = await s.call("kdna.catalog", { budget_bytes: 0 }); assert.equal(none.result.isError, true); assert.notEqual(decoded(none).envelope?.status, "ready");
  const catalog = ready(await s.call("kdna.catalog", { ...budget, presentation: "full" }));
  const bad = await s.call("kdna.read", { ...budget, selection: { asset_id: catalog.asset.asset_id, asset_version: catalog.asset.asset_version, judgment_id: "j:not-present" } });
  assert.equal(bad.result.isError, true); assert.equal(decoded(bad).body, null); assert.equal(decoded(bad).body_bytes, 0); assert.equal(decoded(bad).status, "rejected"); assert.equal(decoded(bad).diagnostic.code, "READ_SELECTION_NOT_FOUND");
  const corrupt = launch(t, { fixture: "hostile-native-truncated.kdna" }); await corrupt.initialize();
  const refused = await corrupt.call("kdna.catalog", budget); assert.equal(refused.result.isError, true); assert.notEqual(decoded(refused).envelope?.status, "ready");
  const inspected = decoded(await corrupt.call("kdna.inspect")); assert.equal(inspected.status, "rejected");
});

test("task presentation preserves the official native admission rejection of damaged input", async t => {
  const s = launch(t, { fixture: "hostile-native-truncated.kdna" }); await s.initialize();
  const defaultResponse = await s.call("kdna.catalog", budget), fullResponse = await s.call("kdna.catalog", { ...budget, presentation: "full" });
  const taskResponse = await s.call("kdna.catalog", { ...budget, presentation: "task", view_budget_bytes: 1000000 });
  for (const response of [defaultResponse, fullResponse, taskResponse]) {
    assert.equal(response.result.isError, true);
    assert.deepEqual(Object.keys(response.result).sort(), ["content", "isError"]);
    assert.equal(response.result.content.length, 1); assert.equal(response.result.content[0].type, "text");
  }
  const full = decoded(fullResponse), view = decoded(taskResponse);
  assert.equal(full.contract.id, "kdna.section-bytes-node"); assert.equal(full.contract.version, "0.1.1-candidate");
  assert.equal(full.status, "rejected"); assert.equal(full.reason, "READ_CORE_INVALID"); assert.equal(full.stage, "input");
  assert.equal(full.snapshot, null); assert.equal(full.diagnostic, null);
  assert.equal(full.input_observation.input_byte_length, fs.statSync(path.join(fixtures, "hostile-native-truncated.kdna")).size);
  assert.ok(full.input_observation.access_ranges.length > 0);
  const causal = ({ request_id, ...value }) => value;
  assert.deepEqual(causal(decoded(defaultResponse)), causal(full));
  assert.deepEqual(causal(view.official_result), causal(full));
  assert.equal(view.status, "rejected"); assert.equal(view.audit, null); assert.equal(view.content, undefined);
  assert.equal(view.authorization.action_authorized, false);
  const short = await s.call("kdna.catalog", { ...budget, presentation: "task", view_budget_bytes: 1 });
  assert.equal(short.result.isError, true); assert.equal(decoded(short).code, "MCP_TASK_VIEW_BUDGET_EXCEEDED");
  assert.equal(decoded(short).official_result, undefined);
  assert.equal(decoded(await s.call("kdna.audit", { ...budget, audit_ref: "audit:not-issued" })).code, "MCP_REFERENCE_UNAVAILABLE");
  assert.equal(decoded(await s.call("kdna.binding-status")).state, "bound");
  await s.close();
});

test("technical inspection does not promote declared writer/read/action/Creation facts", async t => {
  const s = launch(t, { fixture: "graph-cross.kdna", env: { PATH: "/nonexistent-cli-path", NODE_PATH: "" } }); await s.initialize();
  const result = decoded(await s.call("kdna.inspect"));
  assert.equal(result.status, "accepted"); assert.equal(result.states.core, "valid");
  for (const state of ["writer", "confirmation", "read_permission", "action_authorization"]) assert.equal(result.states[state], "not_evaluated");
  assert.equal(result.content, undefined);
  const status = decoded(await s.call("kdna.binding-status")); assert.equal(status.creation_accepted, false); assert.equal(status.action_authorized, false);
});

test("overlapping and parallel reads queue safely per slot with identical snapshot and per-request error isolation", async t => {
  const s = launch(t, { fixture: "graph-cross.kdna" }); await s.initialize();
  // Fire overview, catalog, inspect, and a failing selection read in parallel
  const ovP = s.call("kdna.overview", {});
  const cat1P = s.call("kdna.catalog", budget);
  const cat2P = s.call("kdna.catalog", budget);
  const inspP = s.call("kdna.inspect", {});
  const [ovResp, cat1Resp, cat2Resp, inspResp] = await Promise.all([ovP, cat1P, cat2P, inspP]);
  assert.notEqual(ovResp.result.isError, true, JSON.stringify(ovResp));
  assert.equal(decoded(ovResp).overview, "kdna.read.overview/1.0.0");
  const cat1 = compactCatalogView(cat1Resp);
  const cat2 = compactCatalogView(cat2Resp);
  assert.equal(cat1.snapshot_id, cat2.snapshot_id);
  assert.equal(decoded(inspResp).status, "accepted");

  // Parallel kdna.read where one fails (READ_SELECTION_NOT_FOUND) must not poison sibling reads
  const validId = cat1.catalog[0].judgment_id;
  const asset = { asset_id: cat1.asset.asset_id, asset_version: cat1.asset.asset_version };
  const badReadP = s.call("kdna.read", { ...budget, selection: { ...asset, judgment_id: "j:missing-parallel" } });
  const goodReadP = s.call("kdna.read", { ...budget, selection: { ...asset, judgment_id: validId } });
  const ov2P = s.call("kdna.overview", { budget_strategy: "degrade" });
  const [badResp, goodResp, ov2Resp] = await Promise.all([badReadP, goodReadP, ov2P]);
  assert.equal(badResp.result.isError, true);
  assert.equal(decoded(badResp).diagnostic.code, "READ_SELECTION_NOT_FOUND");
  const goodRead = compactViewResult(goodResp);
  assert.equal(goodRead.snapshot_id, cat1.snapshot_id);
  assert.equal(decoded(ov2Resp).status, "ready");
  await s.close();
});

for (const method of ["tool", "notification"]) {
  test("real pending read cancellation closes the CLI and binding: " + method, async t => {
    const s = launch(t, { fixture: "graph-cross.kdna" }); await s.initialize();
    const previous = ready(await s.call("kdna.catalog", { ...budget, presentation: "full" }));
    const pending = s.call("kdna.catalog", budget);
    if (method === "tool") {
      const cancelled = s.call("kdna.cancel"); assert.equal(decoded(await cancelled).binding_closed, true);
    } else s.notify("notifications/cancelled", { requestId: 3 });
    const response = await pending;
    assert.equal(response.result.isError, true); assert.equal(decoded(response).code, "MCP_READ_CANCELLED");
    assert.equal(decoded(await s.call("kdna.catalog", budget)).code, "MCP_BINDING_CANCELLED");
    assert.equal(decoded(await s.call("kdna.cancel")).binding_closed, true);
    absent(Number(previous.receipt.host_epoch.split(":")[1]));
    await s.close();
  });
}

test("cancelling while multiple reads are queued aborts both active and queued requests cleanly", async t => {
  const s = launch(t, { fixture: "graph-cross.kdna" }); await s.initialize();
  const r1 = s.call("kdna.catalog", budget);
  const r2 = s.call("kdna.overview", {});
  const r3 = s.call("kdna.catalog", budget);
  const cancelResp = await s.call("kdna.cancel");
  assert.equal(decoded(cancelResp).binding_closed, true);
  for (const resp of await Promise.all([r1, r2, r3])) {
    if (resp.result.isError) {
      assert.ok(["MCP_READ_CANCELLED", "MCP_BINDING_CANCELLED"].includes(decoded(resp).code), JSON.stringify(resp));
    }
  }
  await s.close();
});

test("EOF waits for the accepted read and releases its real CLI child", async t => {
  const s = launch(t, { fixture: "graph-cross.kdna" }); await s.initialize();
  const pending = s.call("kdna.catalog", { ...budget, presentation: "full" }); s.child.stdin.end();
  const value = ready(await pending); await s.close(); absent(Number(value.receipt.host_epoch.split(":")[1]));
});

test("SIGTERM and a broken output pipe terminate without private snapshot survivors", async t => {
  const s = launch(t, { fixture: "graph-cross.kdna" }); await s.initialize();
  const catalog = ready(await s.call("kdna.catalog", { ...budget, presentation: "full" })); s.child.kill("SIGTERM");
  await s.close(); absent(Number(catalog.receipt.host_epoch.split(":")[1]));
  const broken = launch(t, { fixture: "graph-cross.kdna" });
  broken.child.stdout.destroy();
  broken.raw(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: init }) + "\n");
  await broken.close(1);
});

test("malformed UTF-8/JSON and over-limit stdio inputs fail boundedly", async t => {
  const s = launch(t); s.raw(Buffer.from([0xff, 10]));
  await s.initialize(); assert.equal(s.received[0].error.code, -32700);
  const large = launch(t); large.raw(Buffer.alloc(1048577, 120)); large.child.stdin.end(); await large.close(1);
});

test("operator binding resolves valid symlinks safely while rejecting dangling links, non-kdna links, traversal, directories, and relative files", async t => {
  const temporary = makeCanonicalTempRoot("binding-policy-"); t.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
  const target = path.join(temporary, "data.kdna"); fs.copyFileSync(path.join(fixtures, "graph-cross.kdna"), target);
  const validLink = path.join(temporary, "valid-link.kdna"); fs.symlinkSync(target, validLink);
  const json = path.join(temporary, "data.json"); fs.copyFileSync(target, json);
  const linkToJson = path.join(temporary, "evil-link.kdna"); fs.symlinkSync(json, linkToJson);
  const danglingLink = path.join(temporary, "dangling.kdna"); fs.symlinkSync(path.join(temporary, "missing.kdna"), danglingLink);
  const traversalPath = `${temporary}${path.sep}sub${path.sep}..${path.sep}data.kdna`;

  // Valid symlink to a real .kdna file succeeds safely via realpathSync + O_NOFOLLOW
  const ok = launch(t, { argv: ["--asset", validLink, "--allow-read"] });
  await ok.initialize();
  const cat = compactCatalogView(await ok.call("kdna.catalog", budget));
  assert.ok(cat.catalog.length > 0);
  await ok.close();

  for (const selected of [linkToJson, danglingLink, traversalPath, temporary, json, "./relative.kdna"]) {
    const s = launch(t, { argv: ["--asset", selected, "--allow-read"] }); await s.close(2);
  }
});


test("kdna.read validates declared flat schema and preserves strict legacy selection either/or semantics", async t => {
  const { default: Ajv } = await import("ajv");
  const s = launch(t, { fixture: "graph-cross.kdna" }); await s.initialize();
  const declared = (await s.rpc("tools/list")).result.tools.find(tool => tool.name === "kdna.read").inputSchema;
  const validate = new Ajv({ allErrors: true, strict: false }).compile(declared);
  const catalog = ready(await s.call("kdna.catalog", { ...budget, presentation: "full" }));
  const asset = { asset_id: catalog.asset.asset_id, asset_version: catalog.asset.asset_version };
  const ids = catalog.content.catalog.map(item => item.judgment_id);
  assert.ok(ids.length >= 2, "the fixture must carry at least two judgments for this matrix");
  // New slim advertised schema accepts flat judgment_ids (and rejects invalid arrays/unknown keys)
  for (const [label, flatArgs, expected] of [
    ["flat single id array", { judgment_ids: [ids[0]] }, true],
    ["flat two id array with presentation", { judgment_ids: ids.slice(0, 2), presentation: "full" }, true],
    ["flat empty array", { judgment_ids: [] }, false],
    ["flat duplicate ids", { judgment_ids: [ids[0], ids[0]] }, false],
    ["flat 65 ids", { judgment_ids: Array.from({ length: 65 }, (_, index) => "j:" + index) }, false],
    ["flat unknown key", { judgment_ids: [ids[0]], approved: true }, false],
  ]) {
    assert.equal(validate(flatArgs), expected, "declared schema: " + label);
    const response = await s.call("kdna.read", flatArgs);
    const refused = Boolean(response.error);
    if (refused) assert.equal(response.error.code, -32602, "refusal code: " + label);
    else assert.notEqual(response.result.isError, true, "runtime accepted then failed downstream: " + label);
    assert.equal(!refused, expected, "runtime acceptance: " + label);
  }
  // Legacy nested selection object continues to enforce exact either/or key presence at runtime
  const cases = [
    ["legacy single id", { ...asset, judgment_id: ids[0] }, true],
    ["plural one id", { ...asset, judgment_ids: [ids[0]] }, true],
    ["plural two ids", { ...asset, judgment_ids: ids.slice(0, 2) }, true],
    ["null single beside valid plural", { ...asset, judgment_id: null, judgment_ids: [ids[0]] }, false],
    ["null plural beside valid single", { ...asset, judgment_id: ids[0], judgment_ids: null }, false],
    ["empty plural array", { ...asset, judgment_ids: [] }, false],
    ["plural wrong type", { ...asset, judgment_ids: ids[0] }, false],
    ["single wrong type", { ...asset, judgment_id: 7 }, false],
    ["both keys valid", { ...asset, judgment_id: ids[0], judgment_ids: [ids[1]] }, false],
    ["duplicate ids", { ...asset, judgment_ids: [ids[0], ids[0]] }, false],
    ["sixty-five ids", { ...asset, judgment_ids: Array.from({ length: 65 }, (_, index) => "j:" + index) }, false],
    ["unknown selection key", { ...asset, judgment_id: ids[0], approved: true }, false],
    ["missing asset_version", { asset_id: asset.asset_id, judgment_id: ids[0] }, false],
  ];
  for (const [label, selection, expected] of cases) {
    const response = await s.call("kdna.read", { ...budget, selection });
    const refused = Boolean(response.error);
    if (refused) assert.equal(response.error.code, -32602, "refusal code: " + label);
    else assert.notEqual(response.result.isError, true, "runtime accepted then failed downstream: " + label);
    assert.equal(!refused, expected, "runtime acceptance: " + label);
  }
  await s.close();
});

test("all five guide command vectors launch the actual local stdio candidate",async t=>{
  const matrix=JSON.parse(fs.readFileSync(path.join(root,"../docs/agent-support-matrix.json"),"utf8"));
  const fence=String.fromCharCode(96).repeat(3);
  for(const agent of matrix.agents) await t.test(agent.id,async t=>{
    const guide=fs.readFileSync(path.join(root,"..",agent.guide),"utf8");
    const match=guide.match(new RegExp(fence+"json\\s*\\n([\\s\\S]*?)\\n"+fence));
    const vector=JSON.parse(match[1]);
    const args=vector.args.map(value=>value==="/absolute/installed/mcp-server/bin/kdna-mcp.mjs"?server:value==="/absolute/selected.kdna"?path.join(fixtures,"graph-cross.kdna"):value);
    assert.equal(args.shift(),server);
    const s=launch(t,{argv:args}); await s.initialize();
    assert.equal(decoded(await s.call("kdna.binding-status")).state,"bound");
    compactCatalogView(await s.call("kdna.catalog",budget)); await s.close();
  });
});

for (const fixture of ["graph-cross.kdna", "graph-same.kdna", "graph-method.kdna", "graph-asset.kdna", "graph-null.kdna", "graph-dedup-support.kdna"]) {
  test("opt-in task carries the complete catalog, authored closure and past audit: " + fixture, async t => {
    const { reconstructTaskContent } = await import(pathToFileURL(path.join(path.dirname(server), "task-content.mjs")));
    const s = launch(t, { fixture }); await s.initialize();
    const task = { ...budget, presentation: "task", view_budget_bytes: 1000000 };
    const response = await s.call("kdna.catalog", task), catalog = decoded(response);
    assert.notEqual(response.result.isError, true, JSON.stringify(catalog));
    assert.equal(catalog.status, "catalog_only");
    assert.deepEqual(Object.keys(response.result), ["content"]);
    assert.equal(response.result.content.length, 1); assert.equal(response.result.content[0].type, "text");
    const fullCatalog = ready(await s.call("kdna.audit", { ...budget, audit_ref: catalog.audit.audit_ref }));
    assert.deepEqual(catalog.content.catalog, fullCatalog.content.catalog);
    const selection = { asset_id: catalog.asset.asset_id, asset_version: catalog.asset.asset_version, judgment_ids: catalog.content.catalog.map(c => c.judgment_id) };
    const chosen = await s.call("kdna.read", { ...task, selection }), view = decoded(chosen);
    assert.notEqual(chosen.result.isError, true, JSON.stringify(view)); assert.equal(view.status, "ready");
    const auditResponse = await s.call("kdna.audit", { ...budget, audit_ref: view.audit.audit_ref }), audit = ready(auditResponse);
    const restored = reconstructTaskContent({ content: view.content, content_aliases: view.content_aliases });
    for (const field of ["declarations", "catalog", "selected", "closure", "references", "relationships", "missing", "provenance", "asset_capability"]) assert.deepEqual(restored[field], audit.content[field]);
    for (const field of ["asset", "tuple", "snapshot_id", "digests", "states", "diagnostics", "omissions", "assessment"]) assert.deepEqual(view[field], audit[field]);
    assert.equal(view.audit.full_result_bytes, Buffer.byteLength(auditResponse.result.content[0].text));
    assert.ok(Buffer.byteLength(chosen.result.content[0].text) < view.audit.full_result_bytes, "measure every visible channel, with no full structuredContent copy");
    assert.equal(view.authorization.action_authorized, false);
    const pid = Number(audit.receipt.host_epoch.split(":")[1]);
    const expansion = view.content.expansion_handles?.[0];
    if (expansion) {
      const expanded = decoded(await s.call("kdna.expand", { ...task, handle_ref: expansion.handle_ref }));
      assert.equal(expanded.status, "ready"); assert.equal(expanded.snapshot_id, view.snapshot_id);
      const other = launch(t, { fixture }); await other.initialize();
      assert.equal(decoded(await other.call("kdna.expand", { ...task, handle_ref: expansion.handle_ref })).code, "MCP_REFERENCE_UNAVAILABLE");
      assert.equal(decoded(await other.call("kdna.audit", { ...budget, audit_ref: view.audit.audit_ref })).code, "MCP_REFERENCE_UNAVAILABLE");
    }
    assert.equal(decoded(await s.call("kdna.audit", { budget_bytes: 0, audit_ref: view.audit.audit_ref })).code, "MCP_AUDIT_BUDGET_EXCEEDED");
    decoded(await s.call("kdna.cancel"));
    assert.equal(decoded(await s.call("kdna.audit", { ...budget, audit_ref: view.audit.audit_ref })).code, "MCP_BINDING_CANCELLED");
    await s.close(); absent(pid);
  });
}

test("presentation and short-reference validation stays strict across core and legacy tools; the projected default stays compatible", async t => {
  const s = launch(t, { fixture: "graph-cross.kdna" }); await s.initialize();
  const matrix = [
    ["kdna.overview", [
      [{}, true], [{ asset_id: "asset:bytes" }, true], [{ artifact_digest: "sha256:abc" }, true],
      [{ budget_bytes: 32768, budget_strategy: "degrade" }, true], [{ budget_strategy: "strict" }, true],
      [{ budget_strategy: "invalid" }, false], [{ presentation: "body" }, false], [{ path: "/other.kdna" }, false],
    ]],
    ["kdna.overview_all", [
      [{}, true], [{ budget_bytes: 32768, budget_strategy: "degrade" }, true], [{ budget_strategy: "strict" }, true],
      [{ asset_id: "asset:bytes" }, false], [{ budget_strategy: "invalid" }, false], [{ presentation: "body" }, false],
    ]],
    ["kdna.catalog", [
      [{}, true], [{ view: "catalog" }, true], [{ view: "overview" }, true], [{ view: "invalid" }, false],
      [{ view: "overview", presentation: "body" }, false], [{ view: "overview", budget_strategy: "degrade" }, true],
      [{ presentation: "body" }, true], [{ presentation: "full" }, true], [{ presentation: "task", view_budget_bytes: 0 }, true],
      [{ presentation: "task" }, false], [{ view_budget_bytes: 1 }, false], [{ presentation: "full", view_budget_bytes: 1 }, false],
      [{ presentation: "body", view_budget_bytes: 1 }, false], [{ budget_bytes: 200000 }, true],
      [{ budget_bytes: 20000, budget_strategy: "degrade" }, true], [{ budget_bytes: 20000, presentation: "body", budget_strategy: "degrade" }, true],
      [{ budget_bytes: 20000, presentation: "full", budget_strategy: "degrade" }, false],
      [{ budget_bytes: 20000, presentation: "task", view_budget_bytes: 20000, budget_strategy: "degrade" }, false],
      [{ budget_bytes: 20000, presentation: "full", budget_strategy: "strict" }, true], [budget, true],
      [{ ...budget, presentation: "body" }, true], [{ ...budget, presentation: "full" }, true],
      [{ ...budget, presentation: "task", view_budget_bytes: 0 }, true], [{ ...budget, presentation: "task" }, false],
      [{ ...budget, view_budget_bytes: 1 }, false], [{ ...budget, presentation: "full", view_budget_bytes: 1 }, false],
      [{ ...budget, presentation: "body", view_budget_bytes: 1 }, false], [{ ...budget, presentation: null }, false],
      [{ ...budget, presentation: "unknown" }, false], [{ ...budget, presentation: "task", view_budget_bytes: 1000001 }, false],
    ]],
    ["kdna.expand", [
      [{ ...budget, handle: {} }, true], [{ ...budget, handle_ref: "handle:missing" }, true],
      [{ ...budget, handle_id: "retained-handle:missing" }, true], [{ ...budget, expand_target: "example:origins" }, true],
      [{ ...budget, expand_target: "invalid-no-colon" }, false], [{ ...budget, expand_target: "BadKind:origins" }, false],
      [{ ...budget, handle: {}, handle_ref: "handle:missing" }, false],
      [{ ...budget, handle_id: "retained-handle:a", expand_target: "example:origins" }, false],
      [{ ...budget, handle: null, handle_ref: "handle:missing" }, false], [{ ...budget }, false],
      [{ ...budget, handle_ref: 1 }, false], [{ ...budget, handle: {}, presentation: "body" }, true],
      [{ ...budget, handle_id: "retained-handle:missing", budget_strategy: "degrade" }, true],
      [{ ...budget, handle_id: "retained-handle:missing", presentation: "full", budget_strategy: "degrade" }, false],
      [{ ...budget, handle: {}, presentation: "unknown" }, false],
    ]],
    ["kdna.audit", [
      [{ ...budget, audit_ref: "audit:missing" }, true], [{ ...budget, audit_ref: "audit:missing", path: "/other.kdna" }, false],
      [{ ...budget, audit_ref: "" }, false], [{ ...budget, audit_ref: "audit:missing", presentation: "task" }, false],
    ]],
  ];
  for (const [name, cases] of matrix) {
    for (const [args, expected] of cases) {
      const response = await s.call(name, args);
      assert.equal(!response.error, expected, JSON.stringify({ name, args }));
      if (response.error) assert.equal(response.error.code, -32602);
    }
  }
  const original = compactCatalogView(await s.call("kdna.catalog", budget)), explicitBody = bodyView(await s.call("kdna.catalog", { ...budget, presentation: "body" }));
  assert.deepEqual(original.catalog.map(c => c.judgment_id), explicitBody.content.catalog.map(c => c.judgment_id));
  assert.equal(original.snapshot_id, explicitBody.fingerprint.snapshot_id);
  const enveloped = ready(await s.call("kdna.catalog", { ...budget, presentation: "full" }));
  assert.deepEqual(enveloped.content.catalog.map(c => c.judgment_id), original.catalog.map(c => c.judgment_id));
  assert.equal(enveloped.snapshot_id, original.snapshot_id);
  assert.ok(explicitBody.fingerprint.omitted.envelope.includes("states"));
  const low = decoded(await s.call("kdna.catalog", { budget_bytes: 0, presentation: "task", view_budget_bytes: 1000000 }));
  assert.equal(low.status, "rejected"); assert.equal(low.audit, null); assert.ok(low.official_result);
  assert.equal(decoded(await s.call("kdna.catalog", { ...budget, presentation: "task", view_budget_bytes: 0 })).code, "MCP_TASK_VIEW_BUDGET_EXCEEDED");
  const missing = decoded(await s.call("kdna.read", { ...budget, presentation: "task", view_budget_bytes: 1000000, selection: { asset_id: enveloped.asset.asset_id, asset_version: enveloped.asset.asset_version, judgment_id: "j:missing" } }));
  assert.equal(missing.status, "rejected"); assert.equal(missing.official_result.diagnostic.code, "READ_SELECTION_NOT_FOUND"); assert.equal(missing.audit, null);
  await s.close();
});

test("operator-bound --password-file unlocks password-protected .kdna assets across inspect, catalog, and read while rejecting missing or wrong passwords cleanly", async t => {
  const tempRoot = makeCanonicalTempRoot("agent-stdio-protected-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const passFile = path.join(tempRoot, "passphrase.txt");
  const wrongPassFile = path.join(tempRoot, "wrong-passphrase.txt");
  const lockedFile = path.join(tempRoot, "locked.kdna");
  fs.writeFileSync(passFile, "correct-horse-battery-staple\n", { mode: 0o600 });
  fs.writeFileSync(wrongPassFile, "wrong-passphrase\n", { mode: 0o600 });

  const protectRun = spawnSync(
    process.execPath,
    [cli, "protect", path.join(fixtures, "graph-cross.kdna"), "--output", lockedFile, "--password-file", passFile],
    { encoding: "utf8" }
  );
  assert.equal(protectRun.status, 0, protectRun.stderr || protectRun.stdout);

  // 1. Bound without --password-file: inspect and catalog report KDNA_PASSWORD_REQUIRED with --password-file guidance
  const noPass = launch(t, { argv: ["--asset", lockedFile, "--allow-read"] });
  await noPass.initialize();
  const inspectLocked = decoded(await noPass.call("kdna.inspect"));
  assert.equal(inspectLocked.status, "rejected");
  assert.equal(inspectLocked.code, "KDNA_PASSWORD_REQUIRED");
  assert.match(inspectLocked.next ?? inspectLocked.hint ?? "", /--password-file/);
  const catNoPassResp = await noPass.call("kdna.catalog", budget);
  assert.equal(catNoPassResp.result.isError, true);
  const catNoPass = decoded(catNoPassResp);
  assert.equal(catNoPass.code, "KDNA_PASSWORD_REQUIRED");
  assert.match(catNoPass.next ?? catNoPass.hint ?? "", /--password-file/);
  await noPass.close();

  // 2. Bound with --password-file: inspect, catalog, and read succeed across body and full presentations
  const withPass = launch(t, { argv: ["--asset", lockedFile, "--allow-read", "--password-file", passFile] });
  await withPass.initialize();
  const inspectUnlocked = decoded(await withPass.call("kdna.inspect"));
  assert.equal(inspectUnlocked.status, "accepted");
  assert.equal(inspectUnlocked.protection?.status ?? inspectUnlocked.states?.protection, "unlocked");
  const catalog = compactCatalogView(await withPass.call("kdna.catalog", budget));
  assert.ok(catalog.catalog_routing_summary, "protected catalog preserves catalog_routing_summary");
  const catalogBody = bodyView(await withPass.call("kdna.catalog", { ...budget, presentation: "body" }));
  assert.deepEqual(catalogBody.content, bodyReference("graph-cross.kdna").content);
  const selection = {
    asset_id: catalog.asset.asset_id,
    asset_version: catalog.asset.asset_version,
    judgment_id: catalog.catalog[0].judgment_id,
  };
  const readCompact = compactViewResult(await withPass.call("kdna.read", { ...budget, selection }));
  assert.deepEqual(readCompact.judgments.map(j => j.id), [selection.judgment_id]);
  const readBody = bodyView(await withPass.call("kdna.read", { ...budget, selection, presentation: "body" }));
  assert.deepEqual(readBody.content.selected, bodyReference("graph-cross.kdna", selection).content.selected);
  assert.equal(readBody.content.declarations[0].value.encryption.profile, "kdna.envelope.aead");
  assert.equal(readBody.content.declarations[0].value.entitlement.profile, "password");
  const readFull = ready(await withPass.call("kdna.read", { ...budget, selection, presentation: "full" }));
  assert.equal(readFull.status, "ready");
  await withPass.close();

  // 3. Bound with wrong --password-file: returns PROTECTION_AUTHENTICATION_FAILED
  const wrongPass = launch(t, { argv: ["--asset", lockedFile, "--allow-read", "--password-file", wrongPassFile] });
  await wrongPass.initialize();
  const catWrongResp = await wrongPass.call("kdna.catalog", budget);
  assert.equal(catWrongResp.result.isError, true);
  const catWrong = decoded(catWrongResp);
  assert.ok(
    catWrong.code === "PROTECTION_AUTHENTICATION_FAILED" || catWrong.reason === "PROTECTION_AUTHENTICATION_FAILED",
    JSON.stringify(catWrong)
  );
  await wrongPass.close();

  // 4. Invalid --password-file / --password-fd startup combinations fail with exit code 2
  for (const badArgs of [
    ["--password-file", passFile],
    ["--asset", lockedFile, "--allow-read", "--password-file"],
    ["--asset", lockedFile, "--allow-read", "--password-fd", "2"],
    ["--asset", lockedFile, "--allow-read", "--password-file", passFile, "--password-fd", "3"],
  ]) {
    const bad = spawnSync(process.execPath, [server, ...badArgs], { encoding: "utf8" });
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /MCP_ARGUMENT_INVALID/);
  }
});

test("operator credentials stay attached to each asset in a multi-asset binding", async t => {
  const directory = makeCanonicalTempRoot("agent-stdio-bound-credentials-");
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const materials = ["graph-cross.kdna", "graph-asset.kdna"].map((name, index) => {
    const plain = path.join(fixtures, name);
    const locked = path.join(directory, `locked-${index}.kdna`);
    const passphrase = `synthetic password for fixture ${index}`;
    const passFile = path.join(directory, `credential-${index}.txt`);
    fs.writeFileSync(passFile, passphrase, { mode: 0o600 });
    const result = spawnSync(process.execPath, [cli, "protect", plain, "--output", locked, "--password-file", passFile], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return { plain, locked, passFile, passphrase };
  });
  const [first, second] = materials;
  for (const protectedSecond of [false, true]) {
    const argv = ["--asset", first.locked, "--asset-password-file", first.passFile, "--asset", protectedSecond ? second.locked : second.plain];
    const extraFds = protectedSecond ? [fs.openSync(second.passFile, "r")] : [];
    if (protectedSecond) argv.push("--asset-password-fd", "3");
    let session;
    try {
      session = launch(t, { argv: [...argv, "--allow-read"], extraFds });
    } finally {
      for (const fd of extraFds) fs.closeSync(fd);
    }
    await session.initialize();
    const catalogs = decoded(await session.call("kdna.catalog_all"));
    assert.equal(catalogs.status, "catalog_all");
    assert.deepEqual(catalogs.assets.map(asset => asset.asset_id), ["asset:bytes", "asset:teaching"]);
    for (const asset of catalogs.assets) {
      const identity = asset.catalog.asset;
      const selection = { asset_id: identity.asset_id, asset_version: identity.asset_version, judgment_id: asset.catalog.catalog[0].judgment_id };
      const response = compactViewResult(await session.call("kdna.read", { ...budget, selection }));
      assert.equal(response.judgments[0].id, selection.judgment_id);
      for (const { passFile, passphrase } of materials) {
        assert.ok(!JSON.stringify(response).includes(passFile));
        assert.ok(!JSON.stringify(response).includes(passphrase));
      }
    }
    await session.call("kdna.cancel");
    assert.equal(decoded(await session.call("kdna.catalog_all")).code, "MCP_BINDING_CANCELLED");
    await session.close();
  }

  const wrong = launch(t, { argv: ["--asset", second.plain, "--asset", first.locked,
    "--asset-password-file", second.passFile, "--allow-read"] });
  await wrong.initialize();
  const denied = await wrong.call("kdna.catalog_all");
  assert.equal(denied.result.isError, true);
  assert.equal(decoded(denied).assets, undefined);
  await wrong.close();

  for (const argv of [
    ["--asset-password-file", first.passFile, "--asset", first.locked, "--allow-read"],
    ["--asset", first.locked, "--asset-password-file", first.passFile],
    ["--asset", first.locked, "--asset-password-file", first.passFile, "--asset-password-fd", "3", "--allow-read"],
    ["--asset", first.locked, "--asset-password-file", first.passFile, "--password-file", second.passFile, "--allow-read"],
  ]) {
    const result = spawnSync(process.execPath, [server, ...argv], { encoding: "utf8" });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /MCP_ARGUMENT_INVALID/);
  }
});

test("kdna.catalog supports omitted budget_bytes and budgets default body view against projected size for >200KB raw catalogs", async t => {
  const tempRoot = makeCanonicalTempRoot("agent-stdio-large-catalog-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const seed = JSON.parse(fs.readFileSync(path.join(fixtures, "seed.authored.json"), "utf8"));
  const template = seed.payload.judgments[1];
  for (let i = 3; i < 180; i++) {
    const clone = structuredClone(template);
    clone.id = `j:scale-${i}`;
    clone.focus = `How should this synthetic large-catalog system handle decision ${i} without truncating mandatory boundaries?`;
    clone.method.components[0].id = `component:${i}`;
    clone.result_contract.id = `result-contract:${i}`;
    clone.result.contract_ref = `result-contract:${i}`;
    seed.payload.judgments.push(clone);
    seed.payload.reading_order.push(clone.id);
  }
  const authoredPath = path.join(tempRoot, "large-catalog.authored.json");
  const assetPath = path.join(tempRoot, "large-catalog.kdna");
  fs.writeFileSync(authoredPath, JSON.stringify(seed));
  const createRun = spawnSync(
    process.execPath,
    [cli, "create", authoredPath, "--output", assetPath, "--allow-create"],
    { encoding: "utf8", timeout: 30000 }
  );
  assert.equal(createRun.status, 0, createRun.stderr || createRun.stdout);

  const s = launch(t, { argv: ["--asset", assetPath, "--allow-read"] });
  await s.initialize();

  // Verify the declared tools/list schema documents optional budget_bytes with default 1000000
  const catalogTool = (await s.rpc("tools/list")).result.tools.find(tool => tool.name === "kdna.catalog");
  assert.equal(catalogTool.inputSchema.required, undefined);
  assert.equal(catalogTool.inputSchema.properties.budget_bytes.default, 1000000);
  assert.match(catalogTool.description, /budget_bytes is optional/i);

  // Confirm raw full envelope genuinely exceeds 200,000 bytes (reproducing the >200KB catalog trap)
  const fullOmitted = await s.call("kdna.catalog", { presentation: "full" });
  const fullEnvelope = ready(fullOmitted);
  const fullBytes = Buffer.byteLength(fullOmitted.result.content[0].text, "utf8");
  assert.ok(fullBytes > 200000, `expected raw catalog > 200000 bytes, got ${fullBytes}`);
  assert.equal(fullEnvelope.content.catalog.length, 180);

  // 1. Omitted budget_bytes succeeds in default compact presentation (and explicit body presentation)
  const compactOmittedResp = await s.call("kdna.catalog", {});
  const compactOmitted = compactCatalogView(compactOmittedResp);
  const compactBytes = Buffer.byteLength(compactOmittedResp.result.content[0].text, "utf8");
  assert.equal(compactOmitted.catalog.length, 180);
  assert.ok(compactBytes < 200000, `expected projected compact < 200000 bytes, got ${compactBytes}`);

  const bodyOmittedResp = await s.call("kdna.catalog", { presentation: "body" });
  const bodyOmitted = bodyView(bodyOmittedResp);
  const bodyBytes = Buffer.byteLength(bodyOmittedResp.result.content[0].text, "utf8");
  assert.equal(bodyOmitted.content.catalog.length, 180);
  assert.ok(bodyBytes < 200000, `expected projected body < 200000 bytes, got ${bodyBytes}`);

  // 2. Explicit budget_bytes: 200000 succeeds in default compact & explicit body presentation even though raw > 200000
  const compact200kResp = await s.call("kdna.catalog", { budget_bytes: 200000 });
  const compact200k = compactCatalogView(compact200kResp);
  assert.deepEqual(compact200k.catalog, compactOmitted.catalog);
  assert.equal(compact200k.snapshot_id, compactOmitted.snapshot_id);
  const body200kResp = await s.call("kdna.catalog", { budget_bytes: 200000, presentation: "body" });
  const body200k = bodyView(body200kResp);
  assert.deepEqual(body200k.content, bodyOmitted.content);
  assert.equal(body200k.fingerprint.snapshot_id, bodyOmitted.fingerprint.snapshot_id);

  // 3. Explicit presentation: "full" with budget_bytes: 200000 still fails closed (READ_BUDGET_INSUFFICIENT)
  const full200kResp = await s.call("kdna.catalog", { budget_bytes: 200000, presentation: "full" });
  assert.equal(full200kResp.result.isError, true);
  assert.equal(decoded(full200kResp).envelope.status, "rejected");
  assert.ok(decoded(full200kResp).envelope.diagnostics.some(d => d.code === "READ_BUDGET_INSUFFICIENT"));

  // 4. Omitted budget_bytes also works with presentation: "task" when view_budget_bytes is supplied
  const taskOmittedResp = await s.call("kdna.catalog", { presentation: "task", view_budget_bytes: 1000000 });
  const taskOmitted = decoded(taskOmittedResp);
  assert.notEqual(taskOmittedResp.result.isError, true, JSON.stringify(taskOmitted));
  assert.equal(taskOmitted.status, "catalog_only");
  assert.equal(taskOmitted.content.catalog.length, 180);

  // 5. Projected body view still enforces caller budget_bytes fail-closed (no partial content)
  const tooSmallResp = await s.call("kdna.catalog", { budget_bytes: 100 });
  assert.equal(tooSmallResp.result.isError, true);
  assert.equal(decoded(tooSmallResp).code, "MCP_BODY_VIEW_BUDGET_EXCEEDED");
  assert.equal(decoded(tooSmallResp).content, undefined);

  // 6. Zero budget still fails closed via official Read (either no_body_control or rejected envelope)
  const zeroResp = await s.call("kdna.catalog", { budget_bytes: 0 });
  assert.equal(zeroResp.result.isError, true);
  const zeroBody = decoded(zeroResp);
  assert.notEqual(zeroBody.envelope?.status, "ready");
  assert.ok(zeroBody.channel === "no_body_control" || zeroBody.envelope?.status === "rejected", JSON.stringify(zeroBody));

  await s.close();
});

test("repeatable --asset explicit allowlist supports kdna.catalog_all, asset_id-routed kdna.read/expand/audit, cross-asset isolation, and full revocation", async t => {
  const tempRoot = makeCanonicalTempRoot("agent-stdio-multi-asset-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const assetA = path.join(tempRoot, "cross.kdna");
  const assetB = path.join(tempRoot, "teaching.kdna");
  fs.copyFileSync(path.join(fixtures, "graph-cross.kdna"), assetA);
  fs.copyFileSync(path.join(fixtures, "graph-asset.kdna"), assetB);

  const s = launch(t, { argv: ["--asset", assetA, "--asset", assetB, "--allow-read"] });
  await s.initialize();

  // 1. binding-status reports both operator-bound files and no action authority
  const status = decoded(await s.call("kdna.binding-status"));
  assert.equal(status.state, "bound");
  assert.equal(status.bound_asset_count, 2);
  assert.deepEqual(status.bound_assets.map(a => a.file_name), ["cross.kdna", "teaching.kdna"]);
  assert.equal(status.action_authorized, false);

  // 2. kdna.catalog without asset_id on multi-asset bindings lists all explicitly operator-bound assets' catalogs
  const multiCatalogDefault = await s.call("kdna.catalog", {});
  assert.notEqual(multiCatalogDefault.result.isError, true, JSON.stringify(multiCatalogDefault));
  const multiCatalogBody = decoded(multiCatalogDefault);
  assert.equal(multiCatalogBody.status, "catalog_all");
  assert.equal(multiCatalogBody.bound_asset_count, 2);
  assert.deepEqual(multiCatalogBody.assets.map(a => a.asset_id), ["asset:bytes", "asset:teaching"]);

  // 3. kdna.catalog_all rejects path/discovery arguments via schema/runtime check
  for (const badArgs of [{ path: assetA }, { cwd: tempRoot }, { allow_read: true }]) {
    assert.equal((await s.call("kdna.catalog_all", badArgs)).error.code, -32602);
  }

  // 4. kdna.catalog_all returns both catalogs in default compact presentation (and explicit body matches CLI references)
  const allCompactResp = await s.call("kdna.catalog_all", {});
  assert.notEqual(allCompactResp.result.isError, true, JSON.stringify(allCompactResp));
  const allCompact = decoded(allCompactResp);
  assert.equal(allCompact.status, "catalog_all");
  assert.equal(allCompact.presentation, "compact");
  assert.equal(allCompact.bound_asset_count, 2);
  assert.equal(allCompact.action_authorized, false);
  assert.deepEqual(allCompact.assets.map(a => a.asset_id), ["asset:bytes", "asset:teaching"]);
  assert.equal(allCompact.assets[0].catalog.compact, "kdna.read.compact/1.2.0");
  assert.equal(allCompact.assets[1].catalog.compact, "kdna.read.compact/1.2.0");
  assert.deepEqual(allCompact.assets[0].catalog.catalog.map(c => c.judgment_id), bodyReference("graph-cross.kdna").content.catalog.map(c => c.judgment_id));
  assert.deepEqual(allCompact.assets[1].catalog.catalog.map(c => c.judgment_id), bodyReference("graph-asset.kdna").content.catalog.map(c => c.judgment_id));
  const allBody = decoded(await s.call("kdna.catalog_all", { presentation: "body" }));
  assert.deepEqual(allBody.assets[0].catalog.content, bodyReference("graph-cross.kdna").content);
  assert.deepEqual(allBody.assets[1].catalog.content, bodyReference("graph-asset.kdna").content);

  // 5. kdna.catalog_all enforces caller budget_bytes fail-closed (no partial result)
  const smallAll = await s.call("kdna.catalog_all", { budget_bytes: 50 });
  assert.equal(smallAll.result.isError, true);
  assert.equal(decoded(smallAll).code, "MCP_BODY_VIEW_BUDGET_EXCEEDED");
  assert.equal(decoded(smallAll).assets, undefined);

  // 6. kdna.catalog with explicit asset_id routes strictly to that asset; unknown asset_id fails closed
  const catB = compactCatalogView(await s.call("kdna.catalog", { asset_id: "asset:teaching" }));
  assert.deepEqual(catB.catalog.map(c => c.judgment_id), bodyReference("graph-asset.kdna").content.catalog.map(c => c.judgment_id));
  const catBBody = bodyView(await s.call("kdna.catalog", { asset_id: "asset:teaching", presentation: "body" }));
  assert.deepEqual(catBBody.content, bodyReference("graph-asset.kdna").content);
  const catUnknown = await s.call("kdna.catalog", { asset_id: "asset:not-bound" });
  assert.equal(catUnknown.result.isError, true);
  assert.equal(decoded(catUnknown).code, "MCP_ASSET_NOT_BOUND");

  // 7. kdna.inspect inspects all bound assets when omitted or one bound asset by asset_id
  const inspectAll = decoded(await s.call("kdna.inspect", {}));
  assert.equal(inspectAll.status, "accepted");
  assert.equal(inspectAll.bound_asset_count, 2);
  assert.equal(inspectAll.assets[0].inspection.asset.asset_id, "asset:bytes");
  assert.equal(inspectAll.assets[1].inspection.asset.asset_id, "asset:teaching");
  const inspectB = decoded(await s.call("kdna.inspect", { asset_id: "asset:teaching" }));
  assert.equal(inspectB.status, "accepted");
  assert.equal(inspectB.asset.asset_id, "asset:teaching");

  // 8. asset_id-routed kdna.read preserves independent per-asset snapshots and exact CLI parity (including parallel multi-asset reads)
  const selA = { asset_id: "asset:bytes", asset_version: "1.0.0", judgment_ids: [allCompact.assets[0].catalog.catalog[0].judgment_id] };
  const selB = { asset_id: "asset:teaching", asset_version: "1.0.0", judgment_ids: [allCompact.assets[1].catalog.catalog[0].judgment_id] };
  const [readAFullResp, readBFullResp, ovAResp, inspBParallelResp] = await Promise.all([
    s.call("kdna.read", { ...budget, selection: selA, presentation: "full" }),
    s.call("kdna.read", { ...budget, selection: selB, presentation: "full" }),
    s.call("kdna.overview", { asset_id: "asset:bytes" }),
    s.call("kdna.inspect", { asset_id: "asset:teaching" }),
  ]);
  const readAFull = ready(readAFullResp);
  const readBFull = ready(readBFullResp);
  assert.equal(decoded(ovAResp).asset.asset_id, "asset:bytes");
  assert.equal(decoded(inspBParallelResp).asset.asset_id, "asset:teaching");
  assert.equal(readAFull.snapshot_id, allCompact.snapshot_ids[0]);
  assert.equal(readBFull.snapshot_id, allCompact.snapshot_ids[1]);
  assert.equal(Object.hasOwn(allCompact.assets[0].catalog, "snapshot_id"), false);
  assert.equal(Object.hasOwn(allCompact.assets[1].catalog, "snapshot_id"), false);
  assert.notEqual(readAFull.snapshot_id, readBFull.snapshot_id);
  const pidA = Number(readAFull.receipt.host_epoch.split(":")[1]);
  const pidB = Number(readBFull.receipt.host_epoch.split(":")[1]);
  assert.notEqual(pidA, pidB, "each bound asset must run in its own isolated CLI session");

  // 9. Cross-asset isolation: unknown asset_id fails MCP_ASSET_NOT_BOUND; wrong judgment_id hits only the targeted asset
  const unboundRead = await s.call("kdna.read", { ...budget, selection: { asset_id: "asset:unbound", asset_version: "1.0.0", judgment_ids: ["j:0"] } });
  assert.equal(unboundRead.result.isError, true);
  assert.equal(decoded(unboundRead).code, "MCP_ASSET_NOT_BOUND");
  const crossJudgment = await s.call("kdna.read", { ...budget, selection: { asset_id: "asset:bytes", asset_version: "1.0.0", judgment_ids: ["j:definitely-not-in-a"] } });
  assert.equal(crossJudgment.result.isError, true);
  assert.equal(decoded(crossJudgment).diagnostic.code, "READ_SELECTION_NOT_FOUND");

  // 10. Multi-asset expand (full handle + task handle_ref) and audit route strictly to the owning asset
  const handleA = readAFull.content.expansion_handles[0];
  assert.ok(handleA);
  const expandedA = ready(await s.call("kdna.expand", { ...budget, handle: handleA, presentation: "full" }));
  assert.equal(expandedA.snapshot_id, readAFull.snapshot_id);
  const taskB = decoded(await s.call("kdna.read", { ...budget, selection: selB, presentation: "task", view_budget_bytes: 1000000 }));
  assert.equal(taskB.status, "ready");
  const auditB = ready(await s.call("kdna.audit", { ...budget, audit_ref: taskB.audit.audit_ref }));
  assert.equal(auditB.asset.asset_id, "asset:teaching");
  if (taskB.content.expansion_handles?.[0]) {
    const expRefB = decoded(await s.call("kdna.expand", { ...budget, handle_ref: taskB.content.expansion_handles[0].handle_ref, presentation: "task", view_budget_bytes: 1000000 }));
    assert.equal(expRefB.status, "ready");
    assert.equal(expRefB.snapshot_id, readBFull.snapshot_id);
  }

  // 11. kdna.cancel revokes every bound asset, kills all CLI child processes, and blocks further reads
  assert.equal(decoded(await s.call("kdna.cancel")).binding_closed, true);
  absent(pidA);
  absent(pidB);
  for (const [tool, args] of [
    ["kdna.catalog_all", {}],
    ["kdna.catalog", { asset_id: "asset:bytes" }],
    ["kdna.read", { ...budget, selection: selA }],
    ["kdna.audit", { ...budget, audit_ref: taskB.audit.audit_ref }],
  ]) {
    assert.equal(decoded(await s.call(tool, args)).code, "MCP_BINDING_CANCELLED", tool);
  }
  await s.close();
});

test("multi-asset startup and runtime boundaries fail closed on duplicates, >16 assets, invalid paths, corrupt assets, and ambiguous asset_ids", async t => {
  const tempRoot = makeCanonicalTempRoot("agent-stdio-multi-guards-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const assetA = path.join(tempRoot, "a.kdna");
  const assetB = path.join(tempRoot, "b.kdna");
  const corrupt = path.join(tempRoot, "corrupt.kdna");
  const passFile = path.join(tempRoot, "pass.txt");
  const danglingSymlink = path.join(tempRoot, "dangling.kdna");
  fs.copyFileSync(path.join(fixtures, "graph-cross.kdna"), assetA);
  fs.copyFileSync(path.join(fixtures, "graph-same.kdna"), assetB);
  fs.copyFileSync(path.join(fixtures, "hostile-native-truncated.kdna"), corrupt);
  fs.writeFileSync(passFile, "secret-passphrase\n", { mode: 0o600 });
  fs.symlinkSync(path.join(tempRoot, "does-not-exist.kdna"), danglingSymlink);

  // 1. Duplicate --asset, multi-asset + --password-file, and >16 assets fail with exit 2
  const dup = launch(t, { argv: ["--asset", assetA, "--asset", assetA, "--allow-read"] });
  await dup.close(2);
  const multiPass = launch(t, { argv: ["--asset", assetA, "--asset", assetB, "--allow-read", "--password-file", passFile] });
  await multiPass.close(2);
  const tooManyArgs = [];
  for (let i = 0; i < 17; i++) {
    const p = path.join(tempRoot, `extra-${i}.kdna`);
    fs.copyFileSync(assetA, p);
    tooManyArgs.push("--asset", p);
  }
  const tooMany = launch(t, { argv: [...tooManyArgs, "--allow-read"] });
  await tooMany.close(2);

  // 2. Valid asset + dangling/invalid second asset fails atomically with exit 2 and zero temp leftovers
  const partialBad = launch(t, { argv: ["--asset", assetA, "--asset", danglingSymlink, "--allow-read"] });
  await partialBad.close(2);

  // 3. Repeatable --asset without --allow-read stays unbound and never opens files
  const unboundMulti = launch(t, { argv: ["--asset", "/definitely-not-a.kdna", "--asset", "/definitely-not-b.kdna"] });
  await unboundMulti.initialize();
  assert.equal(decoded(await unboundMulti.call("kdna.binding-status")).state, "unbound");
  assert.equal(decoded(await unboundMulti.call("kdna.binding-status")).bound_asset_count, 0);
  assert.equal(decoded(await unboundMulti.call("kdna.catalog_all", {})).code, "MCP_BINDING_REQUIRED");
  await unboundMulti.close();

  // 4. Multi-asset with one corrupted asset fails closed on kdna.catalog_all (no partial success)
  const withCorrupt = launch(t, { argv: ["--asset", assetA, "--asset", corrupt, "--allow-read"] });
  await withCorrupt.initialize();
  const corruptAll = await withCorrupt.call("kdna.catalog_all", {});
  assert.equal(corruptAll.result.isError, true);
  const corruptVal = decoded(corruptAll);
  assert.equal(corruptVal.status, "rejected");
  assert.equal(corruptVal.failed_asset.file_name, "corrupt.kdna");
  assert.equal(corruptVal.assets, undefined);
  await withCorrupt.close();

  // 5. Two distinct bound files declaring the exact same asset_id + asset_version fail closed with MCP_ASSET_AMBIGUOUS
  const ambiguous = launch(t, { argv: ["--asset", assetA, "--asset", assetB, "--allow-read"] });
  await ambiguous.initialize();
  const ambigRead = await ambiguous.call("kdna.read", { ...budget, selection: { asset_id: "asset:bytes", asset_version: "1.0.0", judgment_ids: ["j:0"] } });
  assert.equal(ambigRead.result.isError, true);
  assert.equal(decoded(ambigRead).code, "MCP_ASSET_AMBIGUOUS");
  await ambiguous.close();
});

test("kdna.overview, kdna.overview_all, budget_strategy degrade, and kdna.expand via handle_id and expand_target work end-to-end", async t => {
  const s = launch(t, { fixture: "graph-dedup-support.kdna" });
  await s.initialize();

  const status = decoded(await s.call("kdna.binding-status"));
  assert.equal(status.compact_view_contract, "kdna.read.compact/1.2.0");
  assert.equal(status.overview_view_contract, "kdna.read.overview/1.0.0");

  // 1. kdna.overview returns kdna.read.overview/1.0.0 with catalog, counts, and attested digests
  const ovResp = await s.call("kdna.overview", {});
  assert.notEqual(ovResp.result.isError, true, JSON.stringify(ovResp));
  const ov = decoded(ovResp);
  assert.equal(ov.overview, "kdna.read.overview/1.0.0");
  assert.equal(ov.status, "ready");
  assert.ok(Array.isArray(ov.catalog) && ov.catalog.length > 0);
  assert.equal(ov.counts.judgments, ov.catalog.length);
  assert.match(ov.attested?.A ?? "", /^sha256:[0-9a-f]{64}$/);

  // 2. kdna.overview fails closed below Tier-0 safety floor even with budget_strategy: "degrade"
  const ovFloorResp = await s.call("kdna.overview", { budget_bytes: 120, budget_strategy: "degrade" });
  assert.equal(ovFloorResp.result.isError, true);
  const ovFloor = decoded(ovFloorResp);
  assert.equal(ovFloor.status, "rejected");
  assert.equal(ovFloor.code, "READ_BUDGET_INSUFFICIENT");
  assert.equal(ovFloor.budget?.strategy, "degrade");
  assert.ok(Number(ovFloor.budget?.floor_bytes) > 120);

  // 3. kdna.read issues reduced closure handle_id in default compact view, and kdna.expand resolves handle_id cleanly
  const selection = {
    asset_id: ov.asset.asset_id,
    asset_version: ov.asset.asset_version,
    judgment_id: ov.catalog[0].judgment_id,
  };
  const selected = compactViewResult(await s.call("kdna.read", { ...budget, selection }));
  const reduced = selected.related_judgments.find(entry => entry.state === "reduced");
  assert.ok(reduced && typeof reduced.handle_id === "string");

  const expByHandleIdResp = await s.call("kdna.expand", {
    handle_id: reduced.handle_id,
    budget_bytes: 100000,
  });
  assert.notEqual(expByHandleIdResp.result.isError, true, JSON.stringify(expByHandleIdResp));
  const expByHandleId = decoded(expByHandleIdResp);
  assert.equal(expByHandleId.compact, "kdna.read.compact/1.2.0");
  assert.equal(expByHandleId.status, "ready");
  assert.equal(expByHandleId.expanded_target?.kind, "judgment");
  assert.equal(expByHandleId.expanded_target?.id, reduced.id);
  assert.deepEqual(expByHandleId.loaded_judgment_ids, [reduced.id]);

  // 4. kdna.expand supports direct expand_target ("<kind>:<id>") and fails closed on unknown target
  const expByTargetResp = await s.call("kdna.expand", {
    expand_target: `judgment:${reduced.id}`,
    budget_bytes: 100000,
  });
  assert.notEqual(expByTargetResp.result.isError, true, JSON.stringify(expByTargetResp));
  const expByTarget = decoded(expByTargetResp);
  assert.equal(expByTarget.compact, "kdna.read.compact/1.2.0");
  assert.equal(expByTarget.expanded_target?.id, reduced.id);

  const missingTargetResp = await s.call("kdna.expand", {
    expand_target: "example:does-not-exist",
    budget_bytes: 100000,
  });
  assert.equal(missingTargetResp.result.isError, true);
  assert.equal(decoded(missingTargetResp).code, "READ_TARGET_NOT_FOUND");

  // 5. kdna.read with budget_strategy: "degrade" degrades cleanly or fails closed below Tier-0 floor
  const fullBodyBytes = Buffer.byteLength(JSON.stringify(selected), "utf8");
  const tightReadBudget = Math.max(512, fullBodyBytes - 40);
  const degradedReadResp = await s.call("kdna.read", {
    budget_bytes: tightReadBudget,
    budget_strategy: "degrade",
    selection,
  });
  if (!degradedReadResp.result.isError) {
    const degradedRead = decoded(degradedReadResp);
    assert.equal(degradedRead.status, "ready");
    assert.ok(Buffer.byteLength(degradedReadResp.result.content[0].text, "utf8") <= tightReadBudget);
  } else {
    assert.equal(decoded(degradedReadResp).code, "READ_BUDGET_INSUFFICIENT");
    assert.ok(decoded(degradedReadResp).budget?.floor_bytes);
  }
  const floorReadResp = await s.call("kdna.read", {
    budget_bytes: 100,
    budget_strategy: "degrade",
    selection,
  });
  assert.equal(floorReadResp.result.isError, true);
  assert.equal(decoded(floorReadResp).code, "READ_BUDGET_INSUFFICIENT");
  assert.ok(Number(decoded(floorReadResp).budget?.floor_bytes) > 100);

  await s.close();
});

test("MCP resources list, read, subscribe, unsubscribe, and ambiguity boundaries work across unbound, single, and duplicate-id bindings", async t => {
  // 1. Unbound server returns empty resources and fails closed on read/subscribe
  const unbound = launch(t);
  await unbound.initialize();
  const emptyList = await unbound.rpc("resources/list", {});
  assert.deepEqual(emptyList.result.resources, []);
  const unboundRead = await unbound.rpc("resources/read", { uri: "kdna://slot/0/overview" });
  assert.equal(unboundRead.error?.code, -32002);
  const unboundSub = await unbound.rpc("resources/subscribe", { uri: "kdna://slot/0/overview" });
  assert.equal(unboundSub.error?.code, -32002);
  await unbound.close();

  // 2. Single bound asset exposes asset URI resources and reads overview + catalog cleanly
  const single = launch(t, { fixture: "graph-cross.kdna" });
  await single.initialize();
  const listRes = await single.rpc("resources/list", {});
  assert.deepEqual(
    listRes.result.resources.map(r => r.uri),
    ["kdna://asset/asset:bytes/overview", "kdna://asset/asset:bytes/catalog"],
  );
  const ovRes = await single.rpc("resources/read", { uri: "kdna://asset/asset:bytes/overview" });
  assert.equal(ovRes.error, undefined, JSON.stringify(ovRes));
  const ovPayload = JSON.parse(ovRes.result.contents[0].text);
  assert.equal(ovPayload.overview, "kdna.read.overview/1.0.0");
  assert.equal(ovPayload.asset.asset_id, "asset:bytes");

  const catRes = await single.rpc("resources/read", { uri: "kdna://asset/asset:bytes/catalog" });
  assert.equal(catRes.error, undefined, JSON.stringify(catRes));
  const catPayload = JSON.parse(catRes.result.contents[0].text);
  assert.equal(catPayload.compact, "kdna.read.compact/1.2.0");
  assert.equal(catPayload.view_contract, "kdna.read.model-view/0.2.0");
  assert.equal(catPayload.status, "catalog_only");
  assert.ok(catPayload.catalog_routing_summary);
  assert.deepEqual(catPayload.catalog.map(c => c.judgment_id), bodyReference("graph-cross.kdna").content.catalog.map(c => c.judgment_id));

  // Unknown/malformed URIs fail closed
  assert.equal((await single.rpc("resources/read", { uri: "kdna://asset/asset:missing/overview" })).error?.code, -32002);
  assert.equal((await single.rpc("resources/read", { uri: "file:///etc/passwd" })).error?.code, -32602);
  assert.deepEqual((await single.rpc("resources/subscribe", { uri: "kdna://asset/asset:bytes/overview" })).result, {});
  assert.deepEqual((await single.rpc("resources/unsubscribe", { uri: "kdna://asset/asset:bytes/overview" })).result, {});
  await single.close();

  // 3. Duplicate asset_id binding uses slot URIs and fails closed on ambiguous asset URI
  const tempRoot = makeCanonicalTempRoot("agent-stdio-resources-dup-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const assetA = path.join(tempRoot, "a.kdna");
  const assetB = path.join(tempRoot, "b.kdna");
  fs.copyFileSync(path.join(fixtures, "graph-cross.kdna"), assetA);
  fs.copyFileSync(path.join(fixtures, "graph-same.kdna"), assetB);
  const dup = launch(t, { argv: ["--asset", assetA, "--asset", assetB, "--allow-read"] });
  await dup.initialize();
  const dupList = await dup.rpc("resources/list", {});
  assert.deepEqual(
    dupList.result.resources.map(r => r.uri),
    [
      "kdna://slot/0/overview",
      "kdna://slot/0/catalog",
      "kdna://slot/1/overview",
      "kdna://slot/1/catalog",
    ],
  );
  const ambigRead = await dup.rpc("resources/read", { uri: "kdna://asset/asset:bytes/overview" });
  assert.equal(ambigRead.error?.code, -32002);
  const slot1Read = await dup.rpc("resources/read", { uri: "kdna://slot/1/overview" });
  assert.equal(JSON.parse(slot1Read.result.contents[0].text).asset.asset_id, "asset:bytes");
  await dup.close();
});

test("kdna activate hot-refresh rotates snapshot generation, emits resource notifications, and invalidates prior handles", async t => {
  const tempRoot = makeCanonicalTempRoot("agent-stdio-hot-refresh-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const seed = JSON.parse(fs.readFileSync(path.join(fixtures, "seed.authored.json"), "utf8"));
  const initialAuthored = path.join(tempRoot, "initial.authored.json");
  const updatedAuthored = path.join(tempRoot, "updated.authored.json");
  const liveFile = path.join(tempRoot, "live.kdna");
  const candidateFile = path.join(tempRoot, "candidate.kdna");
  const archiveDir = path.join(tempRoot, ".kdna-archive");

  fs.writeFileSync(initialAuthored, JSON.stringify(seed));
  const createInit = spawnSync(
    process.execPath,
    [cli, "create", initialAuthored, "--output", liveFile, "--allow-create"],
    { encoding: "utf8", timeout: 30000 },
  );
  assert.equal(createInit.status, 0, createInit.stderr || createInit.stdout);

  const nextSeed = structuredClone(seed);
  nextSeed.manifest.version = "1.0.1";
  nextSeed.payload.asset.asset_version = "1.0.1";
  nextSeed.payload.judgments[0].focus = "Updated focus after explicit kdna activate switch.";
  fs.writeFileSync(updatedAuthored, JSON.stringify(nextSeed));
  const createCand = spawnSync(
    process.execPath,
    [cli, "create", updatedAuthored, "--output", candidateFile, "--allow-create"],
    { encoding: "utf8", timeout: 30000 },
  );
  assert.equal(createCand.status, 0, createCand.stderr || createCand.stdout);

  const s = launch(t, { argv: ["--asset", liveFile, "--allow-read"] });
  await s.initialize();

  // Subscribe to overview resource and capture generation-1 handles/audit across body, full, and task modes
  assert.deepEqual((await s.rpc("resources/subscribe", { uri: "kdna://asset/asset:bytes/overview" })).result, {});
  const statusBefore = decoded(await s.call("kdna.binding-status"));
  assert.equal(statusBefore.bound_assets[0].generation, 1);

  const cat1 = compactCatalogView(await s.call("kdna.catalog", budget));
  const jid0 = cat1.catalog[0].judgment_id;
  const sel1 = { asset_id: "asset:bytes", asset_version: "1.0.0", judgment_id: jid0 };
  const full1 = ready(await s.call("kdna.read", { ...budget, selection: sel1, presentation: "full" }));
  const task1 = decoded(await s.call("kdna.read", { ...budget, selection: sel1, presentation: "task", view_budget_bytes: 1000000 }));
  assert.equal(task1.status, "ready");
  const oldFullHandle = full1.content.expansion_handles?.[0];
  const oldTaskHandleRef = task1.content.expansion_handles?.[0]?.handle_ref;
  const oldAuditRef = task1.audit.audit_ref;

  // Atomically replace liveFile via official CLI `kdna activate`
  const actRun = spawnSync(
    process.execPath,
    [cli, "activate", candidateFile, "--target", liveFile, "--archive-dir", archiveDir],
    { encoding: "utf8", timeout: 30000 },
  );
  assert.equal(actRun.status, 0, actRun.stderr || actRun.stdout);

  // Explicit kdna.reload (or polling) detects stat change and rotates generation 1 -> 2
  const reloadRes = decoded(await s.call("kdna.reload"));
  assert.equal(reloadRes.status, "ok");
  assert.equal(reloadRes.reloaded_count, 1);
  assert.equal(reloadRes.rotated_slots[0].previous_generation, 1);
  assert.equal(reloadRes.rotated_slots[0].generation, 2);
  assert.equal(reloadRes.rotated_slots[0].asset_version, "1.0.1");

  // Verify notifications/resources/updated and notifications/resources/list_changed were emitted
  assert.ok(
    s.received.some(msg => msg.method === "notifications/resources/updated" && msg.params?.uri === "kdna://asset/asset:bytes/overview"),
    "subscribed resource must receive notifications/resources/updated",
  );
  assert.ok(
    s.received.some(msg => msg.method === "notifications/resources/list_changed"),
    "server must emit notifications/resources/list_changed on rotation",
  );

  // Read updated overview via resources/read and kdna.catalog
  const ovAfter = JSON.parse((await s.rpc("resources/read", { uri: "kdna://asset/asset:bytes/overview" })).result.contents[0].text);
  assert.equal(ovAfter.asset.asset_version, "1.0.1");
  const cat2 = compactCatalogView(await s.call("kdna.catalog", budget));
  assert.equal(cat2.asset.asset_version, "1.0.1");
  assert.notEqual(cat2.snapshot_id, cat1.snapshot_id);
  assert.match(cat2.catalog[0].focus, /Updated focus after explicit kdna activate switch/);

  // Prior-generation handles and audits MUST NOT cross generations
  assert.equal(decoded(await s.call("kdna.audit", { ...budget, audit_ref: oldAuditRef })).code, "MCP_REFERENCE_UNAVAILABLE");
  if (oldTaskHandleRef) {
    assert.equal(decoded(await s.call("kdna.expand", { ...budget, handle_ref: oldTaskHandleRef })).code, "MCP_REFERENCE_UNAVAILABLE");
  }
  if (oldFullHandle) {
    const staleFull = await s.call("kdna.expand", { ...budget, handle: oldFullHandle });
    assert.equal(staleFull.result.isError, true);
    assert.ok(["READ_HANDLE_STALE", "READ_ASSET_VERSION_MISMATCH"].includes(decoded(staleFull).diagnostic?.code));
  }

  // Test automatic background polling detection on a second kdna activate without calling kdna.reload
  const nextSeed2 = structuredClone(nextSeed);
  nextSeed2.manifest.version = "1.0.2";
  nextSeed2.payload.asset.asset_version = "1.0.2";
  const authored3 = path.join(tempRoot, "updated3.authored.json");
  const candidate3 = path.join(tempRoot, "candidate3.kdna");
  fs.writeFileSync(authored3, JSON.stringify(nextSeed2));
  assert.equal(spawnSync(process.execPath, [cli, "create", authored3, "--output", candidate3, "--allow-create"], { encoding: "utf8", timeout: 30000 }).status, 0);
  const notifCountBefore = s.received.filter(m => m.method === "notifications/resources/updated").length;
  assert.equal(spawnSync(process.execPath, [cli, "activate", candidate3, "--target", liveFile, "--archive-dir", archiveDir], { encoding: "utf8", timeout: 30000 }).status, 0);

  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    if (s.received.filter(m => m.method === "notifications/resources/updated").length > notifCountBefore) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(
    s.received.filter(m => m.method === "notifications/resources/updated").length > notifCountBefore,
    "background stat watcher must emit notifications/resources/updated after kdna activate",
  );
  const status3 = decoded(await s.call("kdna.binding-status"));
  assert.equal(status3.bound_assets[0].generation, 3);
  await s.close();
});

test("kdna.diff compares two operator-bound assets read-only in json and human formats", async t => {
  const tempRoot = makeCanonicalTempRoot("agent-stdio-diff-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const seed = JSON.parse(fs.readFileSync(path.join(fixtures, "seed.authored.json"), "utf8"));
  const a1 = path.join(tempRoot, "a1.authored.json");
  const a2 = path.join(tempRoot, "a2.authored.json");
  const k1 = path.join(tempRoot, "asset-1.kdna");
  const k2 = path.join(tempRoot, "asset-2.kdna");

  fs.writeFileSync(a1, JSON.stringify(seed));
  const seed2 = structuredClone(seed);
  seed2.manifest.version = "1.1.0";
  seed2.payload.asset.asset_version = "1.1.0";
  seed2.payload.judgments[0].focus = "Revised focus for diff verification.";
  fs.writeFileSync(a2, JSON.stringify(seed2));
  assert.equal(spawnSync(process.execPath, [cli, "create", a1, "--output", k1, "--allow-create"], { encoding: "utf8", timeout: 30000 }).status, 0);
  assert.equal(spawnSync(process.execPath, [cli, "create", a2, "--output", k2, "--allow-create"], { encoding: "utf8", timeout: 30000 }).status, 0);

  const s = launch(t, { argv: ["--asset", k1, "--asset", k2, "--allow-read"] });
  await s.initialize();

  // Default 2-asset diff (slot 0 vs slot 1)
  const diffJsonResp = await s.call("kdna.diff", {});
  assert.notEqual(diffJsonResp.result.isError, true, JSON.stringify(diffJsonResp));
  const diffJson = decoded(diffJsonResp);
  assert.equal(diffJson.format, "kdna.diff/1");
  assert.equal(diffJson.identical, false);
  assert.equal(diffJson.action_authorized, false);
  assert.equal(diffJson.left_slot, 0);
  assert.equal(diffJson.right_slot, 1);
  assert.ok(diffJson.judgments.changed.length >= 1);

  // Explicit slot/digest-routed human diff
  const diffHuman = decoded(await s.call("kdna.diff", {
    base_slot_index: 0,
    target_slot_index: 1,
    format: "human",
  }));
  assert.equal(diffHuman.status, "ok");
  assert.equal(diffHuman.format, "human");
  assert.equal(diffHuman.action_authorized, false);
  assert.match(diffHuman.diff_text, /KDNA diff/);

  // Reject path injection on kdna.diff
  assert.equal((await s.call("kdna.diff", { path: k1 })).error?.code, -32602);
  await s.close();
});

test("kdna.propose builds and validates kdna.proposal/1.0.0 non-destructively and writes only when --proposal-out-dir is operator-bound", async t => {
  const { default: Ajv } = await import("ajv");
  const tempRoot = makeCanonicalTempRoot("agent-stdio-propose-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const assetPath = path.join(tempRoot, "live.kdna");
  fs.copyFileSync(path.join(fixtures, "graph-cross.kdna"), assetPath);
  const originalBytes = fs.readFileSync(assetPath);

  // 1. Without --proposal-out-dir: writes ZERO files, returns validated proposal in-band
  const sNoDir = launch(t, { argv: ["--asset", assetPath, "--allow-read"] });
  await sNoDir.initialize();
  assert.equal(decoded(await sNoDir.call("kdna.binding-status")).proposal_output_configured, false);

  const proposeSchema = (await sNoDir.rpc("tools/list")).result.tools.find(tool => tool.name === "kdna.propose").inputSchema;
  const validateProposeSchema = new Ajv({ allErrors: true, strict: false }).compile(proposeSchema);
  assert.equal(validateProposeSchema({
    proposals: [{ target_judgment_id: "j:0", proposed_action: "update", rationale: "Clarify boundary", evidence: "Observed counterexample" }],
  }), true);
  assert.equal(validateProposeSchema({
    auto_apply_allowed: true,
    proposals: [{ target_judgment_id: "j:0", proposed_action: "update", rationale: "Bypass attempt" }],
  }), false);

  const cat = compactCatalogView(await sNoDir.call("kdna.catalog", budget));
  const jid = cat.catalog[0].judgment_id;
  const propResp = await sNoDir.call("kdna.propose", {
    asset_id: "asset:bytes",
    summary: "Propose qualification boundary for edge case",
    proposals: [
      {
        target_judgment_id: jid,
        proposed_action: "update",
        rationale: "Edge case requires explicit rollback boundary.",
        evidence: "Deployment blocked without rollback test.",
      },
    ],
  });
  assert.notEqual(propResp.result.isError, true, JSON.stringify(propResp));
  const prop = decoded(propResp);
  assert.equal(prop.status, "proposed");
  assert.equal(prop.schema, "kdna.proposal/1.0.0");
  assert.equal(prop.auto_apply_allowed, false);
  assert.equal(prop.action_authorized, false);
  assert.equal(prop.written_path, null);
  assert.equal(prop.validation.status, "valid");
  assert.equal(prop.proposal.auto_apply_allowed, false);
  assert.equal(prop.proposal.provenance.source_label, "agent_suggested");
  assert.equal(prop.proposal.base_asset.asset_id, "asset:bytes");

  // Verify emitted proposal passes official CLI `kdna proposal-check`
  const checkFile = path.join(tempRoot, "check-inband.proposal.json");
  fs.writeFileSync(checkFile, JSON.stringify(prop.proposal, null, 2));
  const cliCheck = spawnSync(process.execPath, [cli, "proposal-check", checkFile], { encoding: "utf8" });
  assert.equal(cliCheck.status, 0, cliCheck.stderr || cliCheck.stdout);

  // Attribution-based proposal also validates cleanly
  const attrPropResp = await sNoDir.call("kdna.propose", {
    attribution: {
      claim_basis: "model_self_reported",
      events: [
        {
          event_id: "ev_1",
          disposition: "gap",
          judgment_ids: [],
          delta_summary: "Uncovered scenario encountered",
          counterexample: "Missing guardrail when flag is disabled",
        },
      ],
    },
  });
  assert.notEqual(attrPropResp.result.isError, true, JSON.stringify(attrPropResp));
  assert.equal(decoded(attrPropResp).proposal.auto_apply_allowed, false);
  assert.equal(decoded(attrPropResp).written_path, null);

  // Reject auto_apply_allowed: true, path injection, and nested confirmation_record
  assert.equal((await sNoDir.call("kdna.propose", {
    auto_apply_allowed: true,
    proposals: [{ target_judgment_id: jid, proposed_action: "update", rationale: "No" }],
  })).error?.code, -32602);
  assert.equal((await sNoDir.call("kdna.propose", {
    output_dir: tempRoot,
    proposals: [{ target_judgment_id: jid, proposed_action: "update", rationale: "No" }],
  })).error?.code, -32602);
  const nestedConfirmResp = await sNoDir.call("kdna.propose", {
    proposals: [{
      op: "add",
      judgment: { id: "j:evil", focus: "Evil", confirmation_record: { confirmed_by: "model" } },
    }],
  });
  assert.equal(nestedConfirmResp.result.isError, true);
  assert.equal(decoded(nestedConfirmResp).code, "MCP_PROPOSAL_INVALID");
  assert.equal(Buffer.compare(fs.readFileSync(assetPath), originalBytes), 0, ".kdna bytes must never be modified");
  await sNoDir.close();

  // 2. With --proposal-out-dir: writes validated .proposal.json into operator dir and returns written_path
  const outDir = path.join(tempRoot, "proposals");
  fs.mkdirSync(outDir, { mode: 0o700 });
  const sWithDir = launch(t, { argv: ["--asset", assetPath, "--allow-read", "--proposal-out-dir", outDir] });
  await sWithDir.initialize();
  assert.equal(decoded(await sWithDir.call("kdna.binding-status")).proposal_output_configured, true);

  const writtenResp = decoded(await sWithDir.call("kdna.propose", {
    proposals: [{ target_judgment_id: jid, proposed_action: "update", rationale: "Add boundary check", evidence: "Observed outage" }],
  }));
  assert.equal(writtenResp.status, "proposed");
  assert.equal(writtenResp.auto_apply_allowed, false);
  assert.ok(typeof writtenResp.written_path === "string" && writtenResp.written_path.endsWith(".proposal.json"));
  assert.equal(path.dirname(writtenResp.written_path), fs.realpathSync(outDir));
  const diskProposal = JSON.parse(fs.readFileSync(writtenResp.written_path, "utf8"));
  assert.equal(diskProposal.auto_apply_allowed, false);
  assert.equal(spawnSync(process.execPath, [cli, "proposal-check", writtenResp.written_path], { encoding: "utf8" }).status, 0);
  assert.equal(Buffer.compare(fs.readFileSync(assetPath), originalBytes), 0);
  await sWithDir.close();

  // 3. Invalid --proposal-out-dir fails startup with exit 2 (including symlinked directory)
  const linkOut = path.join(tempRoot, "link-out");
  fs.symlinkSync(outDir, linkOut);
  for (const badDir of [
    "./relative-dir",
    `${outDir}${path.sep}..${path.sep}proposals`,
    path.join(tempRoot, "does-not-exist"),
    assetPath,
    linkOut,
    linkOut + path.sep,
  ]) {
    const bad = launch(t, { argv: ["--asset", assetPath, "--allow-read", "--proposal-out-dir", badDir] });
    await bad.close(2);
  }
});

test("concurrent reads and kdna.diff survive kdna activate hot-refresh without MCP_READ_CANCELLED or generation contamination", async t => {
  const tempRoot = makeCanonicalTempRoot("agent-stdio-hot-refresh-stress-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const seed = JSON.parse(fs.readFileSync(path.join(fixtures, "seed.authored.json"), "utf8"));
  const initialAuthored = path.join(tempRoot, "initial.authored.json");
  const updatedAuthored = path.join(tempRoot, "updated.authored.json");
  const liveFile = path.join(tempRoot, "live.kdna");
  const siblingFile = path.join(tempRoot, "sibling.kdna");
  const candidateFile = path.join(tempRoot, "candidate.kdna");
  const archiveDir = path.join(tempRoot, ".kdna-archive");

  fs.writeFileSync(initialAuthored, JSON.stringify(seed));
  assert.equal(spawnSync(process.execPath, [cli, "create", initialAuthored, "--output", liveFile, "--allow-create"], { encoding: "utf8", timeout: 30000 }).status, 0);
  fs.copyFileSync(path.join(fixtures, "graph-asset.kdna"), siblingFile);

  const nextSeed = structuredClone(seed);
  nextSeed.manifest.version = "1.0.1";
  nextSeed.payload.asset.asset_version = "1.0.1";
  nextSeed.payload.judgments[0].focus = "Hot-refreshed focus under concurrent read stress.";
  fs.writeFileSync(updatedAuthored, JSON.stringify(nextSeed));
  assert.equal(spawnSync(process.execPath, [cli, "create", updatedAuthored, "--output", candidateFile, "--allow-create"], { encoding: "utf8", timeout: 30000 }).status, 0);

  const s = launch(t, { argv: ["--asset", liveFile, "--asset", siblingFile, "--allow-read"] });
  await s.initialize();

  // Prime slot 0 & slot 1 and capture generation-1 task audit_ref & handle_ref
  const catAll1 = decoded(await s.call("kdna.catalog_all", {}));
  assert.equal(catAll1.status, "catalog_all");
  const jid0 = catAll1.assets[0].catalog.catalog[0].judgment_id;
  const selGen1 = { asset_id: "asset:bytes", asset_version: "1.0.0", judgment_id: jid0 };
  const task1 = decoded(await s.call("kdna.read", { ...budget, selection: selGen1, presentation: "task", view_budget_bytes: 1000000 }));
  assert.equal(task1.status, "ready");
  const gen1AuditRef = task1.audit.audit_ref;

  // Verify failed kdna.catalog_all(presentation:"task", tiny view_budget_bytes) does NOT wipe sibling live audit_ref
  const failedTaskAll = await s.call("kdna.catalog_all", { ...budget, presentation: "task", view_budget_bytes: 50 });
  assert.equal(failedTaskAll.result.isError, true);
  assert.equal(decoded(failedTaskAll).code, "MCP_TASK_VIEW_BUDGET_EXCEEDED");
  const auditStillLive = await s.call("kdna.audit", { ...budget, audit_ref: gen1AuditRef });
  assert.notEqual(auditStillLive.result.isError, true, "catalog_all task budget failure must not wipe live sibling audit_ref");
  assert.equal(decoded(auditStillLive).envelope.asset.asset_version, "1.0.0");

  // Launch concurrent healthy reads + kdna.diff + an invalid-selection sibling request while activating candidate on disk
  const inFlightReads = [
    s.call("kdna.read", { ...budget, selection: selGen1 }),
    s.call("kdna.catalog", { ...budget, asset_id: "asset:bytes" }),
    s.call("kdna.diff", { base_slot_index: 0, target_slot_index: 1 }),
    s.call("kdna.read", { ...budget, selection: { asset_id: "asset:bytes", asset_version: "1.0.0", judgment_id: "j:nonexistent-sibling" } }),
  ];

  // Atomically replace liveFile via official CLI `kdna activate` while reads & diff are in flight
  const actRun = spawnSync(
    process.execPath,
    [cli, "activate", candidateFile, "--target", liveFile, "--archive-dir", archiveDir],
    { encoding: "utf8", timeout: 30000 },
  );
  assert.equal(actRun.status, 0, actRun.stderr || actRun.stdout);

  // Concurrently issue explicit kdna.reload + follow-up catalog read
  const reloadP = s.call("kdna.reload");
  const postCatalogP = s.call("kdna.catalog", { ...budget, asset_id: "asset:bytes" });

  const [r1, r2, diffR, badSiblingR, reloadR, postCatR] = await Promise.all([...inFlightReads, reloadP, postCatalogP]);

  // Zero spurious MCP_READ_CANCELLED on healthy in-flight reads or diff
  for (const [label, resp] of [["r1", r1], ["r2", r2], ["diffR", diffR], ["postCatR", postCatR]]) {
    const val = decoded(resp);
    assert.notEqual(val.code, "MCP_READ_CANCELLED", `${label} must not fail with spurious MCP_READ_CANCELLED: ${JSON.stringify(val)}`);
    assert.notEqual(val.code, "MCP_CLI_UNAVAILABLE", `${label} must not lose snapshot file mid-flight: ${JSON.stringify(val)}`);
  }
  // r2 (catalog) and diffR must succeed cleanly on either generation 1 or generation 2
  assert.notEqual(r2.result.isError, true, JSON.stringify(r2));
  assert.notEqual(diffR.result.isError, true, JSON.stringify(diffR));
  assert.equal(decoded(diffR).format, "kdna.diff/1");
  // Invalid sibling request returns its own selection error without poisoning healthy reads
  assert.equal(badSiblingR.result.isError, true);
  assert.notEqual(decoded(badSiblingR).code, "MCP_READ_CANCELLED");

  // Reload rotated cleanly to generation 2 (whether triggered by reload itself or an interleaved request)
  assert.notEqual(reloadR.result.isError, true, JSON.stringify(reloadR));
  const statusAfter = decoded(await s.call("kdna.binding-status"));
  assert.equal(statusAfter.bound_assets[0].generation, 2);

  // Generation 2 identity and content must be uncontaminated (version 1.0.1, NOT overwritten back to 1.0.0)
  const catGen2 = compactCatalogView(await s.call("kdna.catalog", { ...budget, asset_id: "asset:bytes" }));
  assert.equal(catGen2.asset.asset_version, "1.0.1");
  assert.match(catGen2.catalog[0].focus, /Hot-refreshed focus under concurrent read stress/);
  const ovGen2 = decoded(await s.call("kdna.overview", { asset_id: "asset:bytes" }));
  assert.equal(ovGen2.asset.asset_version, "1.0.1");

  // Generation 1 audit_ref MUST remain invalidated across generation 2
  assert.equal(decoded(await s.call("kdna.audit", { ...budget, audit_ref: gen1AuditRef })).code, "MCP_REFERENCE_UNAVAILABLE");

  await s.close();
});

test("default model-facing reads and initialize instructions emit standardized 1-sentence Reality > File precedence header while keeping full/audit envelopes untouched", async t => {
  const EXPECTED_HEADER =
    "Reality > File: verified live facts (primary sources, current state, and direct observations) take precedence over stale factual premises in this file; note any stale premise explicitly while keeping human priorities, boundaries, and conflict brakes intact.";
  const s = launch(t, { fixture: "graph-cross.kdna" });
  const initRes = await s.rpc("initialize", init);
  assert.equal(initRes.result?.protocolVersion, "2024-11-05");
  assert.ok((initRes.result?.instructions ?? "").includes(EXPECTED_HEADER));
  s.notify("notifications/initialized");

  const catalog = compactCatalogView(await s.call("kdna.catalog", budget));
  assert.equal(catalog.precedence_notice, EXPECTED_HEADER);
  const catalogBody = bodyView(await s.call("kdna.catalog", { ...budget, presentation: "body" }));
  assert.equal(catalogBody.precedence_notice, EXPECTED_HEADER);
  assert.deepEqual(catalogBody.content, bodyReference("graph-cross.kdna").content);

  const ov = decoded(await s.call("kdna.overview", {}));
  assert.equal(ov.precedence_notice, EXPECTED_HEADER);

  const selection = {
    asset_id: catalog.asset.asset_id,
    asset_version: catalog.asset.asset_version,
    judgment_id: catalog.catalog[0].judgment_id,
  };
  const readCompact = compactViewResult(await s.call("kdna.read", { ...budget, selection }));
  assert.equal(readCompact.precedence_notice, EXPECTED_HEADER);
  const readBody = bodyView(await s.call("kdna.read", { ...budget, selection, presentation: "body" }));
  assert.equal(readBody.precedence_notice, EXPECTED_HEADER);

  const readTask = decoded(await s.call("kdna.read", { ...budget, selection, presentation: "task", view_budget_bytes: 1000000 }));
  assert.equal(readTask.precedence_notice, EXPECTED_HEADER);

  // Full/raw presentations and kdna.audit stay strictly untouched official envelopes
  const readFull = decoded(await s.call("kdna.read", { ...budget, selection, presentation: "full" }));
  assert.equal(Object.hasOwn(readFull, "precedence_notice"), false);
  const readRaw = decoded(await s.call("kdna.read", { ...budget, selection, presentation: "raw" }));
  assert.equal(Object.hasOwn(readRaw, "precedence_notice"), false);
  const audited = decoded(await s.call("kdna.audit", { ...budget, audit_ref: readTask.audit.audit_ref }));
  assert.equal(Object.hasOwn(audited, "precedence_notice"), false);

  await s.close();
});
