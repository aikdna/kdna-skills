import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { AdapterError } from "./operator-binding.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Minimum compatible versions within the same minor line (blocks downgrades and
// major/minor drift while allowing patch updates without single-commit SHA lockstep).
export const MIN_RUNTIME_VERSIONS = Object.freeze({
  cli: "0.47.7",
  core: "0.37.16",
  read: "0.13.10",
  container: "0.6.0",
  read_contract: "kdna.read/0.7.0-candidate",
});

const SEMVER_STABLE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;

export function isCompatibleSameMinor(actual, minimum) {
  if (typeof actual !== "string" || typeof minimum !== "string") return false;
  const a = SEMVER_STABLE.exec(actual);
  const m = SEMVER_STABLE.exec(minimum);
  if (!a || !m) return false;
  return Number(a[1]) === Number(m[1]) && Number(a[2]) === Number(m[2]) && Number(a[3]) >= Number(m[3]);
}

function runtimeError(message) {
  return new AdapterError("MCP_RUNTIME_INVALID", message);
}

function assertRealPackageFile(filePath, message) {
  let stat;
  try { stat = fs.lstatSync(filePath); }
  catch { throw runtimeError(message); }
  if (!stat.isFile() || stat.isSymbolicLink()) throw runtimeError(message);
  let real;
  try { real = fs.realpathSync(filePath); }
  catch { throw runtimeError(message); }
  if (real !== filePath) throw runtimeError(message);
  return real;
}

function assertRealPackageDir(directory, message) {
  let stat;
  try { stat = fs.lstatSync(directory); }
  catch { throw runtimeError(message); }
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw runtimeError(message);
  let real;
  try { real = fs.realpathSync(directory); }
  catch { throw runtimeError(message); }
  if (real !== directory) throw runtimeError(message);
  return real;
}

function readJsonStrict(filePath, message) {
  try { return JSON.parse(fs.readFileSync(filePath, "utf8")); }
  catch { throw runtimeError(message); }
}

function resolveCliPackage(realRoot) {
  const roots = [path.join(realRoot, "node_modules")];
  if (path.basename(path.dirname(realRoot)) === "@aikdna" && path.basename(path.dirname(path.dirname(realRoot))) === "node_modules") {
    roots.push(path.dirname(path.dirname(realRoot)));
  }
  for (const base of roots) {
    const directory = path.join(base, "@aikdna", "kdna-cli");
    const pkgPath = path.join(directory, "package.json");
    if (!fs.existsSync(pkgPath)) continue;
    assertRealPackageDir(directory, "The local KDNA CLI installation is unavailable or symlinked.");
    assertRealPackageFile(pkgPath, "The local KDNA CLI manifest is unavailable or symlinked.");
    const value = readJsonStrict(pkgPath, "The local KDNA CLI manifest is invalid.");
    if (value.name !== "@aikdna/kdna-cli" || !isCompatibleSameMinor(value.version, MIN_RUNTIME_VERSIONS.cli)) {
      throw runtimeError("The local KDNA CLI installation does not meet the minimum compatible runtime version.");
    }
    return { directory, base, pkgPath, value, searchRoots: roots };
  }
  throw runtimeError("The local CLI/Core/Read installation is unavailable.");
}

function resolveFromCli(cli, pkgName, minVersion) {
  const cliRequire = createRequire(cli.pkgPath);
  let resolvedPkgPath;
  try { resolvedPkgPath = cliRequire.resolve(pkgName + "/package.json"); }
  catch { throw runtimeError("The local CLI runtime dependency " + pkgName + " is unavailable."); }
  let realPkgPath;
  try { realPkgPath = fs.realpathSync(resolvedPkgPath); }
  catch { throw runtimeError("The local CLI runtime dependency " + pkgName + " cannot be resolved."); }
  if (realPkgPath !== resolvedPkgPath) {
    throw runtimeError("The local CLI runtime dependency " + pkgName + " resolves through an untrusted symlink.");
  }
  const directory = path.dirname(realPkgPath);
  assertRealPackageDir(directory, "The local CLI runtime dependency " + pkgName + " directory is untrusted.");
  assertRealPackageFile(realPkgPath, "The local CLI runtime dependency " + pkgName + " manifest is untrusted.");
  const allowedBases = new Set([
    path.join(cli.directory, "node_modules"),
    cli.base,
    ...cli.searchRoots,
  ]);
  const parts = pkgName.split("/");
  const insideAllowedBase = [...allowedBases].some(base => directory === path.join(base, ...parts));
  if (!insideAllowedBase) {
    throw runtimeError("The local CLI runtime dependency " + pkgName + " resolved outside the trusted installation tree.");
  }
  const value = readJsonStrict(realPkgPath, "The local CLI runtime dependency " + pkgName + " manifest is invalid.");
  if (value.name !== pkgName || !isCompatibleSameMinor(value.version, minVersion)) {
    throw runtimeError("The local CLI runtime dependency " + pkgName + " does not meet the minimum compatible runtime version.");
  }
  return { directory, pkgPath: realPkgPath, value };
}

export function resolveNativeRuntime(mcpRoot = root) {
  let realRoot;
  try { realRoot = fs.realpathSync(mcpRoot); }
  catch { throw runtimeError("The MCP package root cannot be resolved."); }
  const pkgInfo = readJsonStrict(path.join(realRoot, "package.json"), "The MCP package manifest is invalid.");
  if (
    !isCompatibleSameMinor(pkgInfo.kdna_runtime?.cli, MIN_RUNTIME_VERSIONS.cli) ||
    !isCompatibleSameMinor(pkgInfo.kdna_runtime?.core, MIN_RUNTIME_VERSIONS.core) ||
    !isCompatibleSameMinor(pkgInfo.kdna_runtime?.read, MIN_RUNTIME_VERSIONS.read) ||
    pkgInfo.kdna_runtime?.read_contract !== MIN_RUNTIME_VERSIONS.read_contract
  ) {
    throw runtimeError("The MCP manifest runtime declaration is invalid.");
  }
  const cli = resolveCliPackage(realRoot);
  // Resolve Core and Read strictly through CLI's own module resolution graph so
  // global co-installs (npm 11 isolated global trees) never trip over separate
  // copies while still blocking real diamond Core splits and untrusted symlinks.
  const core = resolveFromCli(cli, "@aikdna/kdna-core", MIN_RUNTIME_VERSIONS.core);
  const read = resolveFromCli(cli, "@aikdna/kdna-read", MIN_RUNTIME_VERSIONS.read);

  let coreSeenByRead;
  try { coreSeenByRead = createRequire(read.pkgPath).resolve("@aikdna/kdna-core/package.json"); }
  catch { throw runtimeError("The local Read package cannot resolve @aikdna/kdna-core."); }
  let realCoreSeenByRead;
  try { realCoreSeenByRead = fs.realpathSync(coreSeenByRead); }
  catch { throw runtimeError("The local Read package Core resolution cannot be verified."); }
  if (realCoreSeenByRead !== core.pkgPath) {
    throw runtimeError("The native runtime contains a shadow Core dependency between CLI and Read.");
  }

  const bindingPath = path.join(cli.directory, "public-contract-binding.json");
  assertRealPackageFile(bindingPath, "The CLI public contract binding is unavailable or symlinked.");
  const binding = readJsonStrict(bindingPath, "The CLI public contract binding is invalid.");

  const cliEntry = path.resolve(cli.directory, cli.value.bin?.kdna || "");
  if (!cliEntry.startsWith(cli.directory + path.sep)) {
    throw runtimeError("The CLI entry point escapes the CLI package directory.");
  }
  assertRealPackageFile(cliEntry, "The CLI entry point is unavailable or symlinked.");

  if (
    binding.implementation?.name !== "@aikdna/kdna-cli" ||
    binding.implementation?.version !== cli.value.version ||
    binding.tuple?.container !== MIN_RUNTIME_VERSIONS.container ||
    binding.tuple?.read !== MIN_RUNTIME_VERSIONS.read_contract ||
    binding.accepted_core?.version !== core.value.version ||
    binding.accepted_read?.version !== read.value.version
  ) {
    throw runtimeError("The native runtime contract binding is incompatible with the installed CLI/Core/Read.");
  }

  return { packageInfo: pkgInfo, cli, core, read, cliEntry, publicBinding: binding };
}

export const resolvedRuntime = resolveNativeRuntime(root);
export const packageInfo = resolvedRuntime.packageInfo;
export const publicBinding = resolvedRuntime.publicBinding;
const cliEntry = resolvedRuntime.cliEntry;

const ALLOWED_CHILD_ENV_KEYS = new Set([
  "HOME",
  "TMPDIR",
  "XDG_CACHE_HOME",
  "PATH",
  "LANG",
  "LC_ALL",
  "NODE_DISABLE_COMPILE_CACHE",
  // Windows child-process essentials (matched case-insensitively because Windows exposes `Path`, `SystemRoot`, `ComSpec`, etc.)
  "SYSTEMROOT",
  "WINDIR",
  "COMSPEC",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "TEMP",
  "TMP",
  "APPDATA",
  "LOCALAPPDATA",
  "PATHEXT",
]);
export function buildChildEnv(sourceEnv = process.env) {
  const out = {};
  for (const [key, value] of Object.entries(sourceEnv || {})) {
    if (value !== undefined && ALLOWED_CHILD_ENV_KEYS.has(key.toUpperCase())) {
      out[key] = value;
    }
  }
  return out;
}
const childEnv = buildChildEnv(process.env);
const unavailable = () => new AdapterError("MCP_CLI_UNAVAILABLE", "The official local CLI session did not complete. Start a new operator-bound process.");
const cancelled = () => new AdapterError("MCP_READ_CANCELLED", "Local read presentation was cancelled; this process binding is closed.");

function prepareChildPassword(binding, { side = "shared", nextFd = 3 } = {}) {
  const args = [];
  const extraEnv = {};
  const extraPipes = [];
  const prefix = side === "left" ? "--left-password-" : side === "right" ? "--right-password-" : "--password-";
  const slotFlag = side === "left" ? "--left-slot-index" : side === "right" ? "--right-slot-index" : "--slot-index";
  const pw = typeof binding?.getPassphrase === "function" ? binding.getPassphrase() : null;
  if (pw && pw.length > 0) {
    if (process.platform === "win32") {
      const envKey = side === "left" ? "KDNA_MCP_LEFT_PW" : side === "right" ? "KDNA_MCP_RIGHT_PW" : "KDNA_MCP_PW";
      args.push(`${prefix}env`, envKey);
      extraEnv[envKey] = pw.toString("utf8");
      pw.fill(0);
    } else {
      args.push(`${prefix}fd`, String(nextFd));
      extraPipes.push({ fd: nextFd, bytes: pw });
    }
    if (Number.isSafeInteger(binding.slotIndex)) {
      args.push(slotFlag, String(binding.slotIndex));
    }
  } else if (binding?.passwordFile) {
    args.push(`${prefix}file`, binding.passwordFile);
    if (Number.isSafeInteger(binding.slotIndex)) {
      args.push(slotFlag, String(binding.slotIndex));
    }
  }
  return { args, extraEnv, extraPipes, nextFd: nextFd + extraPipes.length };
}

function feedPasswordPipes(child, extraPipes) {
  for (const pipeSpec of extraPipes) {
    const stream = child.stdio?.[pipeSpec.fd];
    const bytes = pipeSpec.bytes;
    let zeroed = false;
    const zeroOnce = () => {
      if (zeroed) return;
      zeroed = true;
      bytes.fill(0);
    };
    if (!stream) {
      zeroOnce();
      continue;
    }
    stream.once("error", zeroOnce);
    stream.once("close", zeroOnce);
    try {
      stream.end(bytes, zeroOnce);
    } catch {
      zeroOnce();
    }
  }
}

export class ReadSession {
  constructor(binding) {
    this.binding = binding;
    this.child = null;
    this.pending = null;
    this.queue = [];
    this.closing = null;
    this.stopped = false;
  }
  start() {
    this.binding.assertReadable();
    if (this.stopped) throw unavailable();
    if (this.child) return;
    // The session keeps the raw library envelope: the complete official
    // result with the reduction machinery intact, so this adapter's own
    // projection can fold members and name their issued handles, and its
    // machinery (handle scope, exact audit records, task presentation) reads
    // the same envelope fields. What the model receives is projected later,
    // per request, from the same official projection the CLI uses.
    const pwConfig = prepareChildPassword(this.binding, { side: "shared", nextFd: 3 });
    const sessionArgs = [cliEntry, "read", this.binding.file, "--session", "--allow-read", "--view", "raw", ...pwConfig.args];
    const stdio = ["pipe", "pipe", "pipe", ...pwConfig.extraPipes.map(() => "pipe")];
    const env = Object.keys(pwConfig.extraEnv).length > 0 ? { ...childEnv, ...pwConfig.extraEnv } : childEnv;
    const child = spawn(process.execPath, sessionArgs, { env, stdio, shell: false });
    feedPasswordPipes(child, pwConfig.extraPipes);
    this.child = child; this.buffer = Buffer.alloc(0); this.stderrBytes = 0;
    this.exited = new Promise(resolve => child.once("close", (code, signal) => { this.stopped = true; this.rejectAll(unavailable()); resolve({ code, signal }); }));
    child.on("error", () => { this.rejectAll(unavailable()); void this.close(false); });
    child.stdin.on("error", () => { this.rejectAll(unavailable()); void this.close(false); });
    child.stderr.on("data", chunk => { this.stderrBytes += chunk.length; if (this.stderrBytes > 65536) { this.rejectAll(unavailable()); void this.close(false); } });
    child.stdout.on("data", chunk => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      if (this.buffer.length > 8 * 1024 * 1024) { this.rejectAll(unavailable()); void this.close(false); return; }
      let newline;
      while ((newline = this.buffer.indexOf(10)) !== -1) {
        const bytes = this.buffer.subarray(0, newline); this.buffer = this.buffer.subarray(newline + 1);
        const pending = this.pending;
        if (!pending) { void this.close(false); return; }
        this.pending = null;
        pending.cleanup();
        try { pending.resolve(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))); }
        catch { pending.reject(unavailable()); this.rejectQueue(unavailable()); void this.close(false); return; }
        this.pump();
      }
    });
  }
  rejectQueue(error) {
    while (this.queue.length > 0) {
      const queued = this.queue.shift();
      queued.cleanup();
      queued.reject(error);
    }
  }
  rejectPending(error) {
    if (!this.pending) return;
    const pending = this.pending;
    this.pending = null;
    pending.cleanup();
    pending.reject(error);
  }
  rejectAll(error) {
    this.rejectPending(error);
    this.rejectQueue(error);
  }
  pump() {
    if (this.pending || this.stopped) return;
    while (this.queue.length > 0) {
      const next = this.queue.shift();
      if (next.signal?.aborted) {
        next.cleanup();
        next.reject(cancelled());
        continue;
      }
      this.pending = next;
      next.timer = setTimeout(() => {
        if (this.pending === next) {
          this.rejectAll(new AdapterError("MCP_READ_TIMEOUT", "The bounded local CLI read timed out."));
          void this.close(false);
        }
      }, 30000);
      this.child.stdin.write(JSON.stringify(next.value) + "\n", error => {
        if (error && this.pending === next) {
          this.rejectAll(unavailable());
          void this.close(false);
        }
      });
      return;
    }
  }
  request(value, signal = null) {
    this.start();
    if (signal?.aborted) return Promise.reject(cancelled());
    return new Promise((resolve, reject) => {
      let timer = null;
      const onAbort = () => {
        const idx = this.queue.indexOf(entry);
        if (idx !== -1) {
          this.queue.splice(idx, 1);
          entry.cleanup();
          reject(cancelled());
        } else if (this.pending === entry) {
          this.rejectAll(cancelled());
          void this.close(false);
        }
      };
      const entry = {
        value,
        resolve,
        reject,
        signal,
        set timer(t) { timer = t; },
        get timer() { return timer; },
        cleanup() {
          if (timer) { clearTimeout(timer); timer = null; }
          if (signal) signal.removeEventListener("abort", onAbort);
        },
      };
      if (signal) signal.addEventListener("abort", onAbort, { once: true });
      this.queue.push(entry);
      this.pump();
    });
  }
  async close(graceful = true) {
    if (this.closing) return this.closing;
    this.stopped = true;
    this.closing = (async () => {
      this.rejectAll(cancelled());
      if (!this.child) return;
      if (graceful) this.child.stdin.end(); else this.child.kill("SIGTERM");
      const timer = setTimeout(() => this.child.kill("SIGKILL"), 1000);
      try { return await this.exited; } finally { clearTimeout(timer); }
    })();
    return this.closing;
  }
}

export function loadCliSidecars() {
  try {
    const cliRequire = createRequire(resolvedRuntime.cli.pkgPath);
    const mod = cliRequire("./src/sidecars.js");
    if (
      typeof mod.validateProposalEnvelope === "function" &&
      typeof mod.validateAttributionTrace === "function" &&
      typeof mod.compileProposalsFromAttribution === "function" &&
      typeof mod.bumpPatchSemver === "function"
    ) {
      return mod;
    }
    return null;
  } catch {
    return null;
  }
}

export function loadCliPasswordSources() {
  try {
    const cliRequire = createRequire(resolvedRuntime.cli.pkgPath);
    const mod = cliRequire("./src/password-sources.js");
    if (
      typeof mod.parseKeychainSpec === "function" &&
      typeof mod.parsePasswordCommand === "function" &&
      typeof mod.resolvePasswordKeychain === "function" &&
      typeof mod.resolvePasswordCmd === "function"
    ) {
      return mod;
    }
    return null;
  } catch {
    return null;
  }
}

export function diffBoundFiles(leftBinding, rightBinding, { format = "json", verbose = false } = {}, signal = null) {
  leftBinding.assertReadable();
  rightBinding.assertReadable();
  return new Promise((resolve, reject) => {
    const leftPw = prepareChildPassword(leftBinding, { side: "left", nextFd: 3 });
    const rightPw = prepareChildPassword(rightBinding, { side: "right", nextFd: leftPw.nextFd });
    const allPipes = [...leftPw.extraPipes, ...rightPw.extraPipes];
    const diffArgs = [
      cliEntry,
      "diff",
      leftBinding.file,
      rightBinding.file,
      "--format",
      format,
      ...(verbose ? ["--verbose"] : []),
      ...leftPw.args,
      ...rightPw.args,
    ];
    const stdio = ["ignore", "pipe", "pipe", ...allPipes.map(() => "pipe")];
    const extraEnv = { ...leftPw.extraEnv, ...rightPw.extraEnv };
    const env = Object.keys(extraEnv).length > 0 ? { ...childEnv, ...extraEnv } : childEnv;
    const child = spawn(process.execPath, diffArgs, { env, stdio, shell: false });
    feedPasswordPipes(child, allPipes);
    let output = Buffer.alloc(0), errorBytes = 0, failure, killTimer;
    const stop = error => { failure ??= error; child.kill("SIGTERM"); killTimer ??= setTimeout(() => child.kill("SIGKILL"), 1000); };
    const aborted = () => stop(cancelled());
    if (signal) signal.addEventListener("abort", aborted, { once: true });
    const timer = setTimeout(() => stop(new AdapterError("MCP_READ_TIMEOUT", "The bounded local CLI diff timed out.")), 30000);
    child.on("error", () => { failure ??= unavailable(); });
    child.stdout.on("data", chunk => { output = Buffer.concat([output, chunk]); if (output.length > 8 * 1024 * 1024) stop(unavailable()); });
    child.stderr.on("data", chunk => { errorBytes += chunk.length; if (errorBytes > 65536) stop(unavailable()); });
    child.once("close", code => {
      clearTimeout(timer); clearTimeout(killTimer);
      if (signal) signal.removeEventListener("abort", aborted);
      if (failure) { reject(failure); return; }
      if (code !== 0 && code !== 1) { reject(unavailable()); return; }
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(output);
        if (format === "human") {
          resolve({ ok: code === 0, format: "human", text });
        } else {
          resolve({ ok: code === 0, format: "json", result: JSON.parse(text) });
        }
      } catch {
        reject(unavailable());
      }
    });
    if (signal?.aborted) aborted();
  });
}

export function inspectBoundFile(binding, signal) {
  binding.assertReadable();
  return new Promise((resolve, reject) => {
    const pwConfig = prepareChildPassword(binding, { side: "shared", nextFd: 3 });
    const inspectArgs = [cliEntry, "inspect", binding.file, ...pwConfig.args];
    const stdio = ["ignore", "pipe", "pipe", ...pwConfig.extraPipes.map(() => "pipe")];
    const env = Object.keys(pwConfig.extraEnv).length > 0 ? { ...childEnv, ...pwConfig.extraEnv } : childEnv;
    const child = spawn(process.execPath, inspectArgs, { env, stdio, shell: false });
    feedPasswordPipes(child, pwConfig.extraPipes);
    let output = Buffer.alloc(0), errorBytes = 0, failure, killTimer;
    const stop = error => { failure ??= error; child.kill("SIGTERM"); killTimer ??= setTimeout(() => child.kill("SIGKILL"), 1000); };
    const aborted = () => stop(cancelled());
    if (signal) signal.addEventListener("abort", aborted, { once: true });
    const timer = setTimeout(() => stop(unavailable()), 30000);
    child.on("error", () => { failure ??= unavailable(); });
    child.stdout.on("data", chunk => { output = Buffer.concat([output, chunk]); if (output.length > 8 * 1024 * 1024) stop(unavailable()); });
    child.stderr.on("data", chunk => { errorBytes += chunk.length; if (errorBytes > 65536) stop(unavailable()); });
    child.once("close", code => {
      clearTimeout(timer); clearTimeout(killTimer);
      if (signal) signal.removeEventListener("abort", aborted);
      if (failure) { reject(failure); return; }
      if (code !== 0 && code !== 1) { reject(unavailable()); return; }
      try { resolve(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(output))); } catch { reject(unavailable()); }
    });
    if (signal?.aborted) aborted();
  });
}
