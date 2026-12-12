import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

export const MAX_BOUND_ASSETS = 16;

export class AdapterError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const invalid = () => new AdapterError("MCP_BINDING_INVALID", "The operator-selected local file is unavailable or changed.");
const invalidPassword = () => new AdapterError("MCP_BINDING_INVALID", "The operator-supplied password source is unavailable or invalid.");
const invalidArguments = () => new AdapterError("MCP_ARGUMENT_INVALID", "Use --asset /absolute/selected.kdna [--asset-password-file /absolute/passphrase | --asset-password-fd <fd>=3..] [--asset ...] --allow-read, or start without a binding.");
const sameFile = (a, b) => a.isFile() && b.isFile() && a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;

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

function copyAssetFile(selectedPath, destinationPath) {
  const canonicalPath = resolvePinnedRegularFile(selectedPath, { expectedExt: ".kdna", onError: invalid });
  let descriptor;
  try {
    const before = fs.lstatSync(canonicalPath);
    if (!before.isFile() || before.isSymbolicLink() || before.size > 64 * 1024 * 1024 || !sameCanonicalPath(fs.realpathSync(canonicalPath), canonicalPath)) {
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
    fs.writeFileSync(destinationPath, bytes, { flag: "wx", mode: 0o600 });
    return {
      name: path.basename(selectedPath),
      canonicalPath,
      digest: "sha256:" + createHash("sha256").update(bytes).digest("hex"),
    };
  } catch (error) {
    if (error instanceof AdapterError) throw error;
    throw invalid();
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
  }
}

// Only the local operator/trusted launcher supplies argv, never MCP input.
export function bindOperatorInput(argv) {
  const selected = [];
  let allowed = false, sharedCredential;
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
    } else if (["--password-file", "--password-fd", "--asset-password-file", "--asset-password-fd"].includes(flag)) {
      const forAsset = flag.startsWith("--asset-"), asset = selected.at(-1);
      if (forAsset ? !asset || asset.credential : sharedCredential) throw invalidArguments();
      if (typeof value !== "string" || value.length === 0) throw invalidArguments();
      const fd = flag.endsWith("-fd") ? Number(value) : null;
      if (fd !== null && (!/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(fd) || fd < 3)) throw invalidArguments();
      const credential = fd === null ? { path: value } : { fd };
      if (forAsset) asset.credential = credential;
      else sharedCredential = credential;
      i++;
    } else {
      throw invalidArguments();
    }
  }
  if (allowed && selected.length === 0) throw new AdapterError("MCP_ARGUMENT_INVALID", "An operator-selected file is required.");
  const boundCredentials = selected.filter(asset => asset.credential);
  if (sharedCredential) {
    if (selected.length !== 1 || boundCredentials.length !== 0) throw invalidArguments();
    selected[0].credential = sharedCredential;
  }
  if (!allowed && (sharedCredential || boundCredentials.length)) throw invalidArguments();
  const descriptors = selected.map(asset => asset.credential?.fd).filter(fd => fd !== undefined);
  if (new Set(descriptors).size !== descriptors.length) throw invalidArguments();

  const passwordCopies = new Set();
  let directory = null, identity = null, closed = false;
  const binding = {
    state: "unbound", file: null, passwordFile: null, name: null, digest: null, assets: [],
    assertReadable() {
      if (closed) throw new AdapterError("MCP_BINDING_CANCELLED", "This process binding is closed. The operator must start a new process to select again.");
      if (this.assets.length === 0) throw new AdapterError("MCP_BINDING_REQUIRED", "The local operator must select at least one file and permit local read before starting this process.");
    },
    close() {
      closed = true; this.state = "cancelled"; this.file = null;
      for (const entry of this.assets) { entry.file = null; entry.passwordFile = null; }
      this.assets = [];
      this.passwordFile = null;
      if (directory !== null) {
        const current = fs.lstatSync(directory);
        if (!current.isDirectory() || current.isSymbolicLink() || current.dev !== identity.dev || current.ino !== identity.ino) throw new AdapterError("MCP_CLEANUP_FAILED", "The private binding directory changed.");
        for (const passwordCopy of passwordCopies) {
          try {
            const stat = fs.lstatSync(passwordCopy);
            if (stat.isFile() && !stat.isSymbolicLink()) fs.writeFileSync(passwordCopy, Buffer.alloc(stat.size, 0));
          } catch { /* removed with the private directory */ }
        }
        fs.rmSync(directory, { recursive: true }); directory = null;
        passwordCopies.clear();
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
      let passwordCopy = null;
      if (credential) {
        const passphrase = credential.fd === undefined ? readPasswordFile(credential.path) : readPasswordFd(credential.fd);
        try {
          passwordCopy = path.join(directory, `passphrase-${index}`);
          passwordCopies.add(passwordCopy);
          fs.writeFileSync(passwordCopy, passphrase, { flag: "wx", mode: 0o600 });
        } finally {
          passphrase.fill(0);
        }
      }
      const assetBinding = {
        index,
        file: copy,
        passwordFile: passwordCopy,
        name: copied.name,
        digest: copied.digest,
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
      binding.name = boundAssets[0].name;
      binding.digest = boundAssets[0].digest;
    } else {
      binding.file = null;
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
