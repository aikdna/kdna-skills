import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { makeCanonicalTempRoot } from "./support/canonical-temp-root.mjs";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const MCP_ROOT = path.resolve(TEST_DIR, "..");
const REPO_ROOT = path.resolve(MCP_ROOT, "..");
const SERVER = process.env.KDNA_MCP_TEST_SERVER || path.join(MCP_ROOT, "bin/kdna-mcp.mjs");
const CLI = process.env.KDNA_MCP_TEST_CLI || path.join(MCP_ROOT, "node_modules/@aikdna/kdna-cli/src/cli.js");
const FIXTURES = process.env.KDNA_PUBLIC_FIXTURES || path.join(MCP_ROOT, "test/fixtures/public-read-native");
const DRAFT_FIXTURE = path.join(REPO_ROOT, "evals/boundary-fidelity/adversarial-domain.draft.json");
const require = createRequire(import.meta.url);
const Ajv = require("ajv");

const EXPECTED_REALITY_HEADER =
  "Reality > File: verified live facts (primary sources, current state, and direct observations) take precedence over stale factual premises in this file; note any stale premise explicitly while keeping human priorities, boundaries, and conflict brakes intact.";

function decoded(response) {
  assert.ok(!response.error, JSON.stringify(response));
  return JSON.parse(response.result.content[0].text);
}

function launch(t, options = {}) {
  const temporary = makeCanonicalTempRoot("read-all-mcp-");
  const tmp = path.join(temporary, "tmp");
  fs.mkdirSync(tmp, { mode: 0o700 });
  const selected = path.join(temporary, "selected.kdna");
  if (options.fixture) fs.copyFileSync(path.join(FIXTURES, options.fixture), selected);
  const argv = [SERVER, ...(options.argv ?? (options.fixture ? ["--asset", selected, "--allow-read"] : []))];
  const child = spawn(process.execPath, argv, {
    cwd: MCP_ROOT,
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
      }, 15000);
      waiting.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify(payload) + "\n");
    });
  }
  const api = {
    tmp,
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
        clientInfo: { name: "read-all-verifier", version: "1.0.0" },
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

function compileDraft(tempRoot, name, draft) {
  const draftPath = path.join(tempRoot, `${name}.draft.json`);
  const kdnaPath = path.join(tempRoot, `${name}.kdna`);
  fs.writeFileSync(draftPath, JSON.stringify(draft, null, 2), "utf8");
  const res = spawnSync(
    process.execPath,
    [CLI, "create", "--draft", draftPath, "--output", kdnaPath],
    { cwd: MCP_ROOT, encoding: "utf8", timeout: 30000 },
  );
  assert.equal(res.status, 0, res.stderr || res.stdout);
  return kdnaPath;
}

test("kdna.read all:true succeeds in 1 turn for small assets (<=25 judgments & <=32 KiB compact) and validates schema under 3,200 B", async t => {
  const s = launch(t, { fixture: "graph-cross.kdna" });
  await s.initialize("2026-07-28");

  const listRes = await s.rpc("tools/list");
  const listBytes = Buffer.byteLength(JSON.stringify(listRes.result), "utf8");
  assert.ok(listBytes < 3200, `tools/list must remain < 3200 B, got ${listBytes} B`);

  const readTool = listRes.result.tools.find(tool => tool.name === "kdna.read");
  assert.deepEqual(readTool.inputSchema.properties.all, { type: "boolean" });
  const ajv = new Ajv({ strict: false });
  const validateRead = ajv.compile(readTool.inputSchema);
  assert.equal(validateRead({ all: true }), true);
  assert.equal(validateRead({ all: true, asset_id: "asset:bytes" }), true);
  assert.equal(validateRead({ all: true, path: "/etc/passwd" }), false);

  const cat = decoded(await s.call("kdna.catalog", {}));
  assert.equal(cat.compact, "kdna.read.compact/1.2.0");
  const expectedIds = cat.catalog.map(entry => entry.judgment_id);
  assert.ok(expectedIds.length >= 1 && expectedIds.length <= 25);

  const readAllResp = await s.call("kdna.read", { all: true });
  assert.notEqual(readAllResp.result.isError, true, JSON.stringify(readAllResp));
  const payloadBytes = Buffer.byteLength(readAllResp.result.content[0].text, "utf8");
  assert.ok(payloadBytes <= 32768, `expected <= 32768 B, got ${payloadBytes} B`);

  const readAll = decoded(readAllResp);
  assert.equal(readAll.compact, "kdna.read.compact/1.2.0");
  assert.equal(readAll.status, "ready");
  assert.equal(readAll.precedence_notice, EXPECTED_REALITY_HEADER);
  assert.deepEqual(readAll.judgments.map(j => j.id).sort(), [...expectedIds].sort());

  // Mutual exclusion & malformed all values fail closed with JSON-RPC -32602
  for (const badArgs of [
    { all: false },
    { all: "true" },
    { all: true, judgment_ids: [expectedIds[0]] },
    { all: true, judgment_id: expectedIds[0] },
    { all: true, expand_handle: `judgment:${expectedIds[0]}` },
    { all: true, selection: { asset_id: "asset:bytes", asset_version: "1.0.0", judgment_ids: [expectedIds[0]] } },
    { all: true, path: s.selected },
  ]) {
    assert.equal((await s.call("kdna.read", badArgs)).error?.code, -32602, JSON.stringify(badArgs));
  }

  // Unbound asset_id on 1-asset binding fails closed
  const wrongAsset = await s.call("kdna.read", { all: true, asset_id: "asset:not-bound" });
  assert.equal(wrongAsset.result.isError, true);
  assert.equal(decoded(wrongAsset).code, "MCP_ASSET_NOT_BOUND");
  await s.close();

  // Unbound server fails closed with MCP_BINDING_REQUIRED
  const unbound = launch(t);
  await unbound.initialize("2026-07-28");
  const unboundRes = await unbound.call("kdna.read", { all: true });
  assert.equal(unboundRes.result.isError, true);
  assert.equal(decoded(unboundRes).code, "MCP_BINDING_REQUIRED");
  await unbound.close();

  // Multi-asset binding requires explicit asset_id/artifact_digest and routes cleanly when supplied
  const tempRoot = makeCanonicalTempRoot("read-all-multi-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const assetA = path.join(tempRoot, "cross.kdna");
  const assetB = path.join(tempRoot, "teaching.kdna");
  fs.copyFileSync(path.join(FIXTURES, "graph-cross.kdna"), assetA);
  fs.copyFileSync(path.join(FIXTURES, "graph-asset.kdna"), assetB);

  const multi = launch(t, { argv: ["--asset", assetA, "--asset", assetB, "--allow-read"] });
  await multi.initialize("2026-07-28");
  const missingSel = await multi.call("kdna.read", { all: true });
  assert.equal(missingSel.result.isError, true);
  assert.equal(decoded(missingSel).code, "MCP_ASSET_SELECTION_REQUIRED");

  const routed = await multi.call("kdna.read", { all: true, asset_id: "asset:teaching" });
  assert.notEqual(routed.result.isError, true, JSON.stringify(routed));
  const routedVal = decoded(routed);
  assert.equal(routedVal.asset.asset_id, "asset:teaching");
  assert.equal(routedVal.compact, "kdna.read.compact/1.2.0");
  await multi.close();
});

test("kdna.read all:true enforces strict dual guard (>25 judgments AND >32 KiB payload fail closed with KDNA_READ_ALL_TOO_LARGE)", async t => {
  const tempRoot = makeCanonicalTempRoot("read-all-guards-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));

  const baseDraft = JSON.parse(fs.readFileSync(DRAFT_FIXTURE, "utf8"));

  // 1. Over-count fixture: 26 judgments (> 25 ceiling)
  const overCountDraft = structuredClone(baseDraft);
  overCountDraft.asset.id = "synthetic-over-count-26";
  overCountDraft.asset.title = "Synthetic 26-Judgment Asset";
  for (let i = overCountDraft.judgments.length; i < 26; i++) {
    overCountDraft.judgments.push({
      id: `j:count-rule-${String(i).padStart(2, "0")}`,
      focus: `Which threshold governs operational rule ${i}?`,
      answer_kind: "preference",
      statement: `Apply verification check ${i} before release.`,
      applies_when: `Changes touching component ${i}.`,
      boundaries: `Yields when verified live evidence shows component ${i} is unaffected.`,
      reasons: [`Check ${i} prevented silent regressions in earlier releases.`],
    });
  }
  const overCountPath = compileDraft(tempRoot, "over-count-26", overCountDraft);

  const countServer = launch(t, { argv: ["--asset", overCountPath, "--allow-read"] });
  await countServer.initialize("2026-07-28");
  const countResp = await countServer.call("kdna.read", { all: true });
  assert.equal(countResp.result.isError, true);
  const countErr = decoded(countResp);
  assert.equal(countErr.status, "rejected");
  assert.equal(countErr.code, "KDNA_READ_ALL_TOO_LARGE");
  assert.equal(countErr.reason, "judgment_count_exceeded");
  assert.equal(countErr.judgment_count, 26);
  assert.equal(countErr.max_judgments, 25);
  assert.equal(countErr.max_bytes, 32768);
  assert.equal(countErr.action_authorized, false);
  assert.match(countErr.next, /kdna\.catalog/);
  assert.match(countErr.next, /judgment_ids/);
  await countServer.close();

  // 2. Under-count (<= 25) but over-byte (> 32,768 B compact payload) fixture: 18 rich judgments
  const overByteDraft = structuredClone(baseDraft);
  overByteDraft.asset.id = "synthetic-over-bytes-18";
  overByteDraft.asset.title = "Synthetic Dense 18-Judgment Asset";
  const denseProse = "Detailed operational rationale with explicit rollback preconditions, cross-service dependency boundaries, canary telemetry checkpoints, and incident containment constraints. ".repeat(12);
  for (let i = overByteDraft.judgments.length; i < 18; i++) {
    overByteDraft.judgments.push({
      id: `j:dense-rule-${String(i).padStart(2, "0")}`,
      focus: `When evaluating high-stakes dense operational trade-off ${i} across multi-region services, which guardrail governs?`,
      answer_kind: "preference",
      statement: `Enforce dense guardrail ${i}: ${denseProse}`,
      applies_when: `Multi-region rollouts affecting tier-${i} customer traffic and stateful migrations.`,
      boundaries: `Stop immediately when live telemetry disagrees on tier-${i}: ${denseProse.slice(0, 400)}`,
      reasons: [
        `Historical incident ${i} demonstrated cascading failure when guardrail ${i} was bypassed under load. ${denseProse.slice(0, 500)}`,
      ],
    });
  }
  const overBytePath = compileDraft(tempRoot, "over-bytes-18", overByteDraft);

  const byteServer = launch(t, { argv: ["--asset", overBytePath, "--allow-read"] });
  await byteServer.initialize("2026-07-28");

  for (const args of [
    { all: true },
    { all: true, presentation: "body" },
    { all: true, presentation: "full" },
    { all: true, presentation: "raw" },
    { all: true, presentation: "task", view_budget_bytes: 1000000 },
  ]) {
    const resp = await byteServer.call("kdna.read", args);
    assert.equal(resp.result.isError, true, `expected rejection for ${JSON.stringify(args)}`);
    const err = decoded(resp);
    assert.equal(err.status, "rejected");
    assert.equal(err.code, "KDNA_READ_ALL_TOO_LARGE");
    assert.equal(err.reason, "payload_bytes_exceeded");
    assert.equal(err.judgment_count, 18);
    assert.equal(err.max_judgments, 25);
    assert.equal(err.max_bytes, 32768);
    assert.ok(err.actual_bytes > 32768, `expected actual_bytes > 32768, got ${err.actual_bytes}`);
    assert.equal(err.action_authorized, false);
    assert.match(err.next, /kdna\.catalog/);
  }

  // Two-step kdna.catalog -> kdna.read with 1 specific judgment_id still succeeds cleanly on the same file
  const singleRead = await byteServer.call("kdna.read", { judgment_ids: ["j:dense-rule-10"] });
  assert.notEqual(singleRead.result.isError, true, JSON.stringify(singleRead));
  assert.equal(decoded(singleRead).status, "ready");
  await byteServer.close();
});
