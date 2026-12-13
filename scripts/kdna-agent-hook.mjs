#!/usr/bin/env node
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MAX_STDIN_BYTES = 1024 * 1024;
const MAX_LOCK_BYTES = 1024 * 1024;
const MAX_LOCK_ASSETS = 16;
const MAX_ASSET_BYTES = 64 * 1024 * 1024;
const MAX_SIDECAR_BYTES = 2 * 1024 * 1024;
const DIGEST_RE = /^sha256:[0-9a-f]{64}$/i;
const RAW_HEX_RE = /^[0-9a-f]{64}$/i;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/u;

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

  let rawText;
  let fd;
  try {
    fd = fs.openSync(lockPath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino || opened.size !== stat.size || opened.size > MAX_LOCK_BYTES) {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_SYMLINK_REFUSED", message: "Refusing symlink or changed kdna.lock file.", entries: [], proposalDir: null };
    }
    rawText = fs.readFileSync(fd, "utf8");
  } catch (err) {
    if (err?.code === "ELOOP") {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_SYMLINK_REFUSED", message: "Refusing symlink kdna.lock file.", entries: [], proposalDir: null };
    }
    return { found: true, valid: false, lockPath, error: "KDNA_LOCK_UNREADABLE", message: `Cannot read kdna.lock: ${err?.code ?? "error"}`, entries: [], proposalDir: null };
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID_JSON", message: "kdna.lock contains invalid JSON.", entries: [], proposalDir: null };
  }
  if (!isObject(parsed)) {
    return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID", message: "kdna.lock must be a JSON object.", entries: [], proposalDir: null };
  }
  if (Object.hasOwn(parsed, "schema") && parsed.schema !== "kdna.lock/1.0.0") {
    return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID_SCHEMA", message: `Unsupported kdna.lock schema: ${String(parsed.schema)} (expected "kdna.lock/1.0.0").`, entries: [], proposalDir: null };
  }

  let proposalDir = null;
  if (typeof parsed.proposal_dir === "string" && parsed.proposal_dir.trim().length > 0) {
    if (hasTraversalSegment(parsed.proposal_dir)) {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_PATH_TRAVERSAL", message: "kdna.lock proposal_dir contains an invalid path or '..' traversal segment.", entries: [], proposalDir: null };
    }
    try {
      proposalDir = resolveLockTargetPath(cwd, parsed.proposal_dir.trim());
    } catch {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_PATH_TRAVERSAL", message: "kdna.lock proposal_dir contains an invalid path or '..' traversal segment.", entries: [], proposalDir: null };
    }
  }

  const rawEntries = Array.isArray(parsed.assets)
    ? parsed.assets
    : (parsed.file || parsed.path || parsed.asset ? [parsed] : []);
  if (rawEntries.length === 0) {
    return { found: true, valid: false, lockPath, error: "KDNA_LOCK_EMPTY", message: "kdna.lock does not declare any locked .kdna file.", entries: [], proposalDir };
  }
  if (rawEntries.length > MAX_LOCK_ASSETS) {
    return { found: true, valid: false, lockPath, error: "KDNA_LOCK_TOO_MANY_ASSETS", message: `kdna.lock declares ${rawEntries.length} assets (maximum ${MAX_LOCK_ASSETS}).`, entries: [], proposalDir };
  }

  const entries = [];
  for (const item of rawEntries) {
    if (!isObject(item)) {
      return { found: true, valid: false, lockPath, error: "KDNA_LOCK_INVALID", message: "Each kdna.lock asset entry must be an object.", entries: [], proposalDir };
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

  return {
    found: true,
    valid: true,
    lockPath,
    schema: typeof parsed.schema === "string" ? parsed.schema : "kdna.lock/1.0.0",
    entries,
    proposalDir,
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
    category: "git_push",
    match: isGitPushCommand,
    label: "git push",
  },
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
  for (const rule of HIGH_RISK_RULES) {
    const hit = haystack && (typeof rule.match === "function" ? rule.match(haystack) : rule.pattern.test(haystack));
    if (hit) {
      matched.push({ category: rule.category, label: rule.label });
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
  const identity = entry.asset_id
    ? `${entry.asset_id}${entry.asset_version ? "@" + entry.asset_version : ""}`
    : entry.file;
  const digestShort = (entry.observed_digest ?? entry.declared_digest)?.slice(0, 19) ?? "unhashed";
  return `${identity} (${entry.file}, ${digestShort})`;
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
    const msg = `KDNA lock warning: ${details.join("; ")}.\nVerify the file with \`kdna inspect\` before reading judgments; hooks never grant action_authorized.`;
    return {
      status,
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

// Derive the blocking status the --strict gate understands from a loaded lock.
// `missing_asset` covers both absent lock baselines and absent/unreadable locked
// asset bytes; `digest_mismatch` wins when any locked file no longer matches.
// Under `strict: true`, an `ok_unhashed` entry without `artifact_digest`/`sha256`
// fails closed as `lock_invalid`.
export function deriveLockBlockingStatus(lock, { strict = false } = {}) {
  if (!lock || !lock.found) return "missing_asset";
  if (!lock.valid) return "lock_invalid";
  const problems = lock.entries.filter(e => e.status !== "ok" && e.status !== "ok_unhashed");
  if (problems.some(e => e.status === "digest_mismatch")) return "digest_mismatch";
  if (problems.length > 0) return "missing_asset";
  if (strict && lock.entries.some(e => e.status === "ok_unhashed")) return "lock_invalid";
  return null;
}

export function runPreToolUse({ cwd = process.cwd(), lockPath = null, payload = null, tool = "", command = "", strict = false } = {}) {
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
  const blockingStatus = deriveLockBlockingStatus(lock, { strict });
  const unhashedEntries = lock.found && lock.valid ? lock.entries.filter(e => e.status === "ok_unhashed") : [];
  const unhashedBlocked = blockingStatus === "lock_invalid" && lock.valid && unhashedEntries.length > 0;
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
    action_authorized: false,
    ...(blockingStatus ? { lock_blocking_status: blockingStatus, lock_error: lock.error ?? (unhashedBlocked ? "KDNA_LOCK_MISSING_DIGEST" : null) } : {}),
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
  } else {
    out = runStop({ cwd, lockPath: opts.lockPath, proposalDir: opts.proposalDir });
  }
  const exitCode = opts.strict && ["lock_invalid", "digest_mismatch", "missing_asset"].includes(out.status) ? 2 : 0;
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
const HOOK_USAGE = `Usage: node kdna-agent-hook.mjs <session-start|pre-tool-use|stop> [options]

Events:
  session-start   Verify kdna.lock and emit an additionalContext baseline summary.
  pre-tool-use    Detect high-risk commands and emit a conflict-brake reminder.
  stop            Summarize pending .kdna-proposals sidecars.

Options:
  --cwd <dir>          Working directory that holds kdna.lock (default: process cwd).
  --lock <path>        Explicit kdna.lock path (relative to --cwd or absolute).
  --proposal-dir <dir> Override the proposal directory for stop.
  --tool <name>        Tool name for pre-tool-use (e.g. Bash).
  --command <text>     Command text for pre-tool-use (alternative to stdin JSON).
  --format json|text   Output format (default: json).
  --strict             Fail closed with exit code 2 when the lock baseline cannot
                       be verified. For pre-tool-use this blocks high-risk commands
                       with status lock_invalid, digest_mismatch, or missing_asset
                       (an absent kdna.lock also reports missing_asset, and an
                       unhashed kdna.lock entry without artifact_digest/sha256
                       fails closed as lock_invalid under --strict). A valid
                       digest-pinned lock still returns high_risk_reminder with
                       exit 0, and non-high-risk commands return ok. Without
                       --strict every condition still reports its status but
                       exits 0.
  --help, -h           Print this help.

The runner never grants action_authorized; hooks are reminders, not approvals.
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
