import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { makeCanonicalTempRoot } from "./support/canonical-temp-root.mjs";
import {
  normalizeHookPath,
  resolveLockTargetPath,
} from "../../scripts/kdna-agent-hook.mjs";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const MCP_ROOT = path.resolve(TEST_DIR, "..");
const REPO_ROOT = path.resolve(MCP_ROOT, "..");
const SERVER = process.env.KDNA_MCP_TEST_SERVER || path.join(MCP_ROOT, "bin/kdna-mcp.mjs");
const CLI = process.env.KDNA_MCP_TEST_CLI || path.join(MCP_ROOT, "node_modules/@aikdna/kdna-cli/src/cli.js");
const HOOK_SCRIPT = path.join(REPO_ROOT, "scripts/kdna-agent-hook.mjs");
const DRAFT_FIXTURE = path.join(REPO_ROOT, "evals/boundary-fidelity/adversarial-domain.draft.json");

const INIT_PARAMS = {
  protocolVersion: "2024-11-05",
  capabilities: {},
  clientInfo: { name: "e2e-closed-loop-verifier", version: "1.0.0" },
};
const BUDGET = { budget_bytes: 1000000 };

function sha256Prefixed(filePath) {
  return "sha256:" + createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function runCli(args) {
  const res = spawnSync(process.execPath, [CLI, ...args], {
    cwd: MCP_ROOT,
    encoding: "utf8",
    timeout: 30000,
  });
  assert.equal(res.status, 0, `CLI ${args[0]} failed (exit ${res.status}): ${res.stderr || res.stdout}`);
  return JSON.parse(res.stdout);
}

function runHookCli(args, { stdinText = null, expectedStatus = 0 } = {}) {
  const res = spawnSync(process.execPath, [HOOK_SCRIPT, ...args], {
    cwd: REPO_ROOT,
    input: stdinText ?? undefined,
    encoding: "utf8",
    timeout: 15000,
  });
  assert.equal(res.status, expectedStatus, `Hook ${args[0]} failed (exit ${res.status}): ${res.stderr || res.stdout}`);
  return JSON.parse(res.stdout);
}

function decoded(response) {
  assert.ok(!response.error, JSON.stringify(response));
  return JSON.parse(response.result.content[0].text);
}

function launchMcp(t, argv, tmpDir) {
  const child = spawn(process.execPath, [SERVER, ...argv], {
    cwd: MCP_ROOT,
    env: { ...process.env, TMPDIR: tmpDir },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  let pendingText = "";
  let counter = 0;
  let final = null;
  const waiting = new Map();
  const received = [];
  const exited = new Promise(resolve => {
    child.once("close", (code, signal) => {
      final = { code, signal };
      for (const waiter of waiting.values()) {
        clearTimeout(waiter.timer);
        waiter.reject(new Error("MCP exited before response: " + stderr));
      }
      waiting.clear();
      resolve(final);
    });
  });

  child.stdin.on("error", () => undefined);
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", chunk => { stderr += chunk; });
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", chunk => {
    pendingText += chunk;
    let newline;
    while ((newline = pendingText.indexOf("\n")) !== -1) {
      const line = pendingText.slice(0, newline);
      pendingText = pendingText.slice(newline + 1);
      const msg = JSON.parse(line);
      received.push(msg);
      if (msg.id !== undefined) {
        const waiter = waiting.get(msg.id);
        if (waiter) {
          waiting.delete(msg.id);
          clearTimeout(waiter.timer);
          waiter.resolve(msg);
        }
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
      }, 8000);
      waiting.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify(payload) + "\n");
    });
  }

  const api = {
    received,
    rpc: (method, params = {}) => send({ jsonrpc: "2.0", method, params }),
    call: (name, args = {}) => send({ jsonrpc: "2.0", method: "tools/call", params: { name, arguments: args } }),
    notify: (method, params = {}) => {
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
    },
    async initialize() {
      const res = await this.rpc("initialize", INIT_PARAMS);
      assert.equal(res.result?.protocolVersion, "2024-11-05", JSON.stringify(res));
      assert.deepEqual(res.result?.capabilities, {
        tools: {},
        resources: { subscribe: true, listChanged: true },
      });
      this.notify("notifications/initialized");
    },
    async close(expectedCode = 0) {
      if (!final) child.stdin.end();
      const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
      const exit = await exited;
      clearTimeout(timer);
      if (expectedCode !== null) assert.equal(exit.code, expectedCode, stderr);
      return exit;
    },
  };

  t.after(async () => {
    await api.close(null);
  });

  return api;
}

test("end-to-end closed loop: kdna.lock/1.0.0 -> session-start -> MCP resources & closure read -> pre-tool-use -> kdna.propose -> stop -> draft-patch/activate hot-refresh", async t => {
  const workspace = makeCanonicalTempRoot("kdna-e2e-closed-loop-");
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));

  const tmpDir = path.join(workspace, "tmp");
  const assetsDir = path.join(workspace, "assets");
  const proposalDir = path.join(workspace, ".kdna-proposals");
  const archiveDir = path.join(workspace, ".kdna-archive");
  fs.mkdirSync(tmpDir, { mode: 0o700 });
  fs.mkdirSync(assetsDir, { mode: 0o700 });
  fs.mkdirSync(proposalDir, { mode: 0o700 });

  const baseDraftPath = path.join(workspace, "governance.draft.json");
  const liveAssetPath = path.join(assetsDir, "governance.kdna");
  fs.copyFileSync(DRAFT_FIXTURE, baseDraftPath);

  const createRes = runCli(["create", "--draft", baseDraftPath, "--output", liveAssetPath, "--allow-create", "--format", "json"]);
  assert.equal(createRes.status, "saved");
  const inspectInitial = runCli(["inspect", liveAssetPath]);
  assert.equal(inspectInitial.status, "accepted");
  assert.equal(inspectInitial.tuple.container, "0.6.0");

  const assetId = inspectInitial.asset.asset_id;
  const assetVersion1 = inspectInitial.asset.asset_version;
  const digestA1 = inspectInitial.digests.A.observed;
  const irDigest1 = inspectInitial.ir_digest;
  assert.equal(assetId, "asset:synthetic-release-governance");
  assert.equal(assetVersion1, "1.0.0");
  assert.equal(digestA1, sha256Prefixed(liveAssetPath));
  assert.match(irDigest1, /^sha256:[0-9a-f]{64}$/);

  // ── Step 1: Generate desktop-exported kdna.lock/1.0.0 & verify cross-platform path normalization ──
  const lockPath = path.join(workspace, "kdna.lock");
  const writeLock = ({ file, version, digestA, irDigest }) => {
    fs.writeFileSync(
      lockPath,
      JSON.stringify({
        schema: "kdna.lock/1.0.0",
        assets: [
          {
            asset_id: assetId,
            asset_version: version,
            file,
            artifact_digest: digestA,
            ir_digest: irDigest,
          },
        ],
      }, null, 2) + "\n",
    );
  };
  writeLock({
    file: "./assets/governance.kdna",
    version: assetVersion1,
    digestA: digestA1,
    irDigest: irDigest1,
  });

  // Verify cross-platform Windows, macOS, and Linux path normalization rules
  assert.equal(
    normalizeHookPath("C:/Projects/Governance/kdna.lock", "win32"),
    "c:\\Projects\\Governance\\kdna.lock",
  );
  assert.equal(
    resolveLockTargetPath("C:\\Projects\\Governance", ".\\assets\\governance.kdna", "win32"),
    "c:\\Projects\\Governance\\assets\\governance.kdna",
  );
  assert.equal(
    resolveLockTargetPath("C:\\Projects\\Governance", "./assets/governance.kdna", "win32"),
    "c:\\Projects\\Governance\\assets\\governance.kdna",
  );
  assert.equal(
    resolveLockTargetPath("/opt/dev/project", ".\\assets\\governance.kdna", "darwin"),
    "/opt/dev/project/assets/governance.kdna",
  );
  assert.equal(
    resolveLockTargetPath("/srv/ci/project", "./assets/governance.kdna", "linux"),
    "/srv/ci/project/assets/governance.kdna",
  );
  assert.throws(
    () => resolveLockTargetPath("C:\\Projects\\Governance", "..\\outside.kdna", "win32"),
    /KDNA_HOOK_PATH_TRAVERSAL/,
  );

  // ── Step 2: kdna-agent-hook.mjs session-start verifies lock, digest, ir_digest, and baseline ──
  const sessionStart1 = runHookCli(["session-start", "--cwd", workspace, "--strict"]);
  assert.equal(sessionStart1.status, "ok");
  assert.equal(sessionStart1.action_authorized, false);
  assert.equal(sessionStart1.hookSpecificOutput?.hookEventName, "SessionStart");
  assert.equal(sessionStart1.locked_assets.length, 1);
  assert.equal(sessionStart1.locked_assets[0].asset_id, assetId);
  assert.equal(sessionStart1.locked_assets[0].asset_version, assetVersion1);
  assert.equal(sessionStart1.locked_assets[0].declared_digest, digestA1);
  assert.equal(sessionStart1.locked_assets[0].observed_digest, digestA1);
  assert.equal(sessionStart1.locked_assets[0].ir_digest, irDigest1);
  assert.match(sessionStart1.additionalContext, /KDNA locked baseline/i);
  assert.match(sessionStart1.additionalContext, /asset:synthetic-release-governance@1\.0\.0/);

  // ── Step 3: Live stdio MCP resources/list + subscribe + read + kdna.read mandatory closure ──
  const mcp = launchMcp(t, [
    "--asset", liveAssetPath,
    "--allow-read",
    "--proposal-out-dir", proposalDir,
  ], tmpDir);
  await mcp.initialize();

  const listRes = await mcp.rpc("resources/list", {});
  const overviewUri = `kdna://asset/${assetId}/overview`;
  const catalogUri = `kdna://asset/${assetId}/catalog`;
  assert.deepEqual(
    listRes.result.resources.map(r => r.uri),
    [overviewUri, catalogUri],
  );

  assert.deepEqual((await mcp.rpc("resources/subscribe", { uri: overviewUri })).result, {});
  assert.deepEqual((await mcp.rpc("resources/subscribe", { uri: catalogUri })).result, {});

  const ovRes1 = await mcp.rpc("resources/read", { uri: overviewUri });
  const ov1 = JSON.parse(ovRes1.result.contents[0].text);
  assert.equal(ov1.overview, "kdna.read.overview/1.0.0");
  assert.equal(ov1.status, "ready");
  assert.equal(ov1.asset.asset_id, assetId);
  assert.equal(ov1.asset.asset_version, "1.0.0");
  assert.equal(ov1.attested.A, digestA1);

  const catRes1 = await mcp.rpc("resources/read", { uri: catalogUri });
  const cat1 = JSON.parse(catRes1.result.contents[0].text);
  assert.equal(cat1.compact, "kdna.read.compact/1.2.0");
  assert.equal(cat1.view_contract, "kdna.read.model-view/0.2.0");
  assert.equal(cat1.asset.asset_version, "1.0.0");
  assert.equal(cat1.catalog.length, 6);
  assert.equal(cat1.catalog_routing_summary?.counts?.judgments, 6);

  // Select j:sanitize-public-surface-exports which has a mandatory conflict brake to j:preserve-verbatim-audit-evidence
  const selection = {
    asset_id: assetId,
    asset_version: "1.0.0",
    judgment_id: "j:sanitize-public-surface-exports",
  };
  const readBodyResp = await mcp.call("kdna.read", { ...BUDGET, selection });
  assert.notEqual(readBodyResp.result.isError, true, JSON.stringify(readBodyResp));
  const readBody = decoded(readBodyResp);
  assert.equal(readBody.compact, "kdna.read.compact/1.2.0");
  assert.equal(readBody.view, "body");
  assert.deepEqual(readBody.judgments.map(j => j.id), ["j:sanitize-public-surface-exports"]);

  const reducedBrake = readBody.related_judgments.find(
    entry => entry.id === "j:preserve-verbatim-audit-evidence",
  );
  assert.ok(reducedBrake, "conflict brake target must appear in mandatory closure");
  assert.equal(reducedBrake.state, "reduced");
  assert.ok(typeof reducedBrake.handle_id === "string" && reducedBrake.handle_id.startsWith("retained-handle:"));

  // Verify the generation-1 handle_id expands cleanly before activation
  const expandedGen1 = decoded(await mcp.call("kdna.expand", {
    handle_id: reducedBrake.handle_id,
    budget_bytes: 100000,
  }));
  assert.equal(expandedGen1.status, "ready");
  assert.equal(expandedGen1.expanded_target?.id, "j:preserve-verbatim-audit-evidence");

  // Capture generation-1 full/task closure & handles to verify mandatory edges and later invalidation
  const readFullResp = await mcp.call("kdna.read", { ...BUDGET, selection, presentation: "full" });
  const readFull = decoded(readFullResp).envelope;
  assert.equal(readFull.status, "ready");
  assert.equal(readFull.states.action_authorization, "not_evaluated");
  const closureIds = new Set(readFull.content.closure.map(node => node.id));
  for (const ref of readFull.content.references.filter(r => r.mandatory)) {
    assert.ok(closureIds.has(ref.target_node), `mandatory closure node missing: ${ref.target_node}`);
  }
  assert.ok(
    readFull.content.relationships.some(
      rel =>
        rel.id === "rel:public-sanitation-vs-forensic-verbatim" &&
        rel.kind?.term === "conflict" &&
        rel.participants?.some(p => p.judgment_ref === "j:sanitize-public-surface-exports") &&
        rel.participants?.some(p => p.judgment_ref === "j:preserve-verbatim-audit-evidence"),
    ),
    "conflict relationship edge must be retained",
  );
  const gen1FullHandle = readFull.content.expansion_handles?.[0] ?? null;

  const readTask = decoded(await mcp.call("kdna.read", {
    ...BUDGET,
    selection,
    presentation: "task",
    view_budget_bytes: 1000000,
  }));
  assert.equal(readTask.status, "ready");
  assert.equal(readTask.authorization.action_authorized, false);
  const gen1AuditRef = readTask.audit.audit_ref;

  // ── Step 4: kdna-agent-hook.mjs pre-tool-use catches high-risk actions & cites locked asset ──
  for (const riskyCommand of ["git push origin main", "rm -rf ./dist"]) {
    const preToolRes = runHookCli(["pre-tool-use", "--cwd", workspace], {
      stdinText: JSON.stringify({
        tool_name: "Bash",
        tool_input: { command: riskyCommand },
      }),
    });
    assert.equal(preToolRes.status, "high_risk_reminder");
    assert.equal(preToolRes.high_risk, true);
    assert.equal(preToolRes.action_authorized, false);
    assert.equal(preToolRes.hookSpecificOutput?.hookEventName, "PreToolUse");
    assert.match(preToolRes.additionalContext, /mandatory conflict-brake check/i);
    assert.match(preToolRes.additionalContext, /asset:synthetic-release-governance@1\.0\.0/);
  }

  // ── Step 5: kdna.propose writes non-destructive proposal & stop hook reminds human ratification ──
  const appendedBoundary = "Run automated public-hygiene gate before staging any public commit.";
  const proposeResp = await mcp.call("kdna.propose", {
    asset_id: assetId,
    target_version: "1.0.1",
    summary: "Tighten public export sanitization gate",
    proposals: [
      {
        target_judgment_id: "j:sanitize-public-surface-exports",
        proposed_action: "update",
        rationale: "Require automated public-hygiene check before committing.",
        evidence: "Staging check flagged unverified path string.",
        append_boundaries: [appendedBoundary],
      },
    ],
  });
  assert.notEqual(proposeResp.result.isError, true, JSON.stringify(proposeResp));
  const proposed = decoded(proposeResp);
  assert.equal(proposed.status, "proposed");
  assert.equal(proposed.schema, "kdna.proposal/1.0.0");
  assert.equal(proposed.auto_apply_allowed, false);
  assert.equal(proposed.action_authorized, false);
  assert.ok(typeof proposed.written_path === "string" && proposed.written_path.endsWith(".proposal.json"));
  assert.equal(path.dirname(proposed.written_path), proposalDir);

  const proposalOnDisk = JSON.parse(fs.readFileSync(proposed.written_path, "utf8"));
  assert.equal(proposalOnDisk.schema, "kdna.proposal/1.0.0");
  assert.equal(proposalOnDisk.auto_apply_allowed, false);
  assert.equal(Object.hasOwn(proposalOnDisk, "confirmation_record"), false);
  assert.equal(sha256Prefixed(liveAssetPath), digestA1, "kdna.propose must never modify live .kdna bytes");

  const proposalCheck = runCli(["proposal-check", proposed.written_path]);
  assert.equal(proposalCheck.status, "valid");

  const stopRes = runHookCli(["stop", "--cwd", workspace]);
  assert.equal(stopRes.status, "pending_proposals");
  assert.equal(stopRes.pending_count, 1);
  assert.equal(stopRes.auto_apply_allowed, false);
  assert.equal(stopRes.action_authorized, false);
  assert.match(stopRes.summary, /kdna diff/);
  assert.match(stopRes.summary, /kdna activate/);
  assert.match(stopRes.summary, /auto_apply_allowed: false/);

  // ── Step 6: CLI draft-patch -> create -> activate atomic replacement & MCP hot-refresh ──
  const nextDraftPath = path.join(workspace, "governance-1.0.1.draft.json");
  const candidatePath = path.join(workspace, "governance-1.0.1.candidate.kdna");

  const patchRes = runCli([
    "draft-patch",
    baseDraftPath,
    "--patch", proposed.written_path,
    "--output", nextDraftPath,
  ]);
  assert.equal(patchRes.status, "saved");
  assert.deepEqual(patchRes.changed_judgment_ids, ["j:sanitize-public-surface-exports"]);

  const candCreateRes = runCli(["create", "--draft", nextDraftPath, "--output", candidatePath, "--allow-create", "--format", "json"]);
  assert.equal(candCreateRes.status, "saved");

  const diffRes = runCli(["diff", liveAssetPath, candidatePath, "--format", "json"]);
  assert.equal(diffRes.identical, false);
  assert.ok(diffRes.judgments.changed.some(j => j.id === "j:sanitize-public-surface-exports"));

  const notifBaseline = mcp.received.filter(m => m.method === "notifications/resources/updated").length;
  const listChangedBaseline = mcp.received.filter(m => m.method === "notifications/resources/list_changed").length;

  const activateRes = runCli([
    "activate",
    candidatePath,
    "--target", liveAssetPath,
    "--archive-dir", archiveDir,
  ]);
  assert.equal(activateRes.status, "activated");

  const inspectActivated = runCli(["inspect", liveAssetPath]);
  assert.equal(inspectActivated.status, "accepted");
  assert.equal(inspectActivated.asset.asset_version, "1.0.1");
  const digestA2 = inspectActivated.digests.A.observed;
  const irDigest2 = inspectActivated.ir_digest;
  assert.notEqual(digestA2, digestA1);

  // Wait for MCP server background watcher to detect atomic replacement and emit notifications
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const updatedNotifs = mcp.received.slice(notifBaseline).filter(m => m.method === "notifications/resources/updated");
    const listChangedNotifs = mcp.received.slice(listChangedBaseline).filter(m => m.method === "notifications/resources/list_changed");
    if (updatedNotifs.length >= 2 && listChangedNotifs.length >= 1) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  const emittedUpdatedUris = new Set(
    mcp.received
      .filter(m => m.method === "notifications/resources/updated")
      .map(m => m.params?.uri),
  );
  assert.ok(emittedUpdatedUris.has(overviewUri), "subscribed overview URI must receive notifications/resources/updated");
  assert.ok(emittedUpdatedUris.has(catalogUri), "subscribed catalog URI must receive notifications/resources/updated");
  assert.ok(
    mcp.received.some(m => m.method === "notifications/resources/list_changed"),
    "server must emit notifications/resources/list_changed on atomic replacement",
  );

  // Confirm generation bumped 1 -> 2 and resources/read serves updated 1.0.1 content
  const statusAfter = decoded(await mcp.call("kdna.binding-status"));
  assert.equal(statusAfter.bound_assets[0].generation, 2);
  assert.equal(statusAfter.bound_assets[0].local_binding_digest, digestA2);

  const ovRes2 = await mcp.rpc("resources/read", { uri: overviewUri });
  const ov2 = JSON.parse(ovRes2.result.contents[0].text);
  assert.equal(ov2.asset.asset_version, "1.0.1");
  assert.equal(ov2.attested.A, digestA2);

  const catRes2 = await mcp.rpc("resources/read", { uri: catalogUri });
  const cat2 = JSON.parse(catRes2.result.contents[0].text);
  assert.equal(cat2.compact, "kdna.read.compact/1.2.0");
  assert.equal(cat2.asset.asset_version, "1.0.1");

  const readAfter = decoded(await mcp.call("kdna.read", {
    ...BUDGET,
    selection: {
      asset_id: assetId,
      asset_version: "1.0.1",
      judgment_id: "j:sanitize-public-surface-exports",
    },
  }));
  assert.equal(readAfter.compact, "kdna.read.compact/1.2.0");
  assert.equal(readAfter.asset.asset_version, "1.0.1");
  assert.match(JSON.stringify(readAfter.judgments), /Run automated public-hygiene gate before staging any public commit/);

  // Prior-generation handle_id, audit_ref, and full expansion handle MUST be invalidated
  const staleHandleIdResp = await mcp.call("kdna.expand", {
    handle_id: reducedBrake.handle_id,
    budget_bytes: 100000,
  });
  assert.equal(staleHandleIdResp.result.isError, true, "generation-1 handle_id must fail after hot-refresh");
  const staleHandleIdBody = decoded(staleHandleIdResp);
  assert.ok(
    ["READ_HANDLE_UNKNOWN", "READ_HANDLE_STALE", "READ_HANDLE_NOT_FOUND", "READ_TARGET_NOT_FOUND", "MCP_REFERENCE_UNAVAILABLE"].includes(
      staleHandleIdBody.code ?? staleHandleIdBody.diagnostic?.code,
    ),
    JSON.stringify(staleHandleIdBody),
  );
  assert.equal(
    decoded(await mcp.call("kdna.audit", { ...BUDGET, audit_ref: gen1AuditRef })).code,
    "MCP_REFERENCE_UNAVAILABLE",
  );
  if (gen1FullHandle) {
    const staleFullResp = await mcp.call("kdna.expand", { ...BUDGET, handle: gen1FullHandle });
    assert.equal(staleFullResp.result.isError, true);
    assert.ok(["READ_HANDLE_STALE", "READ_ASSET_VERSION_MISMATCH"].includes(decoded(staleFullResp).diagnostic?.code));
  }

  await mcp.close(0);

  // While kdna.lock still holds old 1.0.0 digest, session-start detects digest_mismatch & --strict exits 2
  const staleLockRun = runHookCli(["session-start", "--cwd", workspace, "--strict"], { expectedStatus: 2 });
  assert.equal(staleLockRun.status, "digest_mismatch");
  assert.equal(staleLockRun.action_authorized, false);
  assert.equal(staleLockRun.locked_assets[0].declared_digest, digestA1);
  assert.equal(staleLockRun.locked_assets[0].observed_digest, digestA2);
  assert.match(staleLockRun.additionalContext, /digest mismatch/i);

  // Updating kdna.lock to the activated 1.0.1 digest restores green baseline
  writeLock({
    file: "./assets/governance.kdna",
    version: "1.0.1",
    digestA: digestA2,
    irDigest: irDigest2,
  });
  const updatedLockRun = runHookCli(["session-start", "--cwd", workspace, "--strict"], { expectedStatus: 0 });
  assert.equal(updatedLockRun.status, "ok");
  assert.equal(updatedLockRun.locked_assets[0].asset_version, "1.0.1");
  assert.equal(updatedLockRun.locked_assets[0].ir_digest, irDigest2);
});
