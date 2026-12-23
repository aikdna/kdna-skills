import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadCompactView, loadModelView, projectBody } from "../bin/model-view.mjs";
import { makeCanonicalTempRoot } from "./support/canonical-temp-root.mjs";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const MCP_ROOT = path.resolve(TEST_DIR, "..");
const SERVER = process.env.KDNA_MCP_TEST_SERVER || path.join(MCP_ROOT, "bin/kdna-mcp.mjs");
const FIXTURES = process.env.KDNA_PUBLIC_FIXTURES || path.join(MCP_ROOT, "test/fixtures/public-read-native");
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

function launchMcp(t, fixtureName) {
  const temporary = makeCanonicalTempRoot("catalog-hints-mcp-");
  const tmp = path.join(temporary, "tmp");
  fs.mkdirSync(tmp, { mode: 0o700 });
  const selected = path.join(temporary, "selected.kdna");
  fs.copyFileSync(path.join(FIXTURES, fixtureName), selected);
  const child = spawn(process.execPath, [SERVER, "--asset", selected, "--allow-read"], {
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
    } finally {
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

test("MCP kdna.catalog and kdna.catalog_all preserve compact projection cleanly", async t => {
  const client = launchMcp(t, "graph-cross.kdna");
  await client.init();

  const compactCatalog = await client.rpc("tools/call", {
    name: "kdna.catalog",
    arguments: { presentation: "compact" },
  });
  assert.ok(!compactCatalog.error, JSON.stringify(compactCatalog));
  const payload = JSON.parse(compactCatalog.result.content[0].text);
  assert.ok(Array.isArray(payload.catalog) && payload.catalog.length > 0);
  assert.equal(payload.catalog[0].judgment_id !== undefined, true);
  assert.equal(typeof payload.precedence_notice, "string");

  const compactAll = await client.rpc("tools/call", {
    name: "kdna.catalog_all",
    arguments: { presentation: "compact" },
  });
  assert.ok(!compactAll.error, JSON.stringify(compactAll));
  const allPayload = JSON.parse(compactAll.result.content[0].text);
  assert.equal(allPayload.status, "catalog_all");
  assert.equal(allPayload.assets.length, 1);
  assert.deepEqual(allPayload.assets[0].catalog.catalog, payload.catalog);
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
