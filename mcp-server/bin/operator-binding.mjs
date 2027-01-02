import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

export const MAX_BOUND_ASSETS = 16;
export const MAX_BOUND_ASSET_BYTES = 16 * 1024 * 1024;

const defaultPackageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PASSWORD_SOURCE_FLAGS = new Set([
  "--password-file",
  "--password-fd",
  "--password-keychain",
  "--password-cmd",
  "--asset-password-file",
  "--asset-password-fd",
  "--asset-password-keychain",
  "--asset-password-cmd",
]);
const SLOT_INDEX_RE = /^(?:[0-9]|1[0-5])$/;

function loadDefaultPasswordSources() {
  try {
    const realRoot = fs.realpathSync(defaultPackageRoot);
    const roots = [path.join(realRoot, "node_modules")];
    if (
      path.basename(path.dirname(realRoot)) === "@aikdna" &&
      path.basename(path.dirname(path.dirname(realRoot))) === "node_modules"
    ) {
      roots.push(path.dirname(path.dirname(realRoot)));
    }
    for (const base of roots) {
      const cliDir = path.join(base, "@aikdna", "kdna-cli");
      const pkgPath = path.join(cliDir, "package.json");
      if (!fs.existsSync(pkgPath)) continue;
      const dirStat = fs.lstatSync(cliDir);
      if (!dirStat.isDirectory() || dirStat.isSymbolicLink() || fs.realpathSync(cliDir) !== cliDir) {
        throw new AdapterError("MCP_RUNTIME_INVALID", "The local KDNA CLI installation is unavailable or symlinked.");
      }
      const cliRequire = createRequire(pkgPath);
      const mod = cliRequire("./src/password-sources.js");
      if (
        typeof mod.parseKeychainSpec === "function" &&
        typeof mod.parsePasswordCommand === "function" &&
        typeof mod.resolvePasswordKeychain === "function" &&
        typeof mod.resolvePasswordCmd === "function"
      ) {
        return mod;
      }
    }
  } catch (error) {
    if (error instanceof AdapterError) throw error;
  }
  return null;
}

export class AdapterError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const invalid = () => new AdapterError("MCP_BINDING_INVALID", "The operator-selected local file is unavailable or changed.");
const invalidProposalDir = () => new AdapterError("MCP_BINDING_INVALID", "The operator-supplied --proposal-out-dir directory is unavailable or invalid.");
const invalidReceiptOut = () => new AdapterError("MCP_BINDING_INVALID", "The operator-supplied --receipt-out path is unavailable or invalid.");
const invalidPassword = () => new AdapterError("MCP_BINDING_INVALID", "The operator-supplied password source is unavailable or invalid.");
const invalidArguments = () => new AdapterError("MCP_ARGUMENT_INVALID", "Use --asset /absolute/selected.kdna [--asset-password-file /absolute/passphrase | --asset-password-fd <fd>=3.. | --asset-password-keychain <service[:account]> | --asset-password-cmd <cmd>] [--asset-slot-index <0-15>] [--asset ...] [--password-file ... | --password-fd ... | --password-keychain ... | --password-cmd ...] [--password-slot-index <0-15>] [--proposal-out-dir /absolute/dir] [--receipt-out /absolute/read.jsonl] [--emit-meta-receipt] [--cache-stable] --allow-read, or start without a binding.");
const sameFile = (a, b) => a.isFile() && b.isFile() && a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
const sameDiskStat = (a, b) => Boolean(a && b && a.dev === b.dev && a.ino === b.ino && a.mtimeMs === b.mtimeMs && a.size === b.size);

export function hasTraversalSegment(rawPath) {
  if (typeof rawPath !== "string" || rawPath.length === 0 || rawPath.length > 4096 || rawPath.includes("\0")) return true;
  return rawPath.split(/[\\/]/).includes("..");
}

export function normalizeOperatorPath(rawPath, platform = process.platform) {
  if (typeof rawPath !== "string" || rawPath.length === 0) return "";
  if (platform === "win32") {
    const slashNormalized = rawPath.replace(/\//g, "\\");
    const resolved = path.win32.normalize(slashNormalized);
    return /^[a-zA-Z]:/.test(resolved) ? resolved[0].toLowerCase() + resolved.slice(1) : resolved;
  }
  return path.posix.normalize(rawPath);
}

function isAbsoluteForCurrentPlatform(rawPath) {
  return path.isAbsolute(rawPath);
}

function hasExpectedExtension(filePath, expectedExt, platform = process.platform) {
  if (!expectedExt) return true;
  const ext = path.extname(filePath);
  return platform === "win32" ? ext.toLowerCase() === expectedExt.toLowerCase() : ext === expectedExt;
}

function sameCanonicalPath(a, b, platform = process.platform) {
  if (platform === "win32") {
    return normalizeOperatorPath(a, "win32").toLowerCase() === normalizeOperatorPath(b, "win32").toLowerCase();
  }
  return a === b;
}

function resolvePinnedRegularFile(rawPath, { expectedExt = null, onError }) {
  if (hasTraversalSegment(rawPath) || !isAbsoluteForCurrentPlatform(rawPath) || !hasExpectedExtension(rawPath, expectedExt)) {
    throw onError();
  }
  let canonicalPath;
  try {
    canonicalPath = fs.realpathSync(rawPath);
  } catch {
    throw onError();
  }
  if (typeof canonicalPath !== "string" || canonicalPath.length === 0 || canonicalPath.length > 4096 || !hasExpectedExtension(canonicalPath, expectedExt)) {
    throw onError();
  }
  return canonicalPath;
}

export function resolvePinnedDirectory(rawPath, { onError = invalidProposalDir } = {}) {
  if (hasTraversalSegment(rawPath) || !isAbsoluteForCurrentPlatform(rawPath)) {
    throw onError();
  }
  const rootPrefix = path.parse(rawPath).root;
  const trimmedPath = rawPath === rootPrefix ? rawPath : rawPath.replace(/[\\/]+$/, "");
  let rawStat;
  try {
    rawStat = fs.lstatSync(trimmedPath);
  } catch {
    throw onError();
  }
  if (rawStat.isSymbolicLink() || !rawStat.isDirectory()) {
    throw onError();
  }
  let canonicalDir;
  try {
    canonicalDir = fs.realpathSync(trimmedPath);
  } catch {
    throw onError();
  }
  if (typeof canonicalDir !== "string" || canonicalDir.length === 0 || canonicalDir.length > 4096) {
    throw onError();
  }
  try {
    const stat = fs.lstatSync(canonicalDir);
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.dev !== rawStat.dev || stat.ino !== rawStat.ino || !sameCanonicalPath(fs.realpathSync(canonicalDir), canonicalDir)) {
      throw onError();
    }
    fs.accessSync(canonicalDir, fs.constants.W_OK | fs.constants.X_OK);
  } catch (error) {
    if (error instanceof AdapterError) throw error;
    throw onError();
  }
  return canonicalDir;
}

const DARWIN_SYSTEM_SYMLINKS = new Map([
  ["/var", "private/var"],
  ["/tmp", "private/tmp"],
  ["/etc", "private/etc"],
]);

function normalizeDarwinSystemSymlinkPrefix(targetDir) {
  if (process.platform !== "darwin") return targetDir;
  for (const [prefix, target] of DARWIN_SYSTEM_SYMLINKS.entries()) {
    if (targetDir === prefix || targetDir.startsWith(prefix + "/")) {
      try {
        const st = fs.lstatSync(prefix);
        if (st.isSymbolicLink() && fs.readlinkSync(prefix) === target) {
          return "/" + target + targetDir.slice(prefix.length);
        }
      } catch {
        // Leave targetDir unchanged; downstream checks will fail closed.
      }
      break;
    }
  }
  return targetDir;
}

function assertNoSymlinkAncestors(targetDir, { onSymlink, onError }) {
  const parsed = path.parse(targetDir);
  const rel = targetDir.slice(parsed.root.length);
  const segments = rel.split(/[\\/]+/).filter(Boolean);
  let cursor = parsed.root;
  for (const seg of segments) {
    cursor = path.join(cursor, seg);
    let st;
    try {
      st = fs.lstatSync(cursor);
    } catch (err) {
      if (err?.code === "ENOENT") return;
      throw onError();
    }
    if (st.isSymbolicLink()) {
      if (process.platform === "darwin" && DARWIN_SYSTEM_SYMLINKS.has(cursor)) {
        try {
          if (fs.readlinkSync(cursor) === DARWIN_SYSTEM_SYMLINKS.get(cursor)) continue;
        } catch { /* fall through */ }
      }
      throw onSymlink();
    }
    if (!st.isDirectory()) throw onError();
  }
}

export function resolvePinnedReceiptPath(rawPath, { onError = invalidReceiptOut } = {}) {
  if (hasTraversalSegment(rawPath) || !isAbsoluteForCurrentPlatform(rawPath) || rawPath.endsWith("/") || rawPath.endsWith("\\")) {
    throw onError();
  }
  const baseName = path.basename(rawPath);
  if (!baseName || baseName === "." || baseName === "..") {
    throw onError();
  }
  const parentRaw = path.dirname(rawPath);
  assertNoSymlinkAncestors(parentRaw, {
    onSymlink: () => new AdapterError("KDNA_RECEIPT_SYMLINK_REFUSED", "The operator-supplied --receipt-out parent directory contains a symlink."),
    onError,
  });
  const normalizedParent = normalizeDarwinSystemSymlinkPrefix(parentRaw);
  const canonicalParent = resolvePinnedDirectory(normalizedParent, { onError });
  const targetPath = path.join(canonicalParent, baseName);
  let targetStat = null;
  try {
    targetStat = fs.lstatSync(targetPath);
  } catch (err) {
    if (err?.code !== "ENOENT") throw onError();
  }
  if (targetStat) {
    if (targetStat.isSymbolicLink()) {
      throw new AdapterError("KDNA_RECEIPT_SYMLINK_REFUSED", "The operator-supplied --receipt-out target is a symlink.");
    }
    if (!targetStat.isFile()) {
      throw onError();
    }
  }
  return targetPath;
}

const receiptWriteQueues = new Map();

async function appendMcpReceiptLineUnlocked(receiptPath, record) {
  if (hasTraversalSegment(receiptPath) || !isAbsoluteForCurrentPlatform(receiptPath) || receiptPath.endsWith("/") || receiptPath.endsWith("\\")) {
    throw new AdapterError("MCP_RECEIPT_WRITE_FAILED", "Receipt path must be an absolute non-traversal file path.");
  }
  const baseName = path.basename(receiptPath);
  if (!baseName || baseName === "." || baseName === "..") {
    throw new AdapterError("MCP_RECEIPT_WRITE_FAILED", "Receipt file name is invalid.");
  }
  const parentRaw = path.dirname(receiptPath);
  assertNoSymlinkAncestors(parentRaw, {
    onSymlink: () => new AdapterError("KDNA_RECEIPT_SYMLINK_REFUSED", "Refused to append receipt under a symlinked parent directory."),
    onError: () => new AdapterError("MCP_RECEIPT_WRITE_FAILED", "Receipt parent directory is unavailable or invalid."),
  });
  const normalizedParent = normalizeDarwinSystemSymlinkPrefix(parentRaw);
  const canonicalParent = resolvePinnedDirectory(normalizedParent, {
    onError: () => new AdapterError("KDNA_RECEIPT_SYMLINK_REFUSED", "Receipt parent directory is unavailable, non-writable, or symlinked."),
  });
  const targetPath = path.join(canonicalParent, baseName);

  let preStat = null;
  try {
    preStat = await fs.promises.lstat(targetPath);
  } catch (err) {
    if (err?.code !== "ENOENT") {
      throw new AdapterError("MCP_RECEIPT_WRITE_FAILED", "Unable to stat receipt output target.");
    }
  }
  if (preStat && (preStat.isSymbolicLink() || !preStat.isFile())) {
    throw new AdapterError("KDNA_RECEIPT_SYMLINK_REFUSED", "Refused to append receipt to a symlink or non-regular file.");
  }

  const openFlags = fs.constants.O_CREAT | fs.constants.O_APPEND | fs.constants.O_WRONLY | (fs.constants.O_NOFOLLOW || 0);
  let handle = null;
  try {
    try {
      handle = await fs.promises.open(targetPath, openFlags, 0o600);
    } catch (openErr) {
      if (openErr?.code === "ELOOP" || openErr?.code === "EMLINK") {
        throw new AdapterError("KDNA_RECEIPT_SYMLINK_REFUSED", "Refused to follow symlink while opening receipt target.");
      }
      throw new AdapterError("MCP_RECEIPT_WRITE_FAILED", "Failed to open receipt output file.");
    }
    const openedStat = await handle.stat();
    if (!openedStat.isFile()) {
      throw new AdapterError("KDNA_RECEIPT_SYMLINK_REFUSED", "Opened receipt target is not a regular file.");
    }
    if (preStat && preStat.ino !== 0 && openedStat.ino !== 0 && (preStat.dev !== openedStat.dev || preStat.ino !== openedStat.ino)) {
      throw new AdapterError("KDNA_RECEIPT_SYMLINK_REFUSED", "Receipt target changed identity during open.");
    }
    if (process.platform !== "win32") {
      if (typeof handle.chmod !== "function") {
        throw new AdapterError("MCP_RECEIPT_WRITE_FAILED", "Unable to enforce mode 0600 on receipt output file.");
      }
      await handle.chmod(0o600);
      const postStat = await handle.stat();
      if (!postStat.isFile() || (postStat.mode & 0o077) !== 0) {
        throw new AdapterError("MCP_RECEIPT_WRITE_FAILED", "Receipt output file permissions could not be restricted to mode 0600.");
      }
    }
    const serialized = typeof record === "string" ? record : JSON.stringify(record);
    const cleanLine = serialized.replace(/\r?\n/g, "");
    const payload = Buffer.from(cleanLine + "\n", "utf8");
    let offset = 0;
    while (offset < payload.length) {
      const { bytesWritten } = await handle.write(payload, offset, payload.length - offset);
      if (!bytesWritten) throw new AdapterError("MCP_RECEIPT_WRITE_FAILED", "Short write while appending receipt line.");
      offset += bytesWritten;
    }
    await handle.sync();
  } catch (err) {
    if (err instanceof AdapterError) throw err;
    throw new AdapterError("MCP_RECEIPT_WRITE_FAILED", "Failed to append receipt line.");
  } finally {
    if (handle) await handle.close().catch(() => undefined);
  }
  return { file: targetPath, mode: "0600" };
}

export async function appendMcpReceiptLine(receiptPath, record) {
  const queueKey = typeof receiptPath === "string" ? receiptPath : "";
  const prev = receiptWriteQueues.get(queueKey) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(() => appendMcpReceiptLineUnlocked(receiptPath, record));
  receiptWriteQueues.set(queueKey, next);
  try {
    return await next;
  } finally {
    if (receiptWriteQueues.get(queueKey) === next) {
      receiptWriteQueues.delete(queueKey);
    }
  }
}

function stripTrailingNewline(bytes) {
  let end = bytes.length;
  if (end > 0 && bytes[end - 1] === 0x0a) {
    end -= 1;
    if (end > 0 && bytes[end - 1] === 0x0d) end -= 1;
  }
  return bytes.subarray(0, end);
}

function readPasswordFile(passwordPath) {
  const canonicalPath = resolvePinnedRegularFile(passwordPath, { onError: invalidPassword });
  let fd;
  try {
    const before = fs.lstatSync(canonicalPath);
    if (!before.isFile() || before.isSymbolicLink() || before.size === 0 || before.size > 4096 || !sameCanonicalPath(fs.realpathSync(canonicalPath), canonicalPath)) {
      throw invalidPassword();
    }
    fd = fs.openSync(canonicalPath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const opened = fs.fstatSync(fd);
    if (!sameFile(before, opened)) throw invalidPassword();
    const raw = Buffer.alloc(opened.size);
    let count = 0;
    while (count < raw.length) {
      const n = fs.readSync(fd, raw, count, raw.length - count, null);
      if (n === 0) throw invalidPassword();
      count += n;
    }
    if (fs.readSync(fd, Buffer.alloc(1), 0, 1, null) !== 0 || !sameFile(opened, fs.fstatSync(fd))) throw invalidPassword();
    const trimmed = stripTrailingNewline(raw);
    if (trimmed.length === 0) throw invalidPassword();
    return Buffer.from(trimmed);
  } catch (error) {
    if (error instanceof AdapterError) throw error;
    throw invalidPassword();
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function readPasswordFd(fdNumber) {
  try {
    const chunks = [];
    let total = 0;
    const buf = Buffer.alloc(1024);
    while (true) {
      const n = fs.readSync(fdNumber, buf, 0, buf.length, null);
      if (n === 0) break;
      total += n;
      if (total > 4096) throw invalidPassword();
      chunks.push(Buffer.from(buf.subarray(0, n)));
    }
    const raw = Buffer.concat(chunks, total);
    const trimmed = stripTrailingNewline(raw);
    if (trimmed.length === 0) throw invalidPassword();
    return Buffer.from(trimmed);
  } catch (error) {
    if (error instanceof AdapterError) throw error;
    throw invalidPassword();
  }
}

function readBoundedRegularAsset(selectedPath, { rejectDirectSymlink = false } = {}) {
  let wasSymlink = false;
  try {
    wasSymlink = fs.lstatSync(selectedPath).isSymbolicLink();
  } catch {
    throw invalid();
  }
  if (rejectDirectSymlink && wasSymlink) {
    throw invalid();
  }
  const canonicalPath = resolvePinnedRegularFile(selectedPath, { expectedExt: ".kdna", onError: invalid });
  let descriptor;
  try {
    const before = fs.lstatSync(canonicalPath);
    if (!before.isFile() || before.isSymbolicLink() || before.size > MAX_BOUND_ASSET_BYTES || !sameCanonicalPath(fs.realpathSync(canonicalPath), canonicalPath)) {
      throw invalid();
    }
    descriptor = fs.openSync(canonicalPath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const opened = fs.fstatSync(descriptor);
    if (!sameFile(before, opened)) throw invalid();
    const bytes = Buffer.alloc(opened.size);
    let count = 0;
    while (count < bytes.length) {
      const read = fs.readSync(descriptor, bytes, count, bytes.length - count, null);
      if (read === 0) throw invalid();
      count += read;
    }
    if (fs.readSync(descriptor, Buffer.alloc(1), 0, 1, null) !== 0 || !sameFile(opened, fs.fstatSync(descriptor))) throw invalid();
    return {
      name: path.basename(selectedPath),
      canonicalPath,
      wasSymlink,
      bytes,
      digest: "sha256:" + createHash("sha256").update(bytes).digest("hex"),
      stat: { dev: opened.dev, ino: opened.ino, mtimeMs: opened.mtimeMs, size: opened.size },
    };
  } catch (error) {
    if (error instanceof AdapterError) throw error;
    throw invalid();
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
  }
}

function copyAssetFile(selectedPath, destinationPath) {
  const loaded = readBoundedRegularAsset(selectedPath);
  fs.writeFileSync(destinationPath, loaded.bytes, { flag: "wx", mode: 0o600 });
  return {
    name: loaded.name,
    canonicalPath: loaded.canonicalPath,
    wasSymlink: loaded.wasSymlink,
    digest: loaded.digest,
    stat: loaded.stat,
  };
}

// Only the local operator/trusted launcher supplies argv, never MCP input.
export function bindOperatorInput(argv, { passwordSources = null } = {}) {
  const selected = [];
  let allowed = false, sharedCredential, sharedSlotIndex, proposalOutDirRaw, receiptOutRaw;
  let emitMetaReceipt = false, defaultCacheStable = false;
  let resolvedPwSources = passwordSources;
  const requirePasswordSources = () => {
    if (!resolvedPwSources) resolvedPwSources = loadDefaultPasswordSources();
    if (!resolvedPwSources) {
      throw new AdapterError("MCP_RUNTIME_INVALID", "The installed KDNA CLI does not provide password-sources support.");
    }
    return resolvedPwSources;
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i], value = argv[i + 1];
    if (flag === "--asset" && typeof value === "string" && value.length > 0) {
      if (selected.length >= MAX_BOUND_ASSETS) throw new AdapterError("MCP_ARGUMENT_INVALID", "At most " + MAX_BOUND_ASSETS + " --asset files may be bound in one process.");
      const normalized = normalizeOperatorPath(value);
      if (selected.some(asset => asset.path === value || (normalized && asset.normalized === normalized))) {
        throw new AdapterError("MCP_ARGUMENT_INVALID", "Duplicate --asset path in operator startup arguments.");
      }
      selected.push({ path: value, normalized });
      i++;
    } else if (flag === "--allow-read" && !allowed) {
      allowed = true;
    } else if (flag === "--proposal-out-dir") {
      if (proposalOutDirRaw !== undefined) throw invalidArguments();
      if (typeof value !== "string" || value.length === 0) throw invalidArguments();
      proposalOutDirRaw = value;
      i++;
    } else if (flag === "--receipt-out") {
      if (receiptOutRaw !== undefined) throw invalidArguments();
      if (typeof value !== "string" || value.length === 0) throw invalidArguments();
      receiptOutRaw = value;
      i++;
    } else if (flag === "--emit-meta-receipt" && !emitMetaReceipt) {
      emitMetaReceipt = true;
    } else if (flag === "--cache-stable" && !defaultCacheStable) {
      defaultCacheStable = true;
    } else if (flag === "--password-slot-index" || flag === "--asset-slot-index") {
      const forAsset = flag === "--asset-slot-index", asset = selected.at(-1);
      if (forAsset ? !asset || asset.slotIndex !== undefined : sharedSlotIndex !== undefined) {
        throw new AdapterError("MCP_ARGUMENT_INVALID", `${flag} may be specified at most once and must attach to a valid binding.`);
      }
      if (typeof value !== "string" || !SLOT_INDEX_RE.test(value)) {
        throw new AdapterError("MCP_ARGUMENT_INVALID", `${flag} must be an integer from 0 through 15.`);
      }
      const slotIndex = Number(value);
      if (forAsset) asset.slotIndex = slotIndex;
      else sharedSlotIndex = slotIndex;
      i++;
    } else if (PASSWORD_SOURCE_FLAGS.has(flag)) {
      const forAsset = flag.startsWith("--asset-"), asset = selected.at(-1);
      if (forAsset ? !asset : false) throw invalidArguments();
      if (forAsset ? asset.credential : sharedCredential) {
        throw new AdapterError("MCP_ARGUMENT_INVALID", forAsset
          ? "Provide at most one password source per --asset (--asset-password-file, --asset-password-fd, --asset-password-keychain, or --asset-password-cmd)."
          : "Provide at most one global password source (--password-file, --password-fd, --password-keychain, or --password-cmd).");
      }
      if (typeof value !== "string" || value.length === 0) throw invalidArguments();
      let credential;
      if (flag.endsWith("-fd")) {
        const fd = Number(value);
        if (!/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(fd) || fd < 3) {
          throw new AdapterError("MCP_ARGUMENT_INVALID", `${flag} must be an integer file descriptor >= 3.`);
        }
        credential = { kind: "fd", fd };
      } else if (flag.endsWith("-file")) {
        credential = { kind: "file", path: value };
      } else if (flag.endsWith("-keychain")) {
        const pwSources = requirePasswordSources();
        try {
          pwSources.parseKeychainSpec(value);
        } catch (err) {
          throw new AdapterError(
            "MCP_ARGUMENT_INVALID",
            `Invalid ${flag} specification (${err?.code || "KDNA_PASSWORD_KEYCHAIN_INVALID"}: ${err?.reason || "invalid_keychain_spec"}).`,
          );
        }
        credential = { kind: "keychain", spec: value };
      } else {
        const pwSources = requirePasswordSources();
        try {
          pwSources.parsePasswordCommand(value);
        } catch (err) {
          throw new AdapterError(
            "MCP_ARGUMENT_INVALID",
            `Unsafe ${flag} value (${err?.code || "KDNA_PASSWORD_CMD_UNSAFE"}: ${err?.reason || "unsafe_password_command"}).`,
          );
        }
        credential = { kind: "cmd", cmd: value };
      }
      if (forAsset) asset.credential = credential;
      else sharedCredential = credential;
      i++;
    } else {
      throw invalidArguments();
    }
  }
  if (allowed && selected.length === 0) throw new AdapterError("MCP_ARGUMENT_INVALID", "An operator-selected file is required.");
  const boundCredentials = selected.filter(asset => asset.credential);
  const boundSlotIndices = selected.filter(asset => asset.slotIndex !== undefined);
  if (sharedSlotIndex !== undefined && !sharedCredential) {
    throw new AdapterError("MCP_ARGUMENT_INVALID", "--password-slot-index requires a global password source (--password-file, --password-fd, --password-keychain, or --password-cmd).");
  }
  if (selected.some(asset => asset.slotIndex !== undefined && !asset.credential)) {
    throw new AdapterError("MCP_ARGUMENT_INVALID", "--asset-slot-index requires an --asset-password-* source on the same --asset.");
  }
  if (sharedCredential) {
    if (selected.length !== 1 || boundCredentials.length !== 0 || boundSlotIndices.length !== 0) throw invalidArguments();
    selected[0].credential = sharedCredential;
    if (sharedSlotIndex !== undefined) selected[0].slotIndex = sharedSlotIndex;
  }
  if (!allowed && (sharedCredential || sharedSlotIndex !== undefined || boundCredentials.length || boundSlotIndices.length)) throw invalidArguments();
  const descriptors = selected.map(asset => asset.credential?.kind === "fd" ? asset.credential.fd : undefined).filter(fd => fd !== undefined);
  if (new Set(descriptors).size !== descriptors.length) throw invalidArguments();

  const validatedProposalOutDir = proposalOutDirRaw !== undefined
    ? resolvePinnedDirectory(proposalOutDirRaw, { onError: invalidProposalDir })
    : null;
  const validatedReceiptOutPath = receiptOutRaw !== undefined
    ? resolvePinnedReceiptPath(receiptOutRaw, { onError: invalidReceiptOut })
    : null;

  const passphraseBuffers = new Set();
  let directory = null, identity = null, closed = false;
  const binding = {
    state: "unbound", file: null, passwordFile: null, slotIndex: null, name: null, digest: null, assets: [],
    proposalOutDir: validatedProposalOutDir,
    receiptOutPath: validatedReceiptOutPath,
    emitMetaReceipt,
    defaultCacheStable,
    getPassphrase() { return null; },
    assertReadable() {
      if (closed) throw new AdapterError("MCP_BINDING_CANCELLED", "This process binding is closed. The operator must start a new process to select again.");
      if (this.assets.length === 0) throw new AdapterError("MCP_BINDING_REQUIRED", "The local operator must select at least one file and permit local read before starting this process.");
    },
    close() {
      closed = true; this.state = "cancelled"; this.file = null;
      for (const entry of this.assets) { entry.file = null; entry.passwordFile = null; entry.slotIndex = null; }
      this.assets = [];
      this.passwordFile = null;
      this.slotIndex = null;
      this.proposalOutDir = null;
      this.receiptOutPath = null;
      for (const buf of passphraseBuffers) {
        buf.fill(0);
      }
      passphraseBuffers.clear();
      if (directory !== null) {
        const current = fs.lstatSync(directory);
        if (!current.isDirectory() || current.isSymbolicLink() || current.dev !== identity.dev || current.ino !== identity.ino) throw new AdapterError("MCP_CLEANUP_FAILED", "The private binding directory changed.");
        fs.rmSync(directory, { recursive: true }); directory = null;
      }
    },
  };
  if (!allowed) return binding;
  try {
    const canonicalTmpRoot = fs.realpathSync(os.tmpdir());
    directory = fs.mkdtempSync(path.join(canonicalTmpRoot, "kdna-mcp-read-"));
    identity = fs.lstatSync(directory);
    fs.chmodSync(directory, 0o700);
    const boundAssets = [];
    const seenCanonicalAssets = new Set();
    for (const [index, selectedAsset] of selected.entries()) {
      const copy = path.join(directory, selected.length === 1 ? "selected.kdna" : `asset-${index}.kdna`);
      const copied = copyAssetFile(selectedAsset.path, copy);
      const canonicalKey = normalizeOperatorPath(copied.canonicalPath);
      if (seenCanonicalAssets.has(canonicalKey)) {
        throw new AdapterError("MCP_ARGUMENT_INVALID", "Duplicate --asset path in operator startup arguments.");
      }
      seenCanonicalAssets.add(canonicalKey);
      const credential = selectedAsset.credential;
      let passphrase = null;
      if (credential) {
        if (credential.kind === "file") {
          passphrase = readPasswordFile(credential.path);
        } else if (credential.kind === "fd") {
          passphrase = readPasswordFd(credential.fd);
        } else if (credential.kind === "keychain") {
          const pwSources = requirePasswordSources();
          let resolved;
          try {
            resolved = pwSources.resolvePasswordKeychain(credential.spec);
          } catch (err) {
            const code = typeof err?.code === "string" && err.code.startsWith("KDNA_PASSWORD_")
              ? err.code
              : "KDNA_PASSWORD_KEYCHAIN_NOT_FOUND";
            throw new AdapterError("MCP_BINDING_INVALID", `Failed to resolve keychain password source (${code}).`);
          }
          passphrase = Buffer.from(resolved);
          if (resolved instanceof Uint8Array) resolved.fill(0);
        } else if (credential.kind === "cmd") {
          const pwSources = requirePasswordSources();
          let resolved;
          try {
            resolved = pwSources.resolvePasswordCmd(credential.cmd);
          } catch (err) {
            const code = typeof err?.code === "string" && err.code.startsWith("KDNA_PASSWORD_")
              ? err.code
              : "KDNA_PASSWORD_CMD_FAILED";
            throw new AdapterError("MCP_BINDING_INVALID", `Failed to resolve command password source (${code}).`);
          }
          passphrase = Buffer.from(resolved);
          if (resolved instanceof Uint8Array) resolved.fill(0);
        }
        if (passphrase) passphraseBuffers.add(passphrase);
      }
      const assetPassphrase = passphrase;
      const assetBinding = {
        index,
        file: copy,
        passwordFile: null,
        slotIndex: selectedAsset.slotIndex ?? null,
        hasPassword: assetPassphrase !== null,
        getPassphrase() {
          if (closed || !assetPassphrase) return null;
          return Buffer.from(assetPassphrase);
        },
        name: copied.name,
        digest: copied.digest,
        generation: 1,
        sourcePath: selectedAsset.path,
        sourceWasSymlink: copied.wasSymlink,
        canonicalSourcePath: copied.canonicalPath,
        sourceStat: copied.stat,
        lastCandidateStat: copied.stat,
        checkDiskChange({ force = false } = {}) {
          if (closed || directory === null || !this.file) return { status: "closed" };
          let canonicalPath;
          let curStat;
          try {
            const rawSourceStat = fs.lstatSync(this.sourcePath);
            if (!this.sourceWasSymlink && rawSourceStat.isSymbolicLink()) {
              return { status: "unavailable" };
            }
            canonicalPath = resolvePinnedRegularFile(this.sourcePath, { expectedExt: ".kdna", onError: invalid });
            curStat = fs.lstatSync(canonicalPath);
            if (!curStat.isFile() || curStat.isSymbolicLink() || curStat.size > MAX_BOUND_ASSET_BYTES || !sameCanonicalPath(fs.realpathSync(canonicalPath), canonicalPath)) {
              return { status: "unavailable" };
            }
          } catch {
            return { status: "unavailable" };
          }
          if (sameDiskStat(curStat, this.sourceStat)) return { status: "unchanged" };
          if (!force && sameDiskStat(curStat, this.lastCandidateStat)) return { status: "unchanged" };
          let loaded;
          try {
            loaded = readBoundedRegularAsset(this.sourcePath, { rejectDirectSymlink: !this.sourceWasSymlink });
          } catch {
            return { status: "unavailable" };
          }
          if (loaded.digest === this.digest) {
            this.sourceStat = loaded.stat;
            this.lastCandidateStat = loaded.stat;
            this.canonicalSourcePath = loaded.canonicalPath;
            return { status: "unchanged" };
          }
          const stagedFile = path.join(directory, `asset-${index}-gen-${this.generation + 1}-${randomUUID().slice(0, 8)}.kdna`);
          fs.writeFileSync(stagedFile, loaded.bytes, { flag: "wx", mode: 0o600 });
          return {
            status: "staged",
            stagedFile,
            digest: loaded.digest,
            stat: loaded.stat,
            canonicalPath: loaded.canonicalPath,
          };
        },
        commitStagedSnapshot({ stagedFile, digest, stat, canonicalPath }) {
          if (closed || directory === null || !this.file) {
            try { fs.rmSync(stagedFile, { force: true }); } catch { /* ignore */ }
            throw new AdapterError("MCP_BINDING_CANCELLED", "This process binding is closed. The operator must start a new process to select again.");
          }
          const oldFile = this.file;
          this.file = stagedFile;
          this.digest = digest;
          this.sourceStat = stat;
          this.lastCandidateStat = stat;
          this.canonicalSourcePath = canonicalPath;
          this.generation += 1;
          if (binding.assets.length === 1) {
            binding.file = this.file;
            binding.digest = this.digest;
          } else {
            binding.digest = "sha256:" + createHash("sha256").update(binding.assets.map(entry => entry.digest).join("\n")).digest("hex");
          }
          return oldFile;
        },
        rejectStagedSnapshot(stagedFile, stat) {
          try { fs.rmSync(stagedFile, { force: true }); } catch { /* ignore */ }
          if (stat) this.lastCandidateStat = stat;
        },
        removeSnapshotFile(oldFile) {
          if (!oldFile || directory === null) return;
          if (path.dirname(oldFile) !== directory) return;
          try { fs.rmSync(oldFile, { force: true }); } catch { /* ignore */ }
        },
        assertReadable() {
          binding.assertReadable();
          if (!this.file) throw new AdapterError("MCP_BINDING_CANCELLED", "This process binding is closed. The operator must start a new process to select again.");
        },
      };
      boundAssets.push(assetBinding);
    }
    binding.assets = boundAssets;
    if (boundAssets.length === 1) {
      binding.file = boundAssets[0].file;
      binding.passwordFile = boundAssets[0].passwordFile;
      binding.slotIndex = boundAssets[0].slotIndex;
      binding.getPassphrase = () => boundAssets[0].getPassphrase();
      binding.name = boundAssets[0].name;
      binding.digest = boundAssets[0].digest;
    } else {
      binding.file = null;
      binding.slotIndex = null;
      binding.getPassphrase = () => null;
      binding.name = null;
      binding.digest = "sha256:" + createHash("sha256").update(boundAssets.map(entry => entry.digest).join("\n")).digest("hex");
    }
    binding.state = "bound";
    return binding;
  } catch (error) {
    if (directory !== null) binding.close();
    if (error instanceof AdapterError) throw error;
    throw invalid();
  }
}
