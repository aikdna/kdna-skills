#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MAX_STDIN_BYTES = 1024 * 1024;
const MAX_LOCK_BYTES = 1024 * 1024;
const MAX_LOCK_ASSETS = 16;
const MAX_ASSET_BYTES = 64 * 1024 * 1024;
const MAX_SIDECAR_BYTES = 2 * 1024 * 1024;
const MAX_RECEIPT_AGE_LIMIT_SEC = 86400 * 30;
const DIGEST_RE = /^sha256:[0-9a-f]{64}$/i;
const RAW_HEX_RE = /^[0-9a-f]{64}$/i;
const GIT_SHA_RE = /^[0-9a-f]{40}$/;
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const ROLE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/u;

const SUPPORTED_LOCK_SCHEMAS = new Set(["kdna.lock/1.0.0", "kdna.lock/1.1.0"]);
const EVIDENCE_BINDING_KEYS = new Set(["require_git_head_sha", "receipt_dir", "max_receipt_age_sec"]);
const EVIDENCE_RECEIPT_KEYS = new Set([
  "schema",
  "check_id",
  "git_head_sha",
  "worktree_clean",
  "command_digest",
  "exit_code",
  "created_at",
  "lock_digest",
  "action_authorized",
]);

const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);

export function hasTraversalSegment(rawPath) {
  if (typeof rawPath !== "string" || rawPath.length === 0 || rawPath.length > 4096 || CONTROL_CHAR_RE.test(rawPath)) {
    return true;
  }
  return rawPath.split(/[\\/]/u).includes("..");
}

export function isWindowsPathShape(rawPath) {
  return typeof rawPath === "string" && (/^[a-zA-Z]:[\\/]/u.test(rawPath) || rawPath.startsWith("\\\\"));
}

export function normalizeHookPath(rawPath, platform = process.platform) {
  if (typeof rawPath !== "string" || rawPath.length === 0 || rawPath.length > 4096 || CONTROL_CHAR_RE.test(rawPath)) {
    return "";
  }
  const winMode = platform === "win32" || isWindowsPathShape(rawPath);
  if (winMode) {
    const slashNormalized = rawPath.replace(/\//gu, "\\");
    const normalized = path.win32.normalize(slashNormalized);
    return /^[a-zA-Z]:/u.test(normalized) ? normalized[0].toLowerCase() + normalized.slice(1) : normalized;
  }
  return path.posix.normalize(rawPath);
}

export function resolveLockTargetPath(cwd, targetFile, platform = process.platform) {
  if (hasTraversalSegment(targetFile)) {
    throw new Error("KDNA_HOOK_PATH_TRAVERSAL");
  }
  const winMode = platform === "win32" || isWindowsPathShape(cwd) || isWindowsPathShape(targetFile);
  const pathImpl = winMode ? path.win32 : path.posix;
  const cleanedTarget = winMode ? targetFile.replace(/\//gu, "\\") : targetFile.replace(/\\/gu, "/");
  const cleanedCwd = winMode ? cwd.replace(/\//gu, "\\") : cwd;
  if (pathImpl.isAbsolute(cleanedTarget)) {
    return normalizeHookPath(cleanedTarget, winMode ? "win32" : "posix");
  }
  return normalizeHookPath(pathImpl.resolve(cleanedCwd, cleanedTarget), winMode ? "win32" : "posix");
}

function normalizeDigest(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (DIGEST_RE.test(trimmed)) return trimmed.toLowerCase();
  if (RAW_HEX_RE.test(trimmed)) return "sha256:" + trimmed.toLowerCase();
  return null;
}

function sha256File(filePath) {
  const stat = fs.lstatSync(filePath);
  if (stat.isSymbolicLink()) return { error: "symlink_refused" };
  if (!stat.isFile()) return { error: "not_regular_file" };
  if (stat.size > MAX_ASSET_BYTES) return { error: "file_too_large" };
  const fd = fs.openSync(filePath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino || opened.size !== stat.size) {
      return { error: "file_changed_during_read" };
    }
    const bytes = fs.readFileSync(fd);
    return {
      digest: "sha256:" + createHash("sha256").update(bytes).digest("hex"),
      bytes: bytes.length,
    };
  } finally {
    fs.closeSync(fd);
  }
}

export function loadKdnaLock(cwd, explicitLockPath = null) {
  const lockPath = explicitLockPath
    ? path.resolve(cwd, explicitLockPath)
    : path.join(cwd, "kdna.lock");
  let stat;
  try {
    stat = fs.lstatSync(lockPath);
  } catch (err) {
    if (err?.code === "ENOENT") {
      return { found: false, valid: true, lockPath, entries: [], proposalDir: null };
    }
    return { found: true, valid: false, lockPath, error: "KDNA_LOCK_UNREADABLE", message: `Cannot stat kdna.lock: ${err?.code ?? "error"}`, entries: [], proposalDir: null };
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    return { found: true, valid: false, lockPath, error: "KDNA_LOCK_SYMLINK_REFUSED", message: "Refusing symlink or non-regular kdna.lock file.", entries: [], proposalDir: null };
  }
  if (stat.size > MAX_LOCK_BYTES) {
    return { found: true, valid: false, lockPath, error: "KDNA_LOCK_TOO_LARGE", message: "kdna.lock exceeds 1 MiB.", entries: [], proposalDir: null };
  }

  let rawBytes;
  let rawText;
  let fd;
  try {
    fd = fs.openSync(lockPath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino || opened.size !== stat.size || opened.size > MAX_LOCK_BYTES) {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_SYMLINK_REFUSED", message: "Refusing symlink or changed kdna.lock file.", entries: [], proposalDir: null };
    }
    rawBytes = fs.readFileSync(fd);
    rawText = rawBytes.toString("utf8");
  } catch (err) {
    if (err?.code === "ELOOP") {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_SYMLINK_REFUSED", message: "Refusing symlink kdna.lock file.", entries: [], proposalDir: null };
    }
    return { found: true, valid: false, lockPath, error: "KDNA_LOCK_UNREADABLE", message: `Cannot read kdna.lock: ${err?.code ?? "error"}`, entries: [], proposalDir: null };
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }

  const lockDigest = "sha256:" + createHash("sha256").update(rawBytes).digest("hex");

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID_JSON", message: "kdna.lock contains invalid JSON.", entries: [], proposalDir: null };
  }
  if (!isObject(parsed)) {
    return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID", message: "kdna.lock must be a JSON object.", entries: [], proposalDir: null };
  }

  let effectiveSchema = "kdna.lock/1.0.0";
  if (Object.hasOwn(parsed, "schema")) {
    if (typeof parsed.schema !== "string" || !SUPPORTED_LOCK_SCHEMAS.has(parsed.schema)) {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID_SCHEMA", message: `Unsupported kdna.lock schema: ${String(parsed.schema)} (expected "kdna.lock/1.0.0" or "kdna.lock/1.1.0").`, entries: [], proposalDir: null };
    }
    effectiveSchema = parsed.schema;
  }

  const hasLayersProp = Object.hasOwn(parsed, "layers");
  const hasAssetsProp = Object.hasOwn(parsed, "assets");
  const hasFlatFileProp = Object.hasOwn(parsed, "file") || Object.hasOwn(parsed, "path") || Object.hasOwn(parsed, "asset");
  const hasEvidenceBindingProp = Object.hasOwn(parsed, "evidence_binding");

  if (effectiveSchema === "kdna.lock/1.0.0") {
    if (hasLayersProp || hasEvidenceBindingProp) {
      return {
        found: true,
        valid: false,
        lockPath,
        error: "KDNA_LOCK_INVALID_SCHEMA",
        message: 'kdna.lock/1.0.0 forbids "layers" and "evidence_binding"; declare "schema": "kdna.lock/1.1.0" to prevent silent downgrade on older hooks.',
        entries: [],
        proposalDir: null,
      };
    }
    if (hasAssetsProp && hasFlatFileProp) {
      return {
        found: true,
        valid: false,
        lockPath,
        error: "KDNA_LOCK_INVALID_SCHEMA",
        message: 'kdna.lock/1.0.0 forbids mixing top-level "file"/"path"/"asset" with "assets[]".',
        entries: [],
        proposalDir: null,
      };
    }
  } else {
    // kdna.lock/1.1.0: requires either layers[] or assets[] (never flat file, never mixed)
    if (hasFlatFileProp) {
      return {
        found: true,
        valid: false,
        lockPath,
        error: "KDNA_LOCK_INVALID_SCHEMA",
        message: 'kdna.lock/1.1.0 requires either "layers[]" or "assets[]" instead of top-level flat file fields.',
        entries: [],
        proposalDir: null,
      };
    }
    if (hasLayersProp && hasAssetsProp) {
      return {
        found: true,
        valid: false,
        lockPath,
        error: "KDNA_LOCK_INVALID_SCHEMA",
        message: 'kdna.lock/1.1.0 forbids mixing "layers" and "assets" declarations.',
        entries: [],
        proposalDir: null,
      };
    }
  }

  let proposalDir = null;
  if (Object.hasOwn(parsed, "proposal_dir") && parsed.proposal_dir !== null) {
    if (typeof parsed.proposal_dir !== "string" || parsed.proposal_dir.trim().length === 0) {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID", message: "kdna.lock proposal_dir must be a non-empty string when provided.", entries: [], proposalDir: null };
    }
    if (hasTraversalSegment(parsed.proposal_dir)) {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_PATH_TRAVERSAL", message: "kdna.lock proposal_dir contains an invalid path or '..' traversal segment.", entries: [], proposalDir: null };
    }
    try {
      proposalDir = resolveLockTargetPath(cwd, parsed.proposal_dir.trim());
    } catch {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_PATH_TRAVERSAL", message: "kdna.lock proposal_dir contains an invalid path or '..' traversal segment.", entries: [], proposalDir: null };
    }
  }

  let evidenceBinding = null;
  if (hasEvidenceBindingProp && parsed.evidence_binding !== null) {
    const eb = parsed.evidence_binding;
    if (!isObject(eb)) {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID", message: "kdna.lock evidence_binding must be a JSON object.", entries: [], proposalDir };
    }
    for (const key of Object.keys(eb)) {
      if (!EVIDENCE_BINDING_KEYS.has(key)) {
        return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID", message: `Unknown kdna.lock evidence_binding field "${key}".`, entries: [], proposalDir };
      }
    }
    const requireGitHead = Object.hasOwn(eb, "require_git_head_sha") ? eb.require_git_head_sha : false;
    if (typeof requireGitHead !== "boolean") {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID", message: "evidence_binding.require_git_head_sha must be a boolean.", entries: [], proposalDir };
    }
    const rawReceiptDir = Object.hasOwn(eb, "receipt_dir") ? eb.receipt_dir : ".kdna-evidence";
    if (typeof rawReceiptDir !== "string" || rawReceiptDir.trim().length === 0) {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID", message: "evidence_binding.receipt_dir must be a non-empty string.", entries: [], proposalDir };
    }
    if (hasTraversalSegment(rawReceiptDir)) {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_PATH_TRAVERSAL", message: "evidence_binding.receipt_dir contains an invalid path or '..' traversal segment.", entries: [], proposalDir };
    }
    let resolvedReceiptDir;
    try {
      resolvedReceiptDir = resolveLockTargetPath(cwd, rawReceiptDir.trim());
    } catch {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_PATH_TRAVERSAL", message: "evidence_binding.receipt_dir contains an invalid path or '..' traversal segment.", entries: [], proposalDir };
    }
    const maxAgeSec = Object.hasOwn(eb, "max_receipt_age_sec") ? eb.max_receipt_age_sec : 3600;
    if (!Number.isSafeInteger(maxAgeSec) || maxAgeSec < 1 || maxAgeSec > MAX_RECEIPT_AGE_LIMIT_SEC) {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID", message: `evidence_binding.max_receipt_age_sec must be an integer within 1..${MAX_RECEIPT_AGE_LIMIT_SEC}.`, entries: [], proposalDir };
    }
    evidenceBinding = {
      require_git_head_sha: requireGitHead,
      receipt_dir: rawReceiptDir.trim(),
      resolved_receipt_dir: resolvedReceiptDir,
      max_receipt_age_sec: maxAgeSec,
    };
  }

  let isLayered = false;
  let rawEntries = [];
  if (hasLayersProp) {
    if (!Array.isArray(parsed.layers)) {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID", message: "kdna.lock layers must be an array.", entries: [], proposalDir };
    }
    isLayered = true;
    rawEntries = parsed.layers;
  } else if (hasAssetsProp) {
    if (!Array.isArray(parsed.assets)) {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID", message: "kdna.lock assets must be an array.", entries: [], proposalDir };
    }
    rawEntries = parsed.assets;
  } else if (parsed.file || parsed.path || parsed.asset) {
    rawEntries = [parsed];
  }
  if (rawEntries.length === 0) {
    return { found: true, valid: false, lockPath, error: "KDNA_LOCK_EMPTY", message: "kdna.lock does not declare any locked .kdna file.", entries: [], proposalDir };
  }
  if (rawEntries.length > MAX_LOCK_ASSETS) {
    return { found: true, valid: false, lockPath, error: "KDNA_LOCK_TOO_MANY_ASSETS", message: `kdna.lock declares ${rawEntries.length} assets (maximum ${MAX_LOCK_ASSETS}).`, entries: [], proposalDir };
  }

  const entries = [];
  const seenRoles = new Set();
  for (let idx = 0; idx < rawEntries.length; idx += 1) {
    const item = rawEntries[idx];
    if (!isObject(item)) {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID", message: "Each kdna.lock asset entry must be an object.", entries: [], proposalDir };
    }
    let role = null;
    let hardFloor = false;
    if (isLayered) {
      if (typeof item.role !== "string" || !ROLE_RE.test(item.role.trim())) {
        return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID", message: `kdna.lock layers[${idx}].role must match /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.`, entries: [], proposalDir };
      }
      const trimmedRole = item.role.trim();
      if (seenRoles.has(trimmedRole)) {
        return { found: true, valid: false, lockPath, error: "KDNA_LOCK_DUPLICATE_ROLE", message: `Duplicate kdna.lock layer role "${trimmedRole}".`, entries: [], proposalDir };
      }
      seenRoles.add(trimmedRole);
      role = trimmedRole;
      if (Object.hasOwn(item, "hard_floor")) {
        if (typeof item.hard_floor !== "boolean") {
          return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID", message: `kdna.lock layers[${idx}].hard_floor must be a boolean.`, entries: [], proposalDir };
        }
        hardFloor = item.hard_floor;
      }
    }
    const rawFile = item.file ?? item.path ?? item.asset;
    if (typeof rawFile !== "string" || rawFile.trim().length === 0) {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_MISSING_FILE", message: "kdna.lock entry is missing a file path.", entries: [], proposalDir };
    }
    if (hasTraversalSegment(rawFile)) {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_PATH_TRAVERSAL", message: `kdna.lock entry "${rawFile}" contains an invalid path, control character, or '..' traversal segment.`, entries: [], proposalDir };
    }
    let resolvedFile;
    try {
      resolvedFile = resolveLockTargetPath(cwd, rawFile.trim());
    } catch {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_PATH_TRAVERSAL", message: `kdna.lock entry "${rawFile}" contains an invalid path or '..' traversal segment.`, entries: [], proposalDir };
    }
    const declaredDigestRaw = item.artifact_digest ?? item.sha256 ?? null;
    let declaredDigest = null;
    if (declaredDigestRaw !== null) {
      declaredDigest = normalizeDigest(declaredDigestRaw);
      if (!declaredDigest) {
        return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID_DIGEST", message: `kdna.lock entry "${rawFile}" declares an invalid SHA-256 digest.`, entries: [], proposalDir };
      }
    }
    const declaredIrDigestRaw = item.ir_digest ?? null;
    let declaredIrDigest = null;
    if (declaredIrDigestRaw !== null) {
      declaredIrDigest = normalizeDigest(declaredIrDigestRaw);
      if (!declaredIrDigest) {
        return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID_DIGEST", message: `kdna.lock entry "${rawFile}" declares an invalid SHA-256 ir_digest.`, entries: [], proposalDir };
      }
    }

    let status = "ok";
    let observedDigest = null;
    try {
      let fileStat = null;
      try {
        fileStat = fs.lstatSync(resolvedFile);
      } catch (statErr) {
        status = statErr?.code === "ENOENT" ? "missing" : "unreadable";
      }
      if (fileStat) {
        if (fileStat.isSymbolicLink()) {
          status = "symlink_refused";
        } else {
          const hashed = sha256File(resolvedFile);
          if (hashed.error) {
            status = hashed.error;
          } else {
            observedDigest = hashed.digest;
            if (declaredDigest && observedDigest !== declaredDigest) {
              status = "digest_mismatch";
            } else if (!declaredDigest) {
              status = "ok_unhashed";
            }
          }
        }
      }
    } catch {
      status = "unreadable";
    }

    entries.push({
      ...(isLayered ? { role, hard_floor: hardFloor, priority: idx } : {}),
      asset_id: typeof item.asset_id === "string" && item.asset_id.trim() ? item.asset_id.trim() : null,
      asset_version: typeof item.asset_version === "string" && item.asset_version.trim() ? item.asset_version.trim() : null,
      file: rawFile.trim(),
      resolved_file: resolvedFile,
      declared_digest: declaredDigest,
      ir_digest: declaredIrDigest,
      observed_digest: observedDigest,
      status,
    });
  }

  const hardFloorRoles = isLayered ? entries.filter(e => e.hard_floor).map(e => e.role) : [];

  return {
    found: true,
    valid: true,
    lockPath,
    schema: effectiveSchema,
    lock_digest: lockDigest,
    layered: isLayered,
    hard_floor_roles: hardFloorRoles,
    evidence_binding: evidenceBinding,
    entries,
    proposalDir,
  };
}

/**
 * Validates a `kdna.evidence-receipt/0.1` sidecar against live git HEAD, clean worktree,
 * lock digest, exit_code === 0, freshness window, and action_authorized === false.
 * Honest boundary: prevents stale-commit receipt replay; does not provide transactional
 * cross-process concurrency locking.
 */
export function validateEvidenceReceipt(receipt, {
  gitHeadSha,
  worktreeClean,
  lockDigest,
  maxReceiptAgeSec = 3600,
  nowMs = Date.now(),
} = {}) {
  const reasons = [];
  if (!isObject(receipt)) {
    return { valid: false, code: "KDNA_EVIDENCE_STALE_HEAD", reasons: ["receipt must be a JSON object"] };
  }
  for (const key of Object.keys(receipt)) {
    if (!EVIDENCE_RECEIPT_KEYS.has(key)) {
      reasons.push(`unknown receipt field "${key}"`);
    }
  }
  if (receipt.schema !== "kdna.evidence-receipt/0.1") {
    reasons.push('schema must equal "kdna.evidence-receipt/0.1"');
  }
  if (typeof receipt.check_id !== "string" || receipt.check_id.trim().length === 0 || receipt.check_id.length > 256) {
    reasons.push("check_id must be a non-empty string");
  }
  if (typeof receipt.git_head_sha !== "string" || !GIT_SHA_RE.test(receipt.git_head_sha)) {
    reasons.push("git_head_sha must be a 40-char lowercase hex commit SHA");
  } else if (gitHeadSha && receipt.git_head_sha !== gitHeadSha) {
    reasons.push(`git_head_sha mismatch (receipt ${receipt.git_head_sha} !== live HEAD ${gitHeadSha})`);
  }
  if (receipt.worktree_clean !== true) {
    reasons.push("receipt worktree_clean must be true");
  }
  if (worktreeClean !== true) {
    reasons.push("live git worktree is dirty");
  }
  const cmdDigest = normalizeDigest(receipt.command_digest);
  if (!cmdDigest || receipt.command_digest !== cmdDigest) {
    reasons.push("command_digest must match sha256:<64-lowercase-hex>");
  }
  if (!Number.isSafeInteger(receipt.exit_code) || receipt.exit_code !== 0) {
    reasons.push(`exit_code must equal 0 (got ${String(receipt.exit_code)})`);
  }
  if (typeof receipt.created_at !== "string" || !ISO_UTC_RE.test(receipt.created_at)) {
    reasons.push("created_at must be a UTC ISO-8601 timestamp");
  } else {
    const createdMs = Date.parse(receipt.created_at);
    const ageSec = (nowMs - createdMs) / 1000;
    if (!Number.isFinite(createdMs) || ageSec > maxReceiptAgeSec || ageSec < -60) {
      reasons.push(`receipt age ${ageSec.toFixed(1)}s outside allowed window 0..${maxReceiptAgeSec}s`);
    }
  }
  const recLockDigest = normalizeDigest(receipt.lock_digest);
  if (!recLockDigest || receipt.lock_digest !== recLockDigest) {
    reasons.push("lock_digest must match sha256:<64-lowercase-hex>");
  } else if (lockDigest && recLockDigest !== lockDigest) {
    reasons.push(`lock_digest mismatch (receipt ${recLockDigest} !== current lock ${lockDigest})`);
  }
  if (receipt.action_authorized !== false) {
    reasons.push("action_authorized must equal false");
  }
  return {
    valid: reasons.length === 0,
    code: reasons.length === 0 ? null : "KDNA_EVIDENCE_STALE_HEAD",
    reasons,
  };
}

export function inspectLiveGitState(cwd) {
  const headRes = spawnSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8", shell: false });
  if (headRes.status !== 0) {
    return { ok: false, reason: "unable to resolve git rev-parse HEAD", git_head_sha: null, worktree_clean: false };
  }
  const headSha = headRes.stdout.trim();
  if (!GIT_SHA_RE.test(headSha)) {
    return { ok: false, reason: "git rev-parse HEAD did not return a 40-hex commit SHA", git_head_sha: null, worktree_clean: false };
  }
  const statusRes = spawnSync("git", ["status", "--porcelain"], { cwd, encoding: "utf8", shell: false });
  if (statusRes.status !== 0) {
    return { ok: false, reason: "unable to inspect git status --porcelain", git_head_sha: headSha, worktree_clean: false };
  }
  const clean = statusRes.stdout.trim().length === 0;
  return { ok: true, git_head_sha: headSha, worktree_clean: clean };
}

export function verifyWorkspaceEvidence({ cwd, lock, nowMs = Date.now(), gitState = null } = {}) {
  const eb = lock?.evidence_binding;
  if (!eb || eb.require_git_head_sha !== true) {
    return { required: false, valid: true, code: null, matched_receipt: null, reasons: [] };
  }
  const liveGit = gitState ?? inspectLiveGitState(cwd);
  if (!liveGit.ok) {
    return { required: true, valid: false, code: "KDNA_EVIDENCE_STALE_HEAD", matched_receipt: null, reasons: [liveGit.reason] };
  }
  if (!liveGit.worktree_clean) {
    return {
      required: true,
      valid: false,
      code: "KDNA_EVIDENCE_STALE_HEAD",
      matched_receipt: null,
      git_head_sha: liveGit.git_head_sha,
      worktree_clean: false,
      reasons: ["live git worktree has uncommitted modifications"],
    };
  }
  const receiptDir = eb.resolved_receipt_dir;
  let dirOk = false;
  try {
    const st = fs.lstatSync(receiptDir);
    dirOk = st.isDirectory() && !st.isSymbolicLink();
  } catch {
    dirOk = false;
  }
  if (!dirOk) {
    return {
      required: true,
      valid: false,
      code: "KDNA_EVIDENCE_STALE_HEAD",
      matched_receipt: null,
      git_head_sha: liveGit.git_head_sha,
      worktree_clean: true,
      reasons: [`evidence receipt directory unavailable: ${eb.receipt_dir}`],
    };
  }

  const candidateDiagnostics = [];
  const entries = fs.readdirSync(receiptDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (!entry.isFile() || entry.isSymbolicLink() || !entry.name.endsWith(".json")) continue;
    const full = path.join(receiptDir, entry.name);
    let raw;
    let rfd;
    try {
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_SIDECAR_BYTES) continue;
      rfd = fs.openSync(full, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
      const opened = fs.fstatSync(rfd);
      if (!opened.isFile() || opened.dev !== st.dev || opened.ino !== st.ino || opened.size !== st.size || opened.size > MAX_SIDECAR_BYTES) {
        continue;
      }
      raw = fs.readFileSync(rfd, "utf8");
    } catch {
      candidateDiagnostics.push(`${entry.name}: unreadable`);
      continue;
    } finally {
      if (rfd !== undefined) fs.closeSync(rfd);
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      candidateDiagnostics.push(`${entry.name}: invalid JSON`);
      continue;
    }
    const check = validateEvidenceReceipt(parsed, {
      gitHeadSha: liveGit.git_head_sha,
      worktreeClean: liveGit.worktree_clean,
      lockDigest: lock.lock_digest,
      maxReceiptAgeSec: eb.max_receipt_age_sec,
      nowMs,
    });
    if (check.valid) {
      return {
        required: true,
        valid: true,
        code: null,
        git_head_sha: liveGit.git_head_sha,
        worktree_clean: true,
        matched_receipt: {
          file: entry.name,
          check_id: parsed.check_id,
          git_head_sha: parsed.git_head_sha,
          created_at: parsed.created_at,
          lock_digest: parsed.lock_digest,
          action_authorized: false,
        },
        reasons: [],
      };
    }
    candidateDiagnostics.push(`${entry.name}: ${check.reasons.join("; ")}`);
  }

  return {
    required: true,
    valid: false,
    code: "KDNA_EVIDENCE_STALE_HEAD",
    git_head_sha: liveGit.git_head_sha,
    worktree_clean: true,
    matched_receipt: null,
    reasons: candidateDiagnostics.length > 0
      ? candidateDiagnostics
      : [`no matching fresh kdna.evidence-receipt/0.1 found in ${eb.receipt_dir} for HEAD ${liveGit.git_head_sha}`],
  };
}

const GIT_VALUE_FLAGS = new Set([
  "-c",
  "-C",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--config-env",
  "--exec-path",
  "--super-prefix",
]);

function tokenizeShellWords(text) {
  const tokens = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i += 1;
      continue;
    }
    if (ch === ";" || ch === "&" || ch === "|" || ch === "(" || ch === ")" || ch === "`") {
      if ((ch === "&" || ch === "|") && text[i + 1] === ch) {
        tokens.push({ sep: true, value: ch + ch });
        i += 2;
      } else {
        tokens.push({ sep: true, value: ch });
        i += 1;
      }
      continue;
    }
    let word = "";
    while (i < n) {
      const c = text[i];
      if (c === " " || c === "\t" || c === "\n" || c === "\r" || c === ";" || c === "&" || c === "|" || c === "(" || c === ")" || c === "`") {
        break;
      }
      if (c === "'" || c === '"') {
        const quote = c;
        i += 1;
        while (i < n && text[i] !== quote) {
          if (quote === '"' && text[i] === "\\" && i + 1 < n) {
            i += 1;
          }
          word += text[i];
          i += 1;
        }
        if (i < n && text[i] === quote) i += 1;
        continue;
      }
      if (c === "\\" && i + 1 < n) {
        i += 1;
        word += text[i];
        i += 1;
        continue;
      }
      word += c;
      i += 1;
    }
    tokens.push({ sep: false, value: word });
  }
  return tokens;
}

export function isGitPushCommand(text) {
  if (typeof text !== "string" || !text.trim()) return false;
  const tokens = tokenizeShellWords(text);
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok.sep) continue;
    const lower = tok.value.toLowerCase();
    const base = lower.split(/[\\/]/u).pop();
    if (base !== "git" && base !== "git.exe") continue;
    let j = i + 1;
    while (j < tokens.length && !tokens[j].sep) {
      const arg = tokens[j].value;
      if (GIT_VALUE_FLAGS.has(arg)) {
        if (j + 1 >= tokens.length || tokens[j + 1].sep) {
          j += 1;
          break;
        }
        j += 2;
        continue;
      }
      if (arg.startsWith("-")) {
        j += 1;
        continue;
      }
      if (arg.toLowerCase() === "push") return true;
      break;
    }
    i = j - 1;
  }
  return false;
}

const HIGH_RISK_RULES = Object.freeze([
  {
    category: "recursive_force_delete",
    pattern: new RegExp(
      [
        String.raw`\brm\s+(?:-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r)(?=\s|$)`,
        String.raw`\brm\b[^;\r\n&|]*(?:(?:^|\s)(?:-[a-zA-Z]*r[a-zA-Z]*|--recursive)(?=\s|$)[^;\r\n&|]*\s(?:-[a-zA-Z]*f[a-zA-Z]*|--force)(?=\s|$)|(?:^|\s)(?:-[a-zA-Z]*f[a-zA-Z]*|--force)(?=\s|$)[^;\r\n&|]*\s(?:-[a-zA-Z]*r[a-zA-Z]*|--recursive)(?=\s|$))`,
        String.raw`\bRemove-Item\b[^;\r\n&|]*(?:-Recurse\b[^;\r\n&|]*-Force\b|-Force\b[^;\r\n&|]*-Recurse\b)`,
        String.raw`\brmdir\b[^;\r\n&|]*\s\/s(?=\s|$)`,
        String.raw`\bdel\b[^;\r\n&|]*(?:\s\/f\b[^;\r\n&|]*\s\/s\b|\s\/s\b[^;\r\n&|]*\s\/f\b)`,
      ].join("|"),
      "i",
    ),
    label: "recursive force delete",
  },
  {
    category: "destructive_sql",
    pattern: /\b(?:DROP\s+(?:TABLE|DATABASE|SCHEMA|INDEX)|TRUNCATE\s+TABLE)\b|\bDELETE\s+FROM\b(?![^;]*\bWHERE\b)/i,
    label: "destructive SQL operation",
  },
  {
    category: "package_publish",
    pattern: /\b(?:npm|pnpm|yarn|bun)\s+publish\b/i,
    label: "package registry publish",
  },
  {
    category: "cloud_deploy",
    pattern: /\b(?:wrangler|vercel|netlify|flyctl|fly|firebase|serverless|terraform)\s+(?:deploy|apply|destroy)\b|\bkubectl\s+(?:apply|delete)\b/i,
    label: "cloud deployment or infrastructure mutation",
  },
  {
    category: "production_migration_or_delete",
    pattern: /\b(?:prisma\s+migrate\s+deploy|drizzle-kit\s+push|alembic\s+upgrade|rails\s+db:migrate|knex\s+migrate:latest)\b|\b(?:prod|production)\b[^\r\n]*\b(?:migrate|delete|destroy|drop|purge|wipe)\b|\b(?:migrate|delete|destroy|drop|purge|wipe)\b[^\r\n]*\b(?:prod|production)\b/i,
    label: "production migration or deletion",
  },
]);

export function detectHighRiskAction({ toolName = "", commandText = "", toolInput = null } = {}) {
  const parts = [];
  if (typeof commandText === "string" && commandText.trim()) parts.push(commandText);
  if (isObject(toolInput)) {
    for (const key of ["command", "cmd", "script", "sql", "query", "args", "argv"]) {
      const val = toolInput[key];
      if (typeof val === "string" && val.trim()) parts.push(val);
      else if (Array.isArray(val)) parts.push(val.map(x => String(x ?? "")).join(" "));
    }
  }
  const haystack = parts.join("\n").trim();
  const matched = [];
  if (haystack && isGitPushCommand(haystack)) {
    matched.push({ category: "git_push", label: "git push" });
  }
  for (const rule of HIGH_RISK_RULES) {
    if (haystack && rule.pattern.test(haystack)) {
      matched.push({ category: rule.category, label: rule.label });
    }
  }
  // Deterministic Write/Edit guard: only flag direct writes to kdna.lock or *.kdna policy files
  const lowerTool = typeof toolName === "string" ? toolName.trim().toLowerCase() : "";
  if (["write", "edit", "multiedit", "write_file", "edit_file"].includes(lowerTool) && isObject(toolInput)) {
    const targetPath = String(toolInput.file_path ?? toolInput.path ?? "").trim();
    const baseName = targetPath.split(/[\\/]/u).pop()?.toLowerCase() ?? "";
    if (baseName === "kdna.lock" || baseName.endsWith(".kdna")) {
      matched.push({ category: "locked_policy_mutation", label: "locked policy file write/edit" });
    }
  }
  return {
    high_risk: matched.length > 0,
    tool: typeof toolName === "string" ? toolName : "",
    matched_categories: matched.map(m => m.category),
    matched_labels: matched.map(m => m.label),
  };
}

function formatEntrySummary(entry) {
  const rolePrefix = entry.role ? `[${entry.role}${entry.hard_floor ? ":hard_floor" : ""}] ` : "";
  const identity = entry.asset_id
    ? `${entry.asset_id}${entry.asset_version ? "@" + entry.asset_version : ""}`
    : entry.file;
  const digestShort = (entry.observed_digest ?? entry.declared_digest)?.slice(0, 19) ?? "unhashed";
  return `${rolePrefix}${identity} (${entry.file}, ${digestShort})`;
}

export function runSessionStart({ cwd = process.cwd(), lockPath = null, strict = false } = {}) {
  const lock = loadKdnaLock(cwd, lockPath);
  if (!lock.found) {
    return {
      status: "no_lock",
      cwd,
      locked_assets: [],
      warnings: [],
      additionalContext: "",
      action_authorized: false,
    };
  }
  if (!lock.valid) {
    const msg = `KDNA lock warning (${lock.error}): ${lock.message} Hooks never grant action_authorized.`;
    return {
      status: "lock_invalid",
      cwd,
      error: lock.error,
      locked_assets: [],
      warnings: [lock.message],
      additionalContext: msg,
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: msg,
      },
      action_authorized: false,
    };
  }

  const problems = lock.entries.filter(e => e.status !== "ok" && e.status !== "ok_unhashed");
  if (problems.length > 0) {
    const details = problems.map(p => {
      if (p.status === "digest_mismatch") {
        return `${p.file} digest mismatch (expected ${p.declared_digest}, observed ${p.observed_digest})`;
      }
      return `${p.file} (${p.status})`;
    });
    const status = problems.some(p => p.status === "digest_mismatch") ? "digest_mismatch" : "missing_asset";
    const entryError = deriveLockEntryErrorCode(lock, status);
    const msg = `KDNA lock warning: ${details.join("; ")}.\nVerify the file with \`kdna inspect\` before reading judgments; hooks never grant action_authorized.`;
    return {
      status,
      ...(entryError ? { error: entryError } : {}),
      cwd,
      locked_assets: lock.entries,
      warnings: details,
      additionalContext: msg,
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: msg,
      },
      action_authorized: false,
    };
  }

  const unhashed = lock.entries.filter(e => e.status === "ok_unhashed");
  if (strict && unhashed.length > 0) {
    const details = unhashed.map(p => `${p.file} missing artifact_digest/sha256 (KDNA_LOCK_MISSING_DIGEST)`);
    const msg = `KDNA lock warning (KDNA_LOCK_MISSING_DIGEST): ${details.join("; ")}.\nPin a SHA-256 artifact_digest in kdna.lock before strict verification; hooks never grant action_authorized.`;
    return {
      status: "lock_invalid",
      cwd,
      error: "KDNA_LOCK_MISSING_DIGEST",
      locked_assets: lock.entries,
      warnings: details,
      additionalContext: msg,
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: msg,
      },
      action_authorized: false,
    };
  }

  const warnings = unhashed.map(p => `${p.file} omits artifact_digest/sha256 (--strict requires a pinned SHA-256 digest)`);
  const summary = lock.entries.map(formatEntrySummary).join("; ");
  const unhashedNote = warnings.length > 0
    ? " Note: unhashed kdna.lock entries require artifact_digest/sha256 under --strict."
    : "";
  const msg = `KDNA locked baseline: ${summary}.\nUse \`kdna read\` or bound MCP tools (\`kdna.overview\` / \`kdna.read\`) before judgment-governed changes; hooks never grant action_authorized.${unhashedNote}`;
  return {
    status: "ok",
    cwd,
    schema: lock.schema,
    lock_digest: lock.lock_digest,
    ...(lock.layered ? { hard_floor_roles: lock.hard_floor_roles } : {}),
    locked_assets: lock.entries,
    warnings,
    additionalContext: msg,
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: msg,
    },
    action_authorized: false,
  };
}

export function runVerifyEvidence({ cwd = process.cwd(), lockPath = null, strict = false, nowMs = Date.now(), gitState = null } = {}) {
  const lock = loadKdnaLock(cwd, lockPath);
  const lockBlocking = deriveLockBlockingStatus(lock, { strict });
  if (lockBlocking) {
    const errCode = lock.error
      ?? (lockBlocking === "lock_invalid" && lock.valid ? "KDNA_LOCK_MISSING_DIGEST" : null)
      ?? deriveLockEntryErrorCode(lock, lockBlocking)
      ?? lockBlocking.toUpperCase();
    return {
      status: lockBlocking,
      cwd,
      error: errCode,
      action_authorized: false,
      summary: `KDNA evidence verification blocked by lock state (${lockBlocking}: ${errCode}).`,
    };
  }
  const ev = verifyWorkspaceEvidence({ cwd, lock, nowMs, gitState });
  if (!ev.valid) {
    return {
      status: "evidence_stale_head",
      cwd,
      error: "KDNA_EVIDENCE_STALE_HEAD",
      lock_digest: lock.lock_digest,
      git_head_sha: ev.git_head_sha ?? null,
      worktree_clean: ev.worktree_clean ?? false,
      reasons: ev.reasons,
      action_authorized: false,
      summary: `KDNA evidence receipt check failed (KDNA_EVIDENCE_STALE_HEAD): ${ev.reasons.join("; ")}. Prevents stale-commit receipt replay only (does not provide cross-process transactional locking).`,
    };
  }
  return {
    status: "ok",
    cwd,
    required: ev.required,
    lock_digest: lock.lock_digest,
    git_head_sha: ev.git_head_sha ?? null,
    worktree_clean: ev.worktree_clean ?? null,
    matched_receipt: ev.matched_receipt,
    action_authorized: false,
    summary: ev.required
      ? `Verified fresh kdna.evidence-receipt/0.1 (${ev.matched_receipt.check_id}) against HEAD ${ev.git_head_sha}.`
      : "No git_head_sha evidence receipt required by kdna.lock.",
  };
}

// Derive the blocking status the --strict gate understands from a loaded lock.
// `missing_asset` covers both absent lock baselines and absent/unreadable locked
// asset bytes; `digest_mismatch` wins when any locked file no longer matches.
// Under `strict: true`, an `ok_unhashed` entry without `artifact_digest`/`sha256`
// fails closed as `lock_invalid`.
export function deriveLockEntryErrorCode(lock, blockingStatus) {
  if (!lock || !lock.found || !lock.valid) return lock?.error ?? null;
  if (blockingStatus === "digest_mismatch") return "KDNA_LOCK_DIGEST_MISMATCH";
  const entries = Array.isArray(lock.entries) ? lock.entries : [];
  if (entries.some(e => e.status === "symlink_refused" || e.status === "file_changed_during_read")) {
    return "KDNA_LOCK_SYMLINK_REFUSED";
  }
  if (entries.some(e => e.status === "file_too_large")) {
    return "KDNA_LOCK_TOO_LARGE";
  }
  return null;
}

export function deriveLockBlockingStatus(lock, { strict = false } = {}) {
  if (!lock || !lock.found) return "missing_asset";
  if (!lock.valid) return "lock_invalid";
  const problems = lock.entries.filter(e => e.status !== "ok" && e.status !== "ok_unhashed");
  if (problems.some(e => e.status === "digest_mismatch")) return "digest_mismatch";
  if (problems.length > 0) return "missing_asset";
  if (strict && lock.entries.some(e => e.status === "ok_unhashed")) return "lock_invalid";
  return null;
}

export function runPreToolUse({ cwd = process.cwd(), lockPath = null, payload = null, tool = "", command = "", strict = false, nowMs = Date.now(), gitState = null } = {}) {
  const toolName = tool || (typeof payload?.tool_name === "string" ? payload.tool_name : typeof payload?.tool === "string" ? payload.tool : "");
  const commandText = command
    || (typeof payload?.tool_input?.command === "string" ? payload.tool_input.command : "")
    || (typeof payload?.input?.command === "string" ? payload.input.command : "")
    || (typeof payload?.command === "string" ? payload.command : "");
  const toolInput = isObject(payload?.tool_input) ? payload.tool_input : (isObject(payload?.input) ? payload.input : null);
  const detection = detectHighRiskAction({ toolName, commandText, toolInput });

  if (!detection.high_risk) {
    return {
      status: "ok",
      high_risk: false,
      matched_categories: [],
      tool: detection.tool,
      action_authorized: false,
    };
  }

  const lock = loadKdnaLock(cwd, lockPath);
  let blockingStatus = deriveLockBlockingStatus(lock, { strict });
  const unhashedEntries = lock.found && lock.valid ? lock.entries.filter(e => e.status === "ok_unhashed") : [];
  const unhashedBlocked = blockingStatus === "lock_invalid" && lock.valid && unhashedEntries.length > 0;

  // Verify git_head_sha evidence receipt when kdna.lock/1.1.0 requires it
  let evidenceCheck = null;
  if (!blockingStatus && lock.found && lock.valid && lock.evidence_binding?.require_git_head_sha === true) {
    evidenceCheck = verifyWorkspaceEvidence({ cwd, lock, nowMs, gitState });
    if (!evidenceCheck.valid) {
      blockingStatus = "evidence_stale_head";
    }
  }

  const assetCite = lock.found && lock.valid && lock.entries.length > 0
    ? `locked asset(s) ${lock.entries.map(formatEntrySummary).join("; ")}`
    : lock.found && !lock.valid
      ? `invalid kdna.lock (${lock.error})`
      : "no active kdna.lock baseline in cwd";
  const brakeNote = !lock.found
    ? " WARNING: no kdna.lock baseline was found; --strict refuses this high-risk action until a verified lock exists."
    : lock.found && !lock.valid
      ? ` WARNING: kdna.lock is invalid (${lock.error}); --strict refuses this high-risk action until it is fixed.`
      : unhashedBlocked
        ? ` WARNING: kdna.lock entry (${unhashedEntries.map(e => e.file).join(", ")}) omits artifact_digest/sha256 (KDNA_LOCK_MISSING_DIGEST); --strict refuses this high-risk action until a verified SHA-256 digest is pinned.`
        : blockingStatus === "evidence_stale_head"
          ? ` WARNING: kdna.evidence-receipt/0.1 check failed (KDNA_EVIDENCE_STALE_HEAD: ${evidenceCheck.reasons.join("; ")}); --strict refuses this high-risk action to prevent stale-commit receipt replay.`
          : blockingStatus
            ? ` WARNING: kdna.lock verification reported missing, unreadable, or digest-mismatched asset bytes (${blockingStatus}); --strict refuses this high-risk action until they are restored.`
            : unhashedEntries.length > 0
              ? ` WARNING: kdna.lock entry (${unhashedEntries.map(e => e.file).join(", ")}) omits artifact_digest/sha256; --strict refuses this high-risk action until a verified SHA-256 digest is pinned.`
              : "";
  const msg = `KDNA mandatory conflict-brake check before high-risk action (${detection.matched_labels.join(", ")}): verify boundaries, conditional exceptions, and conflict brakes against ${assetCite} via \`kdna read\` or MCP before executing.${brakeNote} Hooks never grant action_authorized.`;

  return {
    status: blockingStatus ?? "high_risk_reminder",
    high_risk: true,
    matched_categories: detection.matched_categories,
    tool: detection.tool,
    locked_assets: lock.entries,
    ...(evidenceCheck ? { evidence_receipt: evidenceCheck } : {}),
    action_authorized: false,
    ...(blockingStatus
      ? {
          lock_blocking_status: blockingStatus,
          lock_error: blockingStatus === "evidence_stale_head"
            ? "KDNA_EVIDENCE_STALE_HEAD"
            : (lock.error ?? (unhashedBlocked ? "KDNA_LOCK_MISSING_DIGEST" : deriveLockEntryErrorCode(lock, blockingStatus))),
        }
      : {}),
    additionalContext: msg,
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      additionalContext: msg,
    },
  };
}

export function runStop({ cwd = process.cwd(), lockPath = null, proposalDir = null } = {}) {
  const lock = loadKdnaLock(cwd, lockPath);
  let targetDir;
  if (proposalDir !== null && proposalDir !== undefined && proposalDir !== "") {
    if (hasTraversalSegment(proposalDir)) {
      throw new Error("KDNA_HOOK_PATH_TRAVERSAL");
    }
    targetDir = resolveLockTargetPath(cwd, proposalDir);
  } else {
    targetDir = lock.proposalDir ?? path.join(cwd, ".kdna-proposals");
  }

  const pendingProposals = [];
  const invalidSidecars = [];
  let actionableAttributions = 0;

  let dirExists = false;
  try {
    const dStat = fs.lstatSync(targetDir);
    dirExists = dStat.isDirectory() && !dStat.isSymbolicLink();
  } catch {
    dirExists = false;
  }

  if (dirExists) {
    for (const entry of fs.readdirSync(targetDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isFile() || entry.isSymbolicLink() || !entry.name.endsWith(".json")) continue;
      const full = path.join(targetDir, entry.name);
      try {
        const stat = fs.lstatSync(full);
        if (stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_SIDECAR_BYTES) continue;
        let rawSidecar;
        let sidecarFd;
        try {
          sidecarFd = fs.openSync(full, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
          const opened = fs.fstatSync(sidecarFd);
          if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino || opened.size !== stat.size || opened.size > MAX_SIDECAR_BYTES) {
            continue;
          }
          rawSidecar = fs.readFileSync(sidecarFd, "utf8");
        } finally {
          if (sidecarFd !== undefined) fs.closeSync(sidecarFd);
        }
        const doc = JSON.parse(rawSidecar);
        if (!isObject(doc)) continue;
        if (doc.schema === "kdna.proposal/1.0.0") {
          const autoApplyBlocked = doc.auto_apply_allowed === false && !Object.hasOwn(doc, "confirmation_record");
          if (!autoApplyBlocked) {
            invalidSidecars.push({ file: entry.name, reason: "INVALID_PROPOSAL_SAFETY_GATE" });
            continue;
          }
          pendingProposals.push({
            file: entry.name,
            proposal_id: typeof doc.proposal_id === "string" ? doc.proposal_id : null,
            asset_id: doc.base_asset?.asset_id ?? null,
            target_version: typeof doc.target_version === "string" ? doc.target_version : null,
            operation_count: Array.isArray(doc.operations) ? doc.operations.length : 0,
            auto_apply_allowed: false,
          });
        } else if (doc.schema === "kdna.attribution/1.0.0" && Array.isArray(doc.events)) {
          const count = doc.events.filter(ev => ev?.disposition === "overridden_by_live_fact" || ev?.disposition === "gap").length;
          actionableAttributions += count;
        }
      } catch {
        invalidSidecars.push({ file: entry.name, reason: "UNREADABLE_OR_INVALID_JSON" });
      }
    }
  }

  const hasPending = pendingProposals.length > 0 || actionableAttributions > 0;
  const summary = hasPending
    ? `Pending KDNA review items in ${targetDir}: ${pendingProposals.length} proposal(s) and ${actionableAttributions} actionable attribution event(s). Inspect changes with \`kdna diff <live.kdna> <candidate.kdna> --format human\` and ratify explicitly with \`kdna activate\` (auto_apply_allowed: false).`
    : "No pending KDNA revision proposals found.";

  return {
    status: hasPending ? "pending_proposals" : "clean",
    proposal_dir: targetDir,
    pending_count: pendingProposals.length,
    pending_proposals: pendingProposals,
    actionable_attribution_count: actionableAttributions,
    invalid_sidecars: invalidSidecars,
    auto_apply_allowed: false,
    action_authorized: false,
    summary,
    ...(hasPending ? { systemMessage: summary } : {}),
  };
}

export function parseHookArgs(argv) {
  const [rawEvent, ...rest] = argv;
  const eventMap = new Map([
    ["session-start", "session-start"],
    ["sessionstart", "session-start"],
    ["pre-tool-use", "pre-tool-use"],
    ["pretooluse", "pre-tool-use"],
    ["stop", "stop"],
    ["verify-evidence", "verify-evidence"],
    ["verifyevidence", "verify-evidence"],
  ]);
  const event = typeof rawEvent === "string" ? eventMap.get(rawEvent.toLowerCase()) ?? null : null;
  if (!event) {
    throw new Error("KDNA_HOOK_INVALID_EVENT");
  }
  const options = {
    event,
    cwd: null,
    lockPath: null,
    proposalDir: null,
    tool: "",
    command: "",
    format: "json",
    strict: false,
  };
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    if (flag === "--strict") {
      options.strict = true;
      continue;
    }
    const next = rest[i + 1];
    if (["--cwd", "--lock", "--proposal-dir", "--tool", "--command", "--format"].includes(flag)) {
      if (typeof next !== "string") throw new Error("KDNA_HOOK_MISSING_FLAG_VALUE");
      if (flag === "--cwd") options.cwd = next;
      else if (flag === "--lock") options.lockPath = next;
      else if (flag === "--proposal-dir") options.proposalDir = next;
      else if (flag === "--tool") options.tool = next;
      else if (flag === "--command") options.command = next;
      else if (flag === "--format") {
        if (!["json", "text"].includes(next)) throw new Error("KDNA_HOOK_INVALID_FORMAT");
        options.format = next;
      }
      i++;
    } else {
      throw new Error("KDNA_HOOK_UNKNOWN_FLAG");
    }
  }
  return options;
}

async function readBoundedStdin() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  let total = 0;
  for await (const chunk of process.stdin) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_STDIN_BYTES) throw new Error("KDNA_HOOK_STDIN_TOO_LARGE");
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8").trim();
}

export async function runHook(argv, { stdinText = null } = {}) {
  const opts = parseHookArgs(argv);
  let payload = null;
  const rawInput = stdinText !== null ? stdinText : (opts.command ? "" : await readBoundedStdin());
  if (rawInput && rawInput.trim().length > 0) {
    try {
      const parsed = JSON.parse(rawInput);
      if (isObject(parsed)) payload = parsed;
    } catch {
      payload = null;
    }
  }
  const cwd = opts.cwd || (typeof payload?.cwd === "string" && payload.cwd.trim() ? payload.cwd : process.cwd());
  let out;
  if (opts.event === "session-start") {
    out = runSessionStart({ cwd, lockPath: opts.lockPath, strict: opts.strict });
  } else if (opts.event === "pre-tool-use") {
    out = runPreToolUse({ cwd, lockPath: opts.lockPath, payload, tool: opts.tool, command: opts.command, strict: opts.strict });
  } else if (opts.event === "verify-evidence") {
    out = runVerifyEvidence({ cwd, lockPath: opts.lockPath, strict: opts.strict });
  } else {
    out = runStop({ cwd, lockPath: opts.lockPath, proposalDir: opts.proposalDir });
  }
  const exitCode = opts.strict && ["lock_invalid", "digest_mismatch", "missing_asset", "evidence_stale_head"].includes(out.status) ? 2 : 0;
  return { opts, out, exitCode };
}

function entryGuardOutcome() {
  if (!process.argv[1]) return "import";
  const selfPath = fileURLToPath(import.meta.url);
  let invoked = null;
  let self = null;
  try { invoked = fs.realpathSync(process.argv[1]); } catch { invoked = null; }
  try { self = fs.realpathSync(selfPath); } catch { self = null; }
  if (invoked && self && invoked === self) return "entry";
  if (path.resolve(process.argv[1]) === path.resolve(selfPath)) return "unresolved-entry";
  return "import";
}

const entryGuard = entryGuardOutcome();
if (entryGuard === "unresolved-entry") {
  process.stderr.write("KDNA_HOOK_ENTRY_GUARD_FAILED\n");
  process.exit(2);
}
const HOOK_USAGE = `Usage: node kdna-agent-hook.mjs <session-start|pre-tool-use|stop|verify-evidence> [options]

Events:
  session-start    Verify kdna.lock (1.0.0 or 1.1.0 layers) and emit an additionalContext baseline summary.
  pre-tool-use     Detect high-risk commands/writes, verify lock + optional git_head_sha receipt, and emit a conflict-brake reminder.
  stop             Summarize pending .kdna-proposals sidecars.
  verify-evidence  Verify kdna.lock and any required kdna.evidence-receipt/0.1 against live git HEAD and clean worktree.

Options:
  --cwd <dir>          Working directory that holds kdna.lock (default: process cwd).
  --lock <path>        Explicit kdna.lock path (relative to --cwd or absolute).
  --proposal-dir <dir> Override the proposal directory for stop.
  --tool <name>        Tool name for pre-tool-use (e.g. Bash, Write, Edit).
  --command <text>     Command text for pre-tool-use (alternative to stdin JSON).
  --format json|text   Output format (default: json).
  --strict             Fail closed with exit code 2 when the lock baseline or required
                       evidence receipt cannot be verified. For pre-tool-use this blocks
                       high-risk actions with status lock_invalid, digest_mismatch, or missing_asset
                       (an absent kdna.lock also reports missing_asset, an unhashed kdna.lock entry
                       without artifact_digest/sha256 fails closed as lock_invalid under --strict,
                       and stale/dirty/missing kdna.evidence-receipt/0.1 reports evidence_stale_head
                       with KDNA_EVIDENCE_STALE_HEAD). A valid digest-pinned lock still returns
                       high_risk_reminder with exit 0, and non-high-risk commands return ok. Without
                       --strict every condition still reports its status but exits 0.
  --help, -h           Print this help.

The runner never grants action_authorized; hooks are deterministic Class 1 checks/reminders, not approvals.
`;

function isHelpRequest(argv) {
  return argv.length === 1 && (argv[0] === "--help" || argv[0] === "-h");
}

if (entryGuard === "entry") {
  if (isHelpRequest(process.argv.slice(2))) {
    process.stdout.write(HOOK_USAGE);
    process.exitCode = 0;
  } else {
    runHook(process.argv.slice(2))
      .then(({ opts, out, exitCode }) => {
        if (opts.format === "text") {
          const line = out.additionalContext || out.summary || "";
          if (line) process.stdout.write(line + "\n");
        } else {
          process.stdout.write(JSON.stringify(out) + "\n");
        }
        process.exitCode = exitCode;
      })
      .catch(err => {
        process.stderr.write(JSON.stringify({ status: "error", code: err?.message ?? "KDNA_HOOK_FAILED", action_authorized: false }) + "\n");
        process.exitCode = 2;
      });
  }
}
