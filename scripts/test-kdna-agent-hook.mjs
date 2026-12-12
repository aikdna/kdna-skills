import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  detectHighRiskAction,
  loadKdnaLock,
  normalizeHookPath,
  resolveLockTargetPath,
  runHook,
  runPreToolUse,
  runSessionStart,
  runStop,
} from "./kdna-agent-hook.mjs";

const HOOK_SCRIPT = fileURLToPath(new URL("./kdna-agent-hook.mjs", import.meta.url));
const FIXTURE_KDNA = path.resolve(
  path.dirname(HOOK_SCRIPT),
  "../mcp-server/test/fixtures/public-read-native/graph-cross.kdna",
);

function makeTempWorkspace(prefix = "kdna-hook-test-") {
  return fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix));
}

function sha256Prefixed(filePath) {
  const bytes = fs.readFileSync(filePath);
  return "sha256:" + createHash("sha256").update(bytes).digest("hex");
}

test("session-start handles absent lock, valid kdna.lock, digest mismatch, missing file, and traversal/symlink refusal", t => {
  const dir = makeTempWorkspace();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // 1. No kdna.lock -> no_lock
  const noLock = runSessionStart({ cwd: dir });
  assert.equal(noLock.status, "no_lock");
  assert.equal(noLock.action_authorized, false);
  assert.equal(noLock.additionalContext, "");

  // 2. Valid kdna.lock with matching SHA-256
  const assetPath = path.join(dir, "team.kdna");
  fs.copyFileSync(FIXTURE_KDNA, assetPath);
  const digest = sha256Prefixed(assetPath);
  fs.writeFileSync(
    path.join(dir, "kdna.lock"),
    JSON.stringify({
      schema: "kdna.lock/1.0.0",
      asset_id: "asset:bytes",
      asset_version: "1.0.0",
      file: "./team.kdna",
      artifact_digest: digest,
    }),
  );

  const ok = runSessionStart({ cwd: dir });
  assert.equal(ok.status, "ok");
  assert.equal(ok.action_authorized, false);
  assert.equal(ok.hookSpecificOutput?.hookEventName, "SessionStart");
  assert.match(ok.additionalContext, /asset:bytes@1\.0\.0/);
  assert.match(ok.additionalContext, /team\.kdna/);
  assert.ok(ok.additionalContext.split("\n").length <= 3);

  // 3. Digest mismatch
  fs.writeFileSync(
    path.join(dir, "kdna.lock"),
    JSON.stringify({
      schema: "kdna.lock/1.0.0",
      asset_id: "asset:bytes",
      asset_version: "1.0.0",
      file: "./team.kdna",
      artifact_digest: "sha256:" + "0".repeat(64),
    }),
  );
  const mismatch = runSessionStart({ cwd: dir });
  assert.equal(mismatch.status, "digest_mismatch");
  assert.match(mismatch.additionalContext, /digest mismatch/i);
  assert.equal(mismatch.action_authorized, false);

  // Strict CLI returns exit 2 on mismatch
  const strictRes = spawnSync(
    process.execPath,
    [HOOK_SCRIPT, "session-start", "--cwd", dir, "--strict"],
    { encoding: "utf8" },
  );
  assert.equal(strictRes.status, 2);
  assert.equal(JSON.parse(strictRes.stdout).status, "digest_mismatch");

  // 4. Missing locked .kdna file
  fs.rmSync(assetPath);
  fs.writeFileSync(
    path.join(dir, "kdna.lock"),
    JSON.stringify({
      schema: "kdna.lock/1.0.0",
      asset_id: "asset:bytes",
      file: "./team.kdna",
      artifact_digest: digest,
    }),
  );
  const missing = runSessionStart({ cwd: dir });
  assert.equal(missing.status, "missing_asset");
  assert.match(missing.additionalContext, /missing/);

  // 5. Traversal in kdna.lock is refused
  fs.writeFileSync(
    path.join(dir, "kdna.lock"),
    JSON.stringify({
      schema: "kdna.lock/1.0.0",
      file: "../outside.kdna",
    }),
  );
  const traversal = runSessionStart({ cwd: dir });
  assert.equal(traversal.status, "lock_invalid");
  assert.equal(traversal.error, "KDNA_LOCK_PATH_TRAVERSAL");

  // 6. Symlink kdna.lock is refused
  fs.rmSync(path.join(dir, "kdna.lock"));
  const targetLock = path.join(dir, "real-lock.json");
  fs.writeFileSync(targetLock, JSON.stringify({ file: "./team.kdna" }));
  fs.symlinkSync(targetLock, path.join(dir, "kdna.lock"));
  const symLock = loadKdnaLock(dir);
  assert.equal(symLock.valid, false);
  assert.equal(symLock.error, "KDNA_LOCK_SYMLINK_REFUSED");
});

test("pre-tool-use distinguishes safe commands from high-risk actions and cites locked asset conflict-brake check", async t => {
  const dir = makeTempWorkspace();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const assetPath = path.join(dir, "review.kdna");
  fs.copyFileSync(FIXTURE_KDNA, assetPath);
  const digest = sha256Prefixed(assetPath);
  fs.writeFileSync(
    path.join(dir, "kdna.lock"),
    JSON.stringify({
      schema: "kdna.lock/1.0.0",
      asset_id: "asset:bytes",
      asset_version: "1.0.0",
      file: "review.kdna",
      artifact_digest: digest,
    }),
  );

  // Safe commands pass quietly
  for (const safeCmd of [
    "git status",
    "npm test",
    "node --test scripts/test-kdna-agent-hook.mjs",
    "kdna read review.kdna --mode catalog --allow-read",
    "DELETE FROM logs WHERE created_at < '2025-01-01'",
  ]) {
    const res = runPreToolUse({ cwd: dir, tool: "Bash", command: safeCmd });
    assert.equal(res.status, "ok", safeCmd);
    assert.equal(res.high_risk, false, safeCmd);
    assert.equal(res.action_authorized, false);
  }

  // High-risk commands trigger structured reminder citing locked asset
  const riskyCases = [
    ["git push origin main --force", "git_push"],
    ["rm -rf ./dist", "recursive_force_delete"],
    ["Remove-Item C:\\Projects\\app -Recurse -Force", "recursive_force_delete"],
    ["psql -c 'DROP TABLE sessions;'", "destructive_sql"],
    ["npm publish --access public", "package_publish"],
    ["wrangler deploy --env production", "cloud_deploy"],
    ["npx prisma migrate deploy", "production_migration_or_delete"],
  ];

  for (const [cmd, expectedCategory] of riskyCases) {
    const res = await runHook(["pre-tool-use", "--cwd", dir], {
      stdinText: JSON.stringify({
        tool_name: "Bash",
        tool_input: { command: cmd },
      }),
    });
    assert.equal(res.exitCode, 0, cmd);
    assert.equal(res.out.status, "high_risk_reminder", cmd);
    assert.equal(res.out.high_risk, true, cmd);
    assert.ok(res.out.matched_categories.includes(expectedCategory), cmd);
    assert.equal(res.out.action_authorized, false);
    assert.equal(res.out.hookSpecificOutput?.hookEventName, "PreToolUse");
    assert.match(res.out.additionalContext, /mandatory conflict-brake check/i);
    assert.match(res.out.additionalContext, /asset:bytes@1\.0\.0/);
    assert.match(res.out.additionalContext, /review\.kdna/);
  }

  // Subprocess CLI invocation via --command flag & --format text
  const cliRun = spawnSync(
    process.execPath,
    [HOOK_SCRIPT, "pre-tool-use", "--cwd", dir, "--tool", "Bash", "--command", "git push", "--format", "text"],
    { encoding: "utf8" },
  );
  assert.equal(cliRun.status, 0, cliRun.stderr);
  assert.match(cliRun.stdout, /mandatory conflict-brake check/i);
  assert.match(cliRun.stdout, /asset:bytes@1\.0\.0/);

  // Unit check for detectHighRiskAction
  assert.equal(detectHighRiskAction({ commandText: "git log -n 5" }).high_risk, false);
});

test("stop inspects pending proposals and actionable attribution sidecars and reminds human operator to diff + activate", t => {
  const dir = makeTempWorkspace();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // Clean workspace with no .kdna-proposals
  const clean = runStop({ cwd: dir });
  assert.equal(clean.status, "clean");
  assert.equal(clean.pending_count, 0);
  assert.equal(clean.auto_apply_allowed, false);
  assert.equal(clean.action_authorized, false);

  // Add proposal + actionable attribution sidecar in .kdna-proposals/
  const propDir = path.join(dir, ".kdna-proposals");
  fs.mkdirSync(propDir, { mode: 0o700 });
  fs.writeFileSync(
    path.join(propDir, "2026-12-12.proposal.json"),
    JSON.stringify({
      schema: "kdna.proposal/1.0.0",
      proposal_id: "proposal:test-1",
      base_asset: { asset_id: "asset:bytes", asset_version: "1.0.0", artifact_digest: "sha256:" + "a".repeat(64) },
      provenance: { source_label: "agent_suggested" },
      auto_apply_allowed: false,
      target_version: "1.0.1",
      summary: "Add boundary note",
      operations: [{ op: "update", id: "j:0", append_boundaries: ["New boundary"] }],
    }),
  );
  fs.writeFileSync(
    path.join(propDir, "trace-1.attribution.json"),
    JSON.stringify({
      schema: "kdna.attribution/1.0.0",
      trace_id: "trace:1",
      claim_basis: "model_self_reported",
      bindings: [],
      events: [
        { event_id: "ev1", disposition: "gap", judgment_ids: [], delta_summary: "Gap found", counterexample: "Missing case" },
        { event_id: "ev2", disposition: "no_op", judgment_ids: ["j:0"] },
      ],
    }),
  );

  const pending = runStop({ cwd: dir });
  assert.equal(pending.status, "pending_proposals");
  assert.equal(pending.pending_count, 1);
  assert.equal(pending.actionable_attribution_count, 1);
  assert.equal(pending.auto_apply_allowed, false);
  assert.equal(pending.action_authorized, false);
  assert.match(pending.summary, /kdna diff/);
  assert.match(pending.summary, /kdna activate/);
  assert.match(pending.summary, /auto_apply_allowed: false/);
  assert.equal(pending.systemMessage, pending.summary);

  // Subprocess CLI stop test
  const cliStop = spawnSync(
    process.execPath,
    [HOOK_SCRIPT, "stop", "--cwd", dir],
    { encoding: "utf8" },
  );
  assert.equal(cliStop.status, 0, cliStop.stderr);
  assert.equal(JSON.parse(cliStop.stdout).pending_count, 1);
});

test("cross-platform Windows path shapes normalize safely and reject traversal", () => {
  assert.equal(
    normalizeHookPath("C:/Projects/TeamA/kdna.lock", "win32"),
    "c:\\Projects\\TeamA\\kdna.lock",
  );
  assert.equal(
    normalizeHookPath("\\\\fileserver\\kdna\\assets\\policy.kdna", "win32"),
    "\\\\fileserver\\kdna\\assets\\policy.kdna",
  );
  assert.equal(
    resolveLockTargetPath("C:\\Projects\\TeamA", ".\\assets\\policy.kdna", "win32"),
    "c:\\Projects\\TeamA\\assets\\policy.kdna",
  );
  assert.equal(
    resolveLockTargetPath("C:\\Projects\\TeamA", "./assets/policy.kdna", "win32"),
    "c:\\Projects\\TeamA\\assets\\policy.kdna",
  );
  assert.equal(
    resolveLockTargetPath("D:/Work/Repo", "D:/Shared/policy.kdna", "win32"),
    "d:\\Shared\\policy.kdna",
  );
  assert.equal(
    resolveLockTargetPath("/srv/work/repo", ".\\assets\\policy.kdna", "linux"),
    "/srv/work/repo/assets/policy.kdna",
  );
  assert.equal(
    resolveLockTargetPath("/srv/work/repo", "./assets/policy.kdna", "darwin"),
    "/srv/work/repo/assets/policy.kdna",
  );
  assert.throws(
    () => resolveLockTargetPath("C:\\Projects\\TeamA", "..\\secret.kdna", "win32"),
    /KDNA_HOOK_PATH_TRAVERSAL/,
  );
  assert.throws(
    () => resolveLockTargetPath("C:\\Projects\\TeamA", "../secret.kdna", "win32"),
    /KDNA_HOOK_PATH_TRAVERSAL/,
  );
  assert.throws(
    () => resolveLockTargetPath("/srv/work/repo", "../secret.kdna", "linux"),
    /KDNA_HOOK_PATH_TRAVERSAL/,
  );
  assert.throws(
    () => resolveLockTargetPath("/srv/work/repo", "..\\secret.kdna", "linux"),
    /KDNA_HOOK_PATH_TRAVERSAL/,
  );
});

test("kdna.lock/1.0.0 assets array preserves ir_digest and validates across POSIX and Windows path shapes", t => {
  const dir = makeTempWorkspace();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const subDir = path.join(dir, "assets");
  fs.mkdirSync(subDir, { mode: 0o700 });
  const assetPath = path.join(subDir, "team.kdna");
  fs.copyFileSync(FIXTURE_KDNA, assetPath);
  const artifactDigest = sha256Prefixed(assetPath);
  const irDigest = "sha256:" + "B".repeat(64);

  // Desktop-reader export schema: { schema: "kdna.lock/1.0.0", assets: [{ asset_id, asset_version, file, artifact_digest, ir_digest }] }
  fs.writeFileSync(
    path.join(dir, "kdna.lock"),
    JSON.stringify({
      schema: "kdna.lock/1.0.0",
      assets: [
        {
          asset_id: "asset:bytes",
          asset_version: "1.0.0",
          file: ".\\assets\\team.kdna",
          artifact_digest: artifactDigest.toUpperCase(),
          ir_digest: irDigest,
        },
      ],
    }),
  );

  const loaded = loadKdnaLock(dir);
  assert.equal(loaded.found, true);
  assert.equal(loaded.valid, true);
  assert.equal(loaded.schema, "kdna.lock/1.0.0");
  assert.equal(loaded.entries.length, 1);
  assert.equal(loaded.entries[0].asset_id, "asset:bytes");
  assert.equal(loaded.entries[0].asset_version, "1.0.0");
  assert.equal(loaded.entries[0].declared_digest, artifactDigest);
  assert.equal(loaded.entries[0].observed_digest, artifactDigest);
  assert.equal(loaded.entries[0].ir_digest, irDigest.toLowerCase());
  assert.equal(loaded.entries[0].status, "ok");

  const startRes = runSessionStart({ cwd: dir });
  assert.equal(startRes.status, "ok");
  assert.equal(startRes.action_authorized, false);
  assert.equal(startRes.locked_assets[0].ir_digest, irDigest.toLowerCase());

  // Invalid ir_digest fails closed with KDNA_LOCK_INVALID_DIGEST
  fs.writeFileSync(
    path.join(dir, "kdna.lock"),
    JSON.stringify({
      schema: "kdna.lock/1.0.0",
      assets: [
        {
          asset_id: "asset:bytes",
          asset_version: "1.0.0",
          file: "./assets/team.kdna",
          artifact_digest: artifactDigest,
          ir_digest: "sha256:not-hex",
        },
      ],
    }),
  );
  const badIr = runSessionStart({ cwd: dir });
  assert.equal(badIr.status, "lock_invalid");
  assert.equal(badIr.error, "KDNA_LOCK_INVALID_DIGEST");
  assert.equal(badIr.action_authorized, false);
});
