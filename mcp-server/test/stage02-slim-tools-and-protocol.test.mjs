import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { makeCanonicalTempRoot } from "./support/canonical-temp-root.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const server = process.env.KDNA_MCP_TEST_SERVER || path.join(root, "bin/kdna-mcp.mjs");
const fixtures = process.env.KDNA_PUBLIC_FIXTURES || path.join(root, "test/fixtures/public-read-native");

const CORE_TOOLS = ["kdna.catalog", "kdna.read", "kdna.diff", "kdna.propose"];
const SUPPORTED_PROTOCOL_VERSIONS = [
  "2026-07-28",
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
];

const decoded = response => {
  assert.ok(!response.error, JSON.stringify(response));
  return JSON.parse(response.result.content[0].text);
};

function launch(t, options = {}) {
  const temporary = makeCanonicalTempRoot("stage02-mcp-");
  const tmp = path.join(temporary, "tmp");
  fs.mkdirSync(tmp, { mode: 0o700 });
  const selected = path.join(temporary, "selected.kdna");
  if (options.fixture) fs.copyFileSync(path.join(fixtures, options.fixture), selected);
  const argv = [server, ...(options.argv ?? (options.fixture ? ["--asset", selected, "--allow-read"] : []))];
  const child = spawn(process.execPath, argv, {
    cwd: root,
    env: { ...process.env, TMPDIR: tmp, ...(options.env || {}) },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  let pendingText = "";
  let counter = 0;
  let final = null;
  const waiting = new Map();
  const exited = new Promise(resolve => child.once("close", (code, signal) => {
    final = { code, signal };
    for (const waiter of waiting.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error("MCP exited before response: " + stderr));
    }
    waiting.clear();
    resolve(final);
  }));
  child.stdin.on("error", () => undefined);
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", chunk => { stderr += chunk; });
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", chunk => {
    pendingText += chunk;
    let nl;
    while ((nl = pendingText.indexOf("\n")) !== -1) {
      const line = pendingText.slice(0, nl);
      pendingText = pendingText.slice(nl + 1);
      const msg = JSON.parse(line);
      const waiter = waiting.get(msg.id);
      if (waiter) {
        waiting.delete(msg.id);
        clearTimeout(waiter.timer);
        waiter.resolve(msg);
      }
    }
  });
  function send(message) {
    const id = message.id ?? ++counter;
    const payload = { ...message, id };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(new Error("MCP response timeout: " + stderr));
      }, 10000);
      waiting.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify(payload) + "\n");
    });
  }
  const api = {
    selected,
    rpc: (method, params = {}) => send({ jsonrpc: "2.0", method, params }),
    call: (name, args = {}, extraParams = {}) =>
      send({ jsonrpc: "2.0", method: "tools/call", params: { name, arguments: args, ...extraParams } }),
    notify: (method, params = {}) => {
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
    },
    async initialize(protocolVersion = "2026-07-28") {
      const res = await this.rpc("initialize", {
        protocolVersion,
        capabilities: {},
        clientInfo: { name: "stage02-verifier", version: "1.0.0" },
      });
      this.notify("notifications/initialized");
      return res;
    },
    async close(expected = 0) {
      if (!final) child.stdin.end();
      const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
      const exit = await exited;
      clearTimeout(timer);
      if (expected !== null) assert.equal(exit.code, expected, stderr);
      assert.deepEqual(fs.readdirSync(tmp), [], "private snapshots must be cleaned up");
      return exit;
    },
  };
  t.after(async () => {
    try { await api.close(null); } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
  });
  return api;
}

test("(a) tools/list exposes exactly 4 core tools under 3,200 UTF-8 bytes with complete runtime schemas and zero path fields", async t => {
  const s = launch(t, { fixture: "graph-cross.kdna" });
  await s.initialize("2026-07-28");
  const listRes = await s.rpc("tools/list");
  assert.equal(listRes.error, undefined, JSON.stringify(listRes));
  assert.equal(listRes.result.tools.length, 4);
  assert.deepEqual(listRes.result.tools.map(tool => tool.name), CORE_TOOLS);

  const resultBytes = Buffer.byteLength(JSON.stringify(listRes.result), "utf8");
  const toolsBytes = Buffer.byteLength(JSON.stringify(listRes.result.tools), "utf8");
  assert.ok(resultBytes < 3200, `expected tools/list result < 3200 B, got ${resultBytes} B`);
  assert.ok(toolsBytes < 3200, `expected tools array < 3200 B, got ${toolsBytes} B`);
  assert.ok(resultBytes >= 1000, `unexpectedly empty tools/list payload: ${resultBytes} B`);

  for (const tool of listRes.result.tools) {
    assert.equal(tool.inputSchema.additionalProperties, false, `${tool.name} must disallow extra properties`);
    assert.equal(JSON.stringify(tool.inputSchema).includes('"path"'), false, `${tool.name} must never expose path`);
  }
  const catalogTool = listRes.result.tools.find(tool => tool.name === "kdna.catalog");
  for (const key of ["budget_strategy", "presentation", "view_budget_bytes"]) {
    assert.ok(Object.hasOwn(catalogTool.inputSchema.properties, key), `kdna.catalog missing ${key}`);
  }
  const readTool = listRes.result.tools.find(tool => tool.name === "kdna.read");
  for (const key of ["selection", "budget_strategy", "presentation", "view_budget_bytes"]) {
    assert.ok(Object.hasOwn(readTool.inputSchema.properties, key), `kdna.read missing ${key}`);
  }
  assert.equal(readTool.inputSchema.properties.selection.additionalProperties, false);
  for (const mode of ["compact", "body", "full", "raw", "task"]) {
    assert.ok(readTool.inputSchema.properties.presentation.enum.includes(mode), `kdna.read presentation missing ${mode}`);
  }
  const proposeTool = listRes.result.tools.find(tool => tool.name === "kdna.propose");
  assert.deepEqual(proposeTool.inputSchema.properties.auto_apply_allowed, { const: false });
  await s.close();
});

test("(b) backward-compatible tools/call dispatches all legacy tool names while blocking banned discovery tools", async t => {
  const tempRoot = makeCanonicalTempRoot("stage02-legacy-multi-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const assetA = path.join(tempRoot, "dedup.kdna");
  const assetB = path.join(tempRoot, "teaching.kdna");
  fs.copyFileSync(path.join(fixtures, "graph-dedup-support.kdna"), assetA);
  fs.copyFileSync(path.join(fixtures, "graph-asset.kdna"), assetB);

  const s = launch(t, { argv: ["--asset", assetA, "--asset", assetB, "--allow-read"] });
  await s.initialize("2024-11-05");

  // Both legacy hyphenated kdna.binding-status and underscored kdna.binding_status work
  const statusHyphen = decoded(await s.call("kdna.binding-status"));
  const statusUnderscore = decoded(await s.call("kdna.binding_status"));
  assert.equal(statusHyphen.state, "bound");
  assert.equal(statusHyphen.bound_asset_count, 2);
  assert.deepEqual(statusUnderscore, statusHyphen);

  // Legacy inspect
  const insp = decoded(await s.call("kdna.inspect", {}));
  assert.equal(insp.status, "accepted");
  assert.equal(insp.bound_asset_count, 2);

  // Legacy overview & overview_all
  const ovAll = decoded(await s.call("kdna.overview_all", {}));
  assert.equal(ovAll.status, "overview_all");
  assert.equal(ovAll.bound_asset_count, 2);
  const ovOne = decoded(await s.call("kdna.overview", { asset_id: "asset:teaching" }));
  assert.equal(ovOne.overview, "kdna.read.overview/1.0.0");
  assert.equal(ovOne.asset.asset_id, "asset:teaching");

  // Legacy catalog_all
  const catAll = decoded(await s.call("kdna.catalog_all", {}));
  assert.equal(catAll.status, "catalog_all");
  assert.equal(catAll.presentation, "compact");
  assert.equal(catAll.bound_asset_count, 2);

  // Legacy task read + kdna.audit + kdna.expand
  const firstEntry = catAll.assets[0];
  const jid = firstEntry.catalog.catalog[0].judgment_id;
  const taskRead = decoded(await s.call("kdna.read", {
    budget_bytes: 1000000,
    presentation: "task",
    view_budget_bytes: 1000000,
    selection: { asset_id: firstEntry.asset_id, asset_version: firstEntry.asset_version, judgment_id: jid },
  }));
  assert.equal(taskRead.status, "ready");
  const auditFull = decoded(await s.call("kdna.audit", {
    audit_ref: taskRead.audit.audit_ref,
    budget_bytes: 1000000,
  }));
  assert.equal(auditFull.envelope.status, "ready");

  const compactRead = decoded(await s.call("kdna.read", {
    budget_bytes: 1000000,
    selection: { asset_id: firstEntry.asset_id, asset_version: firstEntry.asset_version, judgment_ids: [jid] },
  }));
  assert.equal(compactRead.compact, "kdna.read.compact/1.2.0");
  const reduced = compactRead.related_judgments.find(entry => entry.state === "reduced");
  assert.ok(reduced && reduced.handle_id);
  const expanded = decoded(await s.call("kdna.expand", {
    handle_id: reduced.handle_id,
    budget_bytes: 100000,
  }));
  assert.equal(expanded.status, "ready");
  assert.equal(expanded.expanded_target?.id, reduced.id);

  // Legacy kdna.reload
  const reloaded = decoded(await s.call("kdna.reload", {}));
  assert.equal(reloaded.status, "ok");
  assert.equal(reloaded.reloaded_count, 0);

  // Old banned arbitrary-path discovery tools remain strictly rejected
  for (const banned of ["kdna.workspace-load", "kdna.workspace-status", "kdna.load", "kdna.discover"]) {
    assert.equal((await s.call(banned, { path: assetA })).error?.code, -32602, banned);
  }

  // Legacy kdna.cancel revokes the binding
  const cancelled = decoded(await s.call("kdna.cancel", {}));
  assert.equal(cancelled.binding_closed, true);
  assert.equal(decoded(await s.call("kdna.catalog", {})).code, "MCP_BINDING_CANCELLED");
  await s.close();
});

test("(c) core kdna.catalog (single/multi/overview) and kdna.read auto-defaults + expand_handle preserve zero auto-discovery", async t => {
  // 1. Single-asset binding: kdna.read auto-defaults asset_id, asset_version, budget_bytes
  const single = launch(t, { fixture: "graph-dedup-support.kdna" });
  await single.initialize("2026-07-28");

  const catCompact = decoded(await single.call("kdna.catalog", {}));
  assert.equal(catCompact.compact, "kdna.read.compact/1.2.0");
  assert.equal(catCompact.view, "body");
  assert.equal(catCompact.status, "catalog_only");
  const jid = catCompact.catalog[0].judgment_id;

  const catBodyExplicit = decoded(await single.call("kdna.catalog", { presentation: "body" }));
  assert.equal(catBodyExplicit.view, "body");
  assert.equal(catBodyExplicit.status, "catalog_only");
  assert.equal(catBodyExplicit.content.catalog[0].judgment_id, jid);

  const ovSingle = decoded(await single.call("kdna.catalog", { view: "overview" }));
  assert.equal(ovSingle.overview, "kdna.read.overview/1.0.0");
  assert.equal(ovSingle.status, "ready");

  // Auto-defaulted compact read with ONLY judgment_ids
  const autoReadCompact = decoded(await single.call("kdna.read", { judgment_ids: [jid] }));
  assert.equal(autoReadCompact.compact, "kdna.read.compact/1.2.0");
  assert.equal(autoReadCompact.view, "body");
  assert.equal(autoReadCompact.status, "ready");
  assert.deepEqual(autoReadCompact.judgments.map(j => j.id), [jid]);

  // Auto-defaulted full and raw presentation reads with ONLY judgment_ids
  const autoReadFull = decoded(await single.call("kdna.read", { judgment_ids: [jid], presentation: "full" }));
  assert.equal(autoReadFull.channel, "read_envelope");
  assert.equal(autoReadFull.envelope.status, "ready");
  assert.deepEqual(autoReadFull.envelope.content.selected.judgment_ids, [jid]);
  const autoReadRaw = decoded(await single.call("kdna.read", { judgment_ids: [jid], presentation: "raw" }));
  assert.equal(autoReadRaw.channel, "read_envelope");
  assert.equal(autoReadRaw.envelope.status, "ready");
  assert.deepEqual(autoReadRaw.envelope.content.selected.judgment_ids, [jid]);

  // kdna.read expand_handle supports both session retained-handle:<uuid> and direct <kind>:<id>
  const reduced = autoReadCompact.related_judgments.find(entry => entry.state === "reduced");
  assert.ok(reduced?.handle_id);
  const expandedByHandle = decoded(await single.call("kdna.read", { expand_handle: reduced.handle_id }));
  assert.equal(expandedByHandle.status, "ready");
  assert.equal(expandedByHandle.expanded_target?.id, reduced.id);

  const expandedByTarget = decoded(await single.call("kdna.read", { expand_handle: `judgment:${reduced.id}` }));
  assert.equal(expandedByTarget.status, "ready");
  assert.equal(expandedByTarget.expanded_target?.id, reduced.id);

  // Reject unbound/auto-discovered path parameters and mismatched explicit asset_id
  for (const badArgs of [
    { judgment_ids: [jid], path: single.selected },
    { judgment_ids: [jid], cwd: path.dirname(single.selected) },
    { judgment_ids: [jid], allow_read: true },
    { judgment_ids: [jid], expand_handle: reduced.handle_id },
    {},
  ]) {
    assert.equal((await single.call("kdna.read", badArgs)).error?.code, -32602, JSON.stringify(badArgs));
  }
  const wrongAssetRead = await single.call("kdna.read", { judgment_ids: [jid], asset_id: "asset:not-bound" });
  assert.equal(wrongAssetRead.result.isError, true);
  assert.equal(decoded(wrongAssetRead).code, "MCP_ASSET_NOT_BOUND");
  await single.close();

  // 2. Unbound process: kdna.read auto-defaults NEVER auto-discover or bypass operator binding
  const unbound = launch(t);
  await unbound.initialize("2026-07-28");
  const unboundRead = await unbound.call("kdna.read", { judgment_ids: ["j:0"] });
  assert.equal(unboundRead.result.isError, true);
  assert.equal(decoded(unboundRead).code, "MCP_BINDING_REQUIRED");
  const unboundOverview = await unbound.call("kdna.catalog", { view: "overview" });
  assert.equal(unboundOverview.result.isError, true);
  assert.equal(decoded(unboundOverview).code, "MCP_BINDING_REQUIRED");
  await unbound.close();

  // 3. Multi-asset binding: kdna.catalog({}) lists all bound catalogs, view:"overview" lists all overviews,
  //    and kdna.read without asset_id fails closed while kdna.read with asset_id auto-defaults asset_version & budget_bytes
  const tempRoot = makeCanonicalTempRoot("stage02-multi-core-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const assetA = path.join(tempRoot, "cross.kdna");
  const assetB = path.join(tempRoot, "teaching.kdna");
  fs.copyFileSync(path.join(fixtures, "graph-cross.kdna"), assetA);
  fs.copyFileSync(path.join(fixtures, "graph-asset.kdna"), assetB);

  const multi = launch(t, { argv: ["--asset", assetA, "--asset", assetB, "--allow-read"] });
  await multi.initialize("2026-07-28");

  const multiCat = decoded(await multi.call("kdna.catalog", {}));
  assert.equal(multiCat.status, "catalog_all");
  assert.equal(multiCat.bound_asset_count, 2);
  assert.deepEqual(multiCat.assets.map(a => a.asset_id), ["asset:bytes", "asset:teaching"]);

  const multiOv = decoded(await multi.call("kdna.catalog", { view: "overview" }));
  assert.equal(multiOv.status, "overview_all");
  assert.equal(multiOv.bound_asset_count, 2);
  assert.deepEqual(multiOv.assets.map(a => a.asset_id), ["asset:bytes", "asset:teaching"]);

  const multiReadNoSelector = await multi.call("kdna.read", { judgment_ids: ["j:0"] });
  assert.equal(multiReadNoSelector.result.isError, true);
  assert.equal(decoded(multiReadNoSelector).code, "MCP_ASSET_SELECTION_REQUIRED");

  const teachingJid = multiCat.assets[1].catalog.catalog[0].judgment_id;
  const multiReadRouted = decoded(await multi.call("kdna.read", {
    asset_id: "asset:teaching",
    judgment_ids: [teachingJid],
  }));
  assert.equal(multiReadRouted.compact, "kdna.read.compact/1.2.0");
  assert.equal(multiReadRouted.status, "ready");
  assert.equal(multiReadRouted.asset.asset_id, "asset:teaching");
  assert.deepEqual(multiReadRouted.judgments.map(j => j.id), [teachingJid]);
  await multi.close();
});

test("(d) protocol version negotiation (2026-07-28, 2025-*, 2024-11-05, unknown), stateless _meta mode, and server/discover", async t => {
  // 1. Exact version negotiation for every supported protocol version + latest fallback for unknown/newer
  for (const [requested, expected] of [
    ...SUPPORTED_PROTOCOL_VERSIONS.map(v => [v, v]),
    ["2027-01-01", "2026-07-28"],
    ["2020-01-01", "2026-07-28"],
  ]) {
    await t.test(`negotiates ${requested} -> ${expected}`, async t => {
      const s = launch(t);
      const res = await s.rpc("initialize", {
        protocolVersion: requested,
        capabilities: {},
        clientInfo: { name: "negotiation-client", version: "1.0.0" },
      });
      assert.equal(res.error, undefined, JSON.stringify(res));
      assert.equal(res.result.protocolVersion, expected);
      assert.deepEqual(res.result.capabilities, {
        tools: {},
        resources: { subscribe: true, listChanged: true },
      });
      s.notify("notifications/initialized");
      const list = await s.rpc("tools/list");
      assert.deepEqual(list.result.tools.map(tool => tool.name), CORE_TOOLS);
      await s.close();
    });
  }

  // 2. server/discover works statelessly without prior initialize and does not bypass legacy readiness gate
  await t.test("server/discover stateless discovery and legacy gate preservation", async t => {
    const s = launch(t, { fixture: "graph-cross.kdna" });
    const disc = await s.rpc("server/discover", {});
    assert.equal(disc.error, undefined, JSON.stringify(disc));
    assert.equal(disc.result.protocolVersion, "2026-07-28");
    assert.deepEqual(disc.result.supportedProtocolVersions, SUPPORTED_PROTOCOL_VERSIONS);
    assert.deepEqual(disc.result.capabilities, {
      tools: {},
      resources: { subscribe: true, listChanged: true },
    });
    assert.deepEqual(disc.result.tools.map(tool => tool.name), CORE_TOOLS);
    assert.ok(Buffer.byteLength(JSON.stringify({ tools: disc.result.tools }), "utf8") < 3200);

    // Reject unknown params on server/discover
    assert.equal((await s.rpc("server/discover", { path: s.selected })).error?.code, -32602);

    // server/discover is genuinely stateless: legacy tools/list without 2026-07-28 _meta still requires initialize
    assert.equal((await s.rpc("tools/list", {})).error?.code, -32002);
    assert.equal((await s.rpc("tools/list", { _meta: { protocolVersion: "2024-11-05" } })).error?.code, -32002);
    assert.equal((await s.rpc("tools/list", { _meta: { protocolVersion: "2025-11-25" } })).error?.code, -32002);

    // Malformed _meta.protocolVersion fails closed with -32602
    assert.equal((await s.rpc("tools/list", { _meta: { protocolVersion: "" } })).error?.code, -32602);
    assert.equal((await s.rpc("tools/list", { _meta: { protocolVersion: 20260728 } })).error?.code, -32602);

    // Subsequent standard initialize still works cleanly
    const initRes = await s.initialize("2026-07-28");
    assert.equal(initRes.result.protocolVersion, "2026-07-28");
    await s.close();
  });

  // 3. 2026-07-28 stateless mode via _meta: { protocolVersion: "2026-07-28" } without initialize
  await t.test("2026-07-28 stateless tools/list, tools/call, resources/list, and resources/read", async t => {
    const s = launch(t, { fixture: "graph-cross.kdna" });
    const meta2026 = { protocolVersion: "2026-07-28", progressToken: "stateless-1" };

    // tools/list statelessly
    const listRes = await s.rpc("tools/list", { _meta: meta2026 });
    assert.equal(listRes.error, undefined, JSON.stringify(listRes));
    assert.deepEqual(listRes.result.tools.map(tool => tool.name), CORE_TOOLS);

    // resources/list and resources/read statelessly
    const resList = await s.rpc("resources/list", { _meta: meta2026 });
    assert.equal(resList.error, undefined, JSON.stringify(resList));
    assert.deepEqual(
      resList.result.resources.map(r => r.uri),
      ["kdna://asset/asset:bytes/overview", "kdna://asset/asset:bytes/catalog"],
    );
    const resRead = await s.rpc("resources/read", {
      uri: "kdna://asset/asset:bytes/overview",
      _meta: meta2026,
    });
    assert.equal(resRead.error, undefined, JSON.stringify(resRead));
    assert.equal(JSON.parse(resRead.result.contents[0].text).asset.asset_id, "asset:bytes");

    // tools/call (kdna.catalog + auto-defaulted kdna.read) statelessly
    const catRes = await s.call("kdna.catalog", {}, { _meta: meta2026 });
    const cat = decoded(catRes);
    assert.equal(cat.compact, "kdna.read.compact/1.2.0");
    assert.equal(cat.status, "catalog_only");
    const jid = cat.catalog[0].judgment_id;

    const readRes = await s.call("kdna.read", { judgment_ids: [jid] }, { _meta: meta2026 });
    const readCompact = decoded(readRes);
    assert.equal(readCompact.compact, "kdna.read.compact/1.2.0");
    assert.equal(readCompact.status, "ready");
    assert.deepEqual(readCompact.judgments.map(j => j.id), [jid]);

    // Legacy caller without _meta still blocked before initialize (stateless calls do not mutate ready state)
    assert.equal((await s.rpc("tools/list", {})).error?.code, -32002);

    // Security parity: stateless mode on unbound server still refuses reads fail-closed
    const unbound = launch(t);
    const unboundCall = await unbound.call("kdna.catalog", {}, { _meta: meta2026 });
    assert.equal(unboundCall.result.isError, true);
    assert.equal(decoded(unboundCall).code, "MCP_BINDING_REQUIRED");
    await unbound.close();

    await s.close();
  });
});
