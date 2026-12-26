import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadCompactView, loadModelView, projectBody } from "../bin/model-view.mjs";
import { bindOperatorInput, MAX_BOUND_ASSET_BYTES } from "../bin/operator-binding.mjs";
import {
  createStdoutLineFraming,
  MAX_CLI_STDOUT_BYTES,
} from "../bin/read-session.mjs";
import { makeCanonicalTempRoot } from "./support/canonical-temp-root.mjs";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const MCP_ROOT = path.resolve(TEST_DIR, "..");
const REPO_ROOT = path.resolve(MCP_ROOT, "..");
const SERVER = process.env.KDNA_MCP_TEST_SERVER || path.join(MCP_ROOT, "bin/kdna-mcp.mjs");
const CLI = process.env.KDNA_MCP_TEST_CLI || path.join(MCP_ROOT, "node_modules/@aikdna/kdna-cli/src/cli.js");
const FIXTURES = process.env.KDNA_PUBLIC_FIXTURES || path.join(MCP_ROOT, "test/fixtures/public-read-native");
const DRAFT_FIXTURE = path.join(REPO_ROOT, "evals/boundary-fidelity/adversarial-domain.draft.json");
const SIBLING_READ_DIR = path.resolve(MCP_ROOT, "..", "..", "kdna", "packages", "kdna-read");
const require = createRequire(import.meta.url);

function makeCatalogEnvelope({ catalogEntries, declarations = [] }) {
  const asset = { asset_id: "asset:routing-test", asset_version: "1.0.0", judgment_version: "1.0.0" };
  const tuple = { container: "0.6.0" };
  const observed = { status: "verified", profile: "profile:a", digest: "sha256:" + "a".repeat(64) };
  return {
    channel: "read_envelope",
    admission_rejection: null,
    control: null,
    transport_failure: null,
    envelope: {
      contract: { id: "kdna.retained-sections", version: "0.1.0-candidate" },
      mode: "catalog",
      request_id: "request:catalog-routing",
      status: "catalog_only",
      tuple,
      asset,
      snapshot_id: "snapshot:routing",
      digests: { A: { observed: "sha256:" + "b".repeat(64), comparison: { state: "not_compared" } } },
      content: {
        catalog: catalogEntries,
        declarations,
        asset_index: [],
        expansion_handles: [],
      },
      states: {
        core: "valid",
        interpretation: "not_evaluated",
        confirmation: "claimed_unverified",
        writer: "insufficient",
        read_permission: "allowed",
        action_authorization: "not_evaluated",
      },
      diagnostics: [],
      omissions: [],
      assessment: { state: "not_evaluated" },
      verification: {
        contract: { id: "kdna.retained-sections", version: "0.1.0-candidate" },
        operation_id: "op:1",
        origin: { snapshot_id: "snapshot:routing", kind: "whole", capture_id: "cap:1", admission_request_digest: "sha256:a", verification_digest: "sha256:a", checked_sections_digest: "sha256:a" },
        request_digest: "sha256:a",
        intent_digest: "sha256:a",
        mode: "catalog",
        origin_verification: {
          signature_integrity: { status: "absent", policy: { requireSignature: false, expectedPublicKeyHex: null }, policy_digest: "sha256:a", read_intent_digest: "sha256:a", capture_id: "cap:1", request_digest: "sha256:a" },
          checksum_integrity: { status: "absent" },
          capture: { identity_scope: "observed_metadata_and_loaded_sections_only", capture_id: "cap:1", input_byte_length: 1024, manifest_bytes_digest: "sha256:a", zip_directory_bytes_digest: "sha256:a", table_frames: [] },
          request_digest: "sha256:a",
          checked_sections: [],
          unchecked_sections: [],
          routing_integrity: "checked",
          runtime_entry_digest: observed,
          whole_container_digest: observed,
          whole_content_digest: observed,
          ir_digest: observed,
          mode: "whole_asset",
          semantic_status: "verified_whole_graph",
        },
        signature_policy_check: { basis: "immutable_origin_signature_receipt", policy: { requireSignature: false, expectedPublicKeyHex: null }, policy_digest: "sha256:a", origin_receipt_digest: "sha256:a", result: "satisfied", new_signature_verification: false },
        new_capture: false,
        io: [],
        new_domain_validation: false,
        new_digest_computation: false,
      },
      receipt: { host_id: "host:a", host_epoch: "epoch:a" },
      budget: { limit_bytes: 1000000, actual_bytes: "0000000000000512", required_bytes: "0000000000000512" },
    },
  };
}

function launchMcpWithArgs(t, argv) {
  const temporary = makeCanonicalTempRoot("catalog-hints-mcp-");
  const tmp = path.join(temporary, "tmp");
  fs.mkdirSync(tmp, { mode: 0o700 });
  const child = spawn(process.execPath, [SERVER, ...argv], {
    cwd: MCP_ROOT,
    env: { ...process.env, TMPDIR: tmp },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  let buf = "";
  let seq = 0;
  const waiting = new Map();
  const exited = new Promise(resolve => child.once("close", code => resolve(code)));
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", c => { stderr += c; });
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", c => {
    buf += c;
    let nl;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const msg = JSON.parse(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
      const w = waiting.get(msg.id);
      if (w) {
        waiting.delete(msg.id);
        clearTimeout(w.timer);
        w.resolve(msg);
      }
    }
  });
  const send = msg => {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(new Error("MCP timeout: " + stderr));
      }, 15000);
      waiting.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify({ ...msg, id }) + "\n");
    });
  };
  t.after(async () => {
    try {
      child.stdin.end();
      await Promise.race([exited, new Promise(r => setTimeout(r, 3000))]);
      if (child.exitCode === null) child.kill("SIGKILL");
      await exited;
    } finally {
      assert.deepEqual(fs.readdirSync(tmp), [], "private snapshots must be cleaned up");
      fs.rmSync(temporary, { recursive: true, force: true });
    }
  });
  return {
    rpc: (method, params = {}) => send({ jsonrpc: "2.0", method, params }),
    notify: (method, params = {}) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n"),
    async init() {
      await this.rpc("initialize", { protocolVersion: "2026-07-28", capabilities: {}, clientInfo: { name: "hints-test", version: "1.0.0" } });
      this.notify("notifications/initialized");
    },
  };
}

function launchMcp(t, fixtureName) {
  const temporary = makeCanonicalTempRoot("catalog-hints-fixture-");
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
  const selected = path.join(temporary, "selected.kdna");
  fs.copyFileSync(path.join(FIXTURES, fixtureName), selected);
  return launchMcpWithArgs(t, ["--asset", selected, "--allow-read"]);
}

function buildSectionedGovernanceFixture(tempRoot) {
  const baseDraft = JSON.parse(fs.readFileSync(DRAFT_FIXTURE, "utf8"));
  baseDraft.sections = [
    {
      id: "section:release-controls",
      number: "1",
      title: "Release & Incident Controls",
      judgments: [
        "j:pin-lts-runtime-floor",
        "j:incident-containment-hotfix",
        "j:never-waivable-ledger-auth-floor",
      ],
    },
    {
      id: "section:cleanup-hygiene",
      number: "2",
      title: "Cleanup & Public Hygiene",
      judgments: [
        "j:confirm-destructive-cleanup",
        "j:sanitize-public-surface-exports",
        "j:preserve-verbatim-audit-evidence",
      ],
    },
  ];
  const draftPath = path.join(tempRoot, "sectioned-governance.draft.json");
  const kdnaPath = path.join(tempRoot, "sectioned-governance.kdna");
  fs.writeFileSync(draftPath, JSON.stringify(baseDraft, null, 2), "utf8");
  const createRes = spawnSync(
    process.execPath,
    [CLI, "create", "--draft", draftPath, "--output", kdnaPath],
    { cwd: MCP_ROOT, encoding: "utf8", timeout: 30000 },
  );
  assert.equal(createRes.status, 0, createRes.stderr || createRes.stdout);
  return kdnaPath;
}

function assertSectionedRoutingHints(payload, label) {
  assert.equal(payload.compact, "kdna.read.compact/1.2.0", `${label}: compact contract`);
  assert.equal(payload.status, "catalog_only", `${label}: catalog_only status`);
  assert.equal(typeof payload.precedence_notice, "string", `${label}: precedence_notice`);
  assert.equal(JSON.stringify(payload).includes("_ipc_"), false, `${label}: zero internal IPC keys leaked`);
  assert.ok(Array.isArray(payload.sections) && payload.sections.length === 2, `${label}: sections populated`);
  assert.ok(Array.isArray(payload.value_order) && payload.value_order.length === 4, `${label}: value_order preserved`);
  assert.ok(typeof payload.asset?.summary === "string" && payload.asset.summary.length > 0, `${label}: orientation summary preserved`);

  const byId = new Map(payload.catalog.map(row => [row.judgment_id, row]));
  assert.equal(byId.size, 6, `${label}: all 6 judgments present`);
  for (const row of payload.catalog) {
    assert.ok(typeof row.when === "string" && row.when.length > 0, `${label}: non-empty when on ${row.judgment_id}`);
    assert.ok(row.section === "1" || row.section === "2", `${label}: non-empty section on ${row.judgment_id}, got ${row.section}`);
  }
  assert.equal(byId.get("j:pin-lts-runtime-floor").section, "1");
  assert.equal(byId.get("j:incident-containment-hotfix").section, "1");
  assert.equal(byId.get("j:incident-containment-hotfix").has_qualify, true, `${label}: has_qualify`);
  assert.equal(byId.get("j:incident-containment-hotfix").has_exception, true, `${label}: has_exception`);
  assert.equal(byId.get("j:sanitize-public-surface-exports").section, "2");
  assert.equal(byId.get("j:sanitize-public-surface-exports").has_conflict, true, `${label}: has_conflict on sanitize`);
  assert.equal(byId.get("j:preserve-verbatim-audit-evidence").section, "2");
  assert.equal(byId.get("j:preserve-verbatim-audit-evidence").has_conflict, true, `${label}: has_conflict on preserve`);

  assert.equal(payload.catalog_routing_summary?.cue_source, "scope", `${label}: cue_source`);
  assert.equal(payload.catalog_routing_summary?.all_have_boundary, true, `${label}: all_have_boundary`);
  assert.deepEqual(payload.catalog_routing_summary?.counts, {
    judgments: 6,
    conflict: 2,
    qualify: 1,
    boundary: 6,
    exception: 1,
  }, `${label}: catalog_routing_summary.counts`);
}

test("legacy bare catalog envelopes stay backward compatible through projectBody and compactReadResult", () => {
  const modelView = loadModelView();
  const compactView = loadCompactView();
  assert.ok(modelView && compactView);

  const legacy = makeCatalogEnvelope({
    catalogEntries: [
      { judgment_id: "j:first", focus: "When should we cut scope?" },
      { judgment_id: "j:second", focus: "How should we report open risks?" },
    ],
  });
  const body = projectBody(modelView, legacy);
  assert.equal(body.view, "body");
  assert.equal(body.content.catalog.length, 2);
  assert.equal(body.content.catalog[0].judgment_id, "j:first");
  assert.equal(body.content.catalog[0].when, undefined);

  const compact = compactView.compactReadResult(body, { includeHandles: true, envelope: legacy.envelope });
  assert.equal(compact.catalog.length, 2);
  assert.equal(compact.catalog[0].judgment_id, "j:first");
  assert.equal(compact.catalog[0].focus, "When should we cut scope?");
  assert.equal(compact.catalog_routing_summary, undefined);
});

test("MCP kdna.catalog (default & explicit compact), kdna.catalog_all, and resources/read preserve partial-boundary routing hints across subprocess IPC", async t => {
  const client = launchMcp(t, "graph-cross.kdna");
  await client.init();

  for (const [label, args] of [
    ["default omitted presentation", {}],
    ["explicit compact presentation", { presentation: "compact" }],
  ]) {
    const resp = await client.rpc("tools/call", { name: "kdna.catalog", arguments: args });
    assert.ok(!resp.error, JSON.stringify(resp));
    const payload = JSON.parse(resp.result.content[0].text);
    assert.equal(payload.compact, "kdna.read.compact/1.2.0", label);
    assert.equal(typeof payload.precedence_notice, "string", label);
    assert.equal(payload.catalog.length, 3, label);
    for (const row of payload.catalog) {
      assert.ok(typeof row.when === "string" && row.when.length > 0, `${label}: non-empty when on ${row.judgment_id}`);
    }
    const j0 = payload.catalog.find(row => row.judgment_id === "j:0");
    assert.equal(j0.has_boundary, true, `${label}: partial-boundary asset emits per-row has_boundary`);
    assert.equal(j0.has_exception, true, `${label}: has_exception`);
    assert.equal(payload.catalog_routing_summary?.all_have_boundary, undefined, label);
    assert.deepEqual(payload.catalog_routing_summary?.counts, {
      judgments: 3,
      conflict: 0,
      qualify: 0,
      boundary: 1,
      exception: 1,
    }, label);
  }

  const defaultCatalog = JSON.parse((await client.rpc("tools/call", { name: "kdna.catalog", arguments: {} })).result.content[0].text);
  const compactAll = await client.rpc("tools/call", { name: "kdna.catalog_all", arguments: {} });
  assert.ok(!compactAll.error, JSON.stringify(compactAll));
  const allPayload = JSON.parse(compactAll.result.content[0].text);
  assert.equal(allPayload.status, "catalog_all");
  assert.equal(allPayload.presentation, "compact");
  assert.equal(allPayload.assets.length, 1);
  assert.deepEqual(allPayload.assets[0].catalog.catalog, defaultCatalog.catalog);
  assert.deepEqual(allPayload.assets[0].catalog.catalog_routing_summary, defaultCatalog.catalog_routing_summary);

  const resourceResp = await client.rpc("resources/read", { uri: "kdna://asset/asset:bytes/catalog" });
  assert.ok(!resourceResp.error, JSON.stringify(resourceResp));
  const resourcePayload = JSON.parse(resourceResp.result.contents[0].text);
  assert.equal(resourcePayload.compact, "kdna.read.compact/1.2.0");
  assert.deepEqual(resourcePayload.catalog, defaultCatalog.catalog);
  assert.deepEqual(resourcePayload.catalog_routing_summary, defaultCatalog.catalog_routing_summary);

  // Explicit presentation:"body" stays backward compatible
  const explicitBody = await client.rpc("tools/call", { name: "kdna.catalog", arguments: { presentation: "body" } });
  assert.ok(!explicitBody.error, JSON.stringify(explicitBody));
  const bodyPayload = JSON.parse(explicitBody.result.content[0].text);
  assert.equal(bodyPayload.view_contract, "kdna.read.model-view/0.2.0");
  assert.equal(bodyPayload.compact, undefined);
  assert.ok(Array.isArray(bodyPayload.content?.catalog) && bodyPayload.content.catalog.length === 3);
});

test("MCP kdna.catalog (default & compact), resources/read, and password-protected assets preserve full sectioned routing hints across real subprocess IPC", async t => {
  const tempRoot = makeCanonicalTempRoot("catalog-hints-sectioned-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const plainPath = buildSectionedGovernanceFixture(tempRoot);

  // 1. Plaintext sectioned fixture: default omitted presentation, explicit compact, resources/read, and explicit body
  const plainClient = launchMcpWithArgs(t, ["--asset", plainPath, "--allow-read"]);
  await plainClient.init();

  const defaultResp = await plainClient.rpc("tools/call", { name: "kdna.catalog", arguments: {} });
  assert.ok(!defaultResp.error, JSON.stringify(defaultResp));
  const defaultPayload = JSON.parse(defaultResp.result.content[0].text);
  assertSectionedRoutingHints(defaultPayload, "default kdna.catalog");

  const compactResp = await plainClient.rpc("tools/call", { name: "kdna.catalog", arguments: { presentation: "compact" } });
  assert.ok(!compactResp.error, JSON.stringify(compactResp));
  const compactPayload = JSON.parse(compactResp.result.content[0].text);
  assertSectionedRoutingHints(compactPayload, "explicit compact kdna.catalog");
  assert.deepEqual(compactPayload.catalog, defaultPayload.catalog);
  assert.deepEqual(compactPayload.catalog_routing_summary, defaultPayload.catalog_routing_summary);

  const resCatalog = await plainClient.rpc("resources/read", {
    uri: "kdna://asset/asset:synthetic-release-governance/catalog",
  });
  assert.ok(!resCatalog.error, JSON.stringify(resCatalog));
  assertSectionedRoutingHints(JSON.parse(resCatalog.result.contents[0].text), "resources/read .../catalog");

  // Full raw envelope remains clean (zero internal IPC properties)
  const fullResp = await plainClient.rpc("tools/call", { name: "kdna.catalog", arguments: { presentation: "full" } });
  assert.ok(!fullResp.error, JSON.stringify(fullResp));
  assert.equal(fullResp.result.content[0].text.includes("_ipc_"), false);

  // 2. Password-protected sectioned fixture also re-hydrates WeakMap hints cleanly
  const passFile = path.join(tempRoot, "pw.txt");
  const lockedPath = path.join(tempRoot, "sectioned-governance-locked.kdna");
  fs.writeFileSync(passFile, "routing-hints-passphrase-060\n", { mode: 0o600 });
  const protectRes = spawnSync(
    process.execPath,
    [CLI, "protect", plainPath, "--output", lockedPath, "--password-file", passFile],
    { cwd: MCP_ROOT, encoding: "utf8", timeout: 30000 },
  );
  assert.equal(protectRes.status, 0, protectRes.stderr || protectRes.stdout);

  const lockedClient = launchMcpWithArgs(t, ["--asset", lockedPath, "--allow-read", "--password-file", passFile]);
  await lockedClient.init();
  const lockedCatalog = await lockedClient.rpc("tools/call", { name: "kdna.catalog", arguments: {} });
  assert.ok(!lockedCatalog.error, JSON.stringify(lockedCatalog));
  assertSectionedRoutingHints(JSON.parse(lockedCatalog.result.content[0].text), "protected default kdna.catalog");
});

test("enhanced catalog routing hints (when, section, brake flags, catalog_routing_summary) pass through unclipped when Read provides them", { skip: !fs.existsSync(path.join(SIBLING_READ_DIR, "package.json")) }, () => {
  const siblingModelView = loadModelView(SIBLING_READ_DIR);
  const siblingCompactView = loadCompactView(SIBLING_READ_DIR);
  const siblingUtil = require(path.join(SIBLING_READ_DIR, "src/util.js"));
  assert.ok(siblingModelView && siblingCompactView && typeof siblingUtil.setCatalogRoutingHints === "function");

  const enriched = makeCatalogEnvelope({
    catalogEntries: [
      { judgment_id: "j:lead", focus: "Should essays lead with the claim?" },
      { judgment_id: "j:limit", focus: "When may a metric omit sample size?" },
    ],
  });
  siblingUtil.setCatalogRoutingHints(enriched.envelope.content, {
    "j:lead": {
      when: "Pre-publication edits of analytical essays",
      section: "1",
      has_conflict: true,
      has_boundary: true,
      has_exception: true,
    },
    "j:limit": {
      when: "Fact-checks citing benchmark numbers",
      section: "1",
      has_qualify: true,
      has_boundary: true,
    },
  });

  const body = projectBody(siblingModelView, enriched);
  const compact = siblingCompactView.compactReadResult(body, {
    includeHandles: true,
    envelope: enriched.envelope,
  });

  assert.equal(compact.catalog[0].when, "Pre-publication edits of analytical essays");
  assert.equal(compact.catalog[0].section, "1");
  assert.equal(compact.catalog[0].has_conflict, true);
  assert.equal(compact.catalog[0].has_exception, true);
  assert.equal(compact.catalog[1].when, "Fact-checks citing benchmark numbers");
  assert.equal(compact.catalog[1].has_qualify, true);
  assert.equal(compact.catalog_routing_summary?.all_have_boundary, true);
  assert.deepEqual(compact.catalog_routing_summary?.counts, {
    judgments: 2,
    conflict: 1,
    qualify: 1,
    boundary: 2,
    exception: 1,
  });
});

test("operator-binding enforces unified 16 MiB single-file ceiling at startup and hot-refresh", t => {
  assert.equal(MAX_BOUND_ASSET_BYTES, 16 * 1024 * 1024);
  const tempRoot = makeCanonicalTempRoot("binding-size-cap-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));

  const overCap = path.join(tempRoot, "oversize.kdna");
  fs.writeFileSync(overCap, Buffer.alloc(0));
  fs.truncateSync(overCap, MAX_BOUND_ASSET_BYTES + 1);

  assert.throws(
    () => bindOperatorInput(["--asset", overCap, "--allow-read"]),
    err => err?.code === "MCP_BINDING_INVALID",
    "files strictly larger than 16 MiB must be rejected at startup",
  );

  // Hot-refresh checkDiskChange must also reject an in-place replacement > 16 MiB
  const live = path.join(tempRoot, "live.kdna");
  fs.copyFileSync(path.join(FIXTURES, "graph-cross.kdna"), live);
  const binding = bindOperatorInput(["--asset", live, "--allow-read"]);
  t.after(() => { try { binding.close(); } catch { /* ignore */ } });
  assert.equal(binding.state, "bound");

  fs.truncateSync(live, MAX_BOUND_ASSET_BYTES + 1);
  assert.equal(binding.assets[0].checkDiskChange({ force: true }).status, "unavailable");
});

test("read-session stdout framing handles >8 MiB JSON lines cleanly up to 25 MiB and fails closed above 25 MiB", () => {
  assert.equal(MAX_CLI_STDOUT_BYTES, 25 * 1024 * 1024);

  // 10 MiB (> 8 MiB legacy ceiling) JSON line split into 64 KiB chunks parses cleanly
  const payloadPad = "x".repeat(10 * 1024 * 1024);
  const jsonLine = Buffer.from(JSON.stringify({ ok: true, pad: payloadPad }) + "\n", "utf8");
  assert.ok(jsonLine.length > 8 * 1024 * 1024 && jsonLine.length < MAX_CLI_STDOUT_BYTES);

  const lines = [];
  let overflowed = false;
  const framing = createStdoutLineFraming({
    maxBytes: MAX_CLI_STDOUT_BYTES,
    onLine: bytes => {
      lines.push(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    },
    onOverflow: () => { overflowed = true; },
  });
  const chunkSize = 64 * 1024;
  for (let i = 0; i < jsonLine.length; i += chunkSize) {
    framing.push(jsonLine.subarray(i, Math.min(i + chunkSize, jsonLine.length)));
  }
  assert.equal(overflowed, false);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].ok, true);
  assert.equal(lines[0].pad.length, payloadPad.length);

  // > 25 MiB line triggers fail-closed overflow without delivering partial output
  let overflowTriggered = false;
  const deliveredAfterOverflow = [];
  const strictFraming = createStdoutLineFraming({
    maxBytes: MAX_CLI_STDOUT_BYTES,
    onLine: bytes => { deliveredAfterOverflow.push(bytes); },
    onOverflow: () => { overflowTriggered = true; },
  });
  const oneMib = Buffer.alloc(1024 * 1024, 0x61);
  for (let i = 0; i < 25; i++) strictFraming.push(oneMib);
  assert.equal(overflowTriggered, false, "exactly 25 MiB buffered must not overflow yet");
  strictFraming.push(Buffer.from("z\n"));
  assert.equal(overflowTriggered, true, "25 MiB + 1 byte must overflow fail-closed");
  assert.equal(deliveredAfterOverflow.length, 0);
});
