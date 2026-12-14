#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadKdnaLock, runPreToolUse, runVerifyEvidence } from "./kdna-agent-hook.mjs";

const SELF_PATH = fileURLToPath(import.meta.url);

/**
 * Class 1 deterministic git pre-push gate (zero LLM, zero MCP proxy, action_authorized: false).
 * Executes serially:
 *   1. kdna-agent-hook pre-tool-use --strict --tool Bash --command "git push"
 *   2. kdna resolve --lock <kdna.lock> --allow-read (when layered kdna.lock/1.1.0 is active)
 *   3. kdna-agent-hook verify-evidence --strict (verifies git_head_sha receipt when required)
 */
export function runPrePushGate({
  cwd = process.cwd(),
  lockPath = null,
  kdnaBin = null,
  kdnaArgsPrefix = [],
  nowMs = Date.now(),
  gitState = null,
} = {}) {
  const steps = [];

  // Step 1: pre-tool-use --strict on "git push"
  const preTool = runPreToolUse({
    cwd,
    lockPath,
    tool: "Bash",
    command: "git push",
    strict: true,
    nowMs,
    gitState,
  });
  const preToolBlocked = ["lock_invalid", "digest_mismatch", "missing_asset", "evidence_stale_head"].includes(preTool.status);
  steps.push({
    step: "pre_tool_use_strict",
    status: preTool.status,
    blocked: preToolBlocked,
    error: preTool.lock_error ?? null,
  });
  if (preToolBlocked) {
    return {
      status: "blocked",
      exit_code: 2,
      code: preTool.lock_error ?? preTool.status.toUpperCase(),
      action_authorized: false,
      steps,
    };
  }

  // Step 2: kdna resolve --lock <path> --allow-read for layered kdna.lock/1.1.0
  const lock = loadKdnaLock(cwd, lockPath);
  if (lock.found && lock.valid && lock.layered) {
    const resolvedBin = kdnaBin ?? "kdna";
    const resolveCmdArgs = [
      ...kdnaArgsPrefix,
      "resolve",
      "--lock",
      lock.lockPath,
      "--allow-read",
      "--format",
      "json",
    ];
    const res = spawnSync(resolvedBin, resolveCmdArgs, {
      cwd,
      encoding: "utf8",
      shell: false,
    });
    if (res.error) {
      const missingBin = res.error.code === "ENOENT";
      steps.push({
        step: "kdna_resolve_lock",
        status: missingBin ? "cli_unavailable" : "error",
        blocked: true,
        error: missingBin ? "KDNA_CLI_UNAVAILABLE" : "KDNA_RESOLVE_FAILED",
        detail: res.error.message,
      });
      return {
        status: "blocked",
        exit_code: 2,
        code: missingBin ? "KDNA_CLI_UNAVAILABLE" : "KDNA_RESOLVE_FAILED",
        action_authorized: false,
        steps,
      };
    }
    let parsed = null;
    try { parsed = JSON.parse(res.stdout || "{}"); } catch { parsed = null; }
    const resolveCode = parsed?.code ?? parsed?.error ?? (res.status === 2 ? "KDNA_HARD_FLOOR_CONFLICT" : null);
    const blocked = res.status !== 0;
    steps.push({
      step: "kdna_resolve_lock",
      status: blocked ? "blocked" : "ok",
      exit_status: res.status,
      blocked,
      error: blocked ? (resolveCode || "KDNA_RESOLVE_FAILED") : null,
      hard_floor_roles: lock.hard_floor_roles,
    });
    if (blocked) {
      return {
        status: "blocked",
        exit_code: 2,
        code: resolveCode || "KDNA_RESOLVE_FAILED",
        action_authorized: false,
        steps,
      };
    }
  } else {
    steps.push({
      step: "kdna_resolve_lock",
      status: "skipped_non_layered",
      blocked: false,
      error: null,
    });
  }

  // Step 3: explicit git_head_sha evidence receipt verification
  const ev = runVerifyEvidence({ cwd, lockPath, strict: true, nowMs, gitState });
  const evBlocked = ev.status !== "ok";
  steps.push({
    step: "verify_evidence_strict",
    status: ev.status,
    blocked: evBlocked,
    error: ev.error ?? null,
    matched_receipt: ev.matched_receipt ?? null,
  });
  if (evBlocked) {
    return {
      status: "blocked",
      exit_code: 2,
      code: ev.error ?? "KDNA_EVIDENCE_STALE_HEAD",
      action_authorized: false,
      steps,
    };
  }

  return {
    status: "ok",
    exit_code: 0,
    code: null,
    action_authorized: false,
    steps,
  };
}

function parseArgs(argv) {
  const opts = { cwd: process.cwd(), lockPath: null, kdnaBin: null };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--cwd" && argv[i + 1]) { opts.cwd = argv[++i]; continue; }
    if (flag === "--lock" && argv[i + 1]) { opts.lockPath = argv[++i]; continue; }
    if (flag === "--kdna-bin" && argv[i + 1]) { opts.kdnaBin = argv[++i]; continue; }
    if (flag === "--help" || flag === "-h") { return { help: true }; }
    throw new Error(`KDNA_PRE_PUSH_UNKNOWN_FLAG:${flag}`);
  }
  return opts;
}

function isDirectEntry() {
  if (!process.argv[1]) return false;
  try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(SELF_PATH); }
  catch { return false; }
}

if (isDirectEntry()) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      process.stdout.write(
        "Usage: node scripts/kdna-pre-push-hook.mjs [--cwd <dir>] [--lock <path>] [--kdna-bin <bin>]\n" +
        "Class 1 deterministic git pre-push gate (zero LLM, action_authorized: false).\n",
      );
      process.exitCode = 0;
    } else {
      const outcome = runPrePushGate(opts);
      process.stdout.write(JSON.stringify(outcome, null, 2) + "\n");
      process.exitCode = outcome.exit_code;
    }
  } catch (err) {
    process.stderr.write(JSON.stringify({ status: "error", code: err?.message ?? "KDNA_PRE_PUSH_FAILED", action_authorized: false }) + "\n");
    process.exitCode = 2;
  }
}
