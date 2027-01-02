import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { AdapterError } from "./operator-binding.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Minimum compatible versions within the same major line (allows forward
// patch and minor upgrades while relying on container/read_contract tuple
// checks for breaking-contract gating and blocking downgrades/major jumps).
export const MIN_RUNTIME_VERSIONS = Object.freeze({
  cli: "0.50.0",
  core: "0.39.3",
  read: "0.16.0",
  container: "0.6.0",
  read_contract: "kdna.read/0.7.0-candidate",
});

const SEMVER_STABLE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;

export function isCompatibleSameMinor(actual, minimum) {
  if (typeof actual !== "string" || typeof minimum !== "string") return false;
  const a = SEMVER_STABLE.exec(actual);
  const m = SEMVER_STABLE.exec(minimum);
  if (!a || !m) return false;
  const aMaj = Number(a[1]), aMin = Number(a[2]), aPat = Number(a[3]);
  const mMaj = Number(m[1]), mMin = Number(m[2]), mPat = Number(m[3]);
  return aMaj === mMaj && (aMin > mMin || (aMin === mMin && aPat >= mPat));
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
export const MAX_CLI_STDOUT_BYTES = 25 * 1024 * 1024;
const cliEntry = resolvedRuntime.cliEntry;

function loadReadWeakMapHelpers() {
  try {
    const readRequire = createRequire(resolvedRuntime.read.pkgPath);
    const util = readRequire("./src/util.js");
    if (
      typeof util.setCatalogRoutingHints === "function" &&
      typeof util.setCatalogOrientation === "function"
    ) {
      return {
        setCatalogRoutingHints: util.setCatalogRoutingHints,
        setCatalogOrientation: util.setCatalogOrientation,
        setAssetOverviewMetadata: typeof util.setAssetOverviewMetadata === "function"
          ? util.setAssetOverviewMetadata
          : null,
        extractCatalogRoutingHints: typeof util.extractCatalogRoutingHints === "function"
          ? util.extractCatalogRoutingHints
          : null,
        extractAssetOrientationFields: typeof util.extractAssetOrientationFields === "function"
          ? util.extractAssetOrientationFields
          : null,
        extractAssetOverviewMetadata: typeof util.extractAssetOverviewMetadata === "function"
          ? util.extractAssetOverviewMetadata
          : null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

const readWeakMaps = loadReadWeakMapHelpers();

export function extractSidecarFromSessionPayloads({ overviewPayload = null, exactEnvelope = null, catalogEnvelope = null } = {}, util = readWeakMaps) {
  if (!util || typeof util.extractCatalogRoutingHints !== "function") return null;

  const orientation = {};
  if (overviewPayload && typeof overviewPayload === "object" && !Array.isArray(overviewPayload)) {
    if (overviewPayload.asset && typeof overviewPayload.asset === "object" && !Array.isArray(overviewPayload.asset)) {
      for (const key of ORIENTATION_ASSET_KEYS) {
        if (overviewPayload.asset[key] !== undefined && overviewPayload.asset[key] !== null) {
          orientation[key] = structuredClone(overviewPayload.asset[key]);
        }
      }
    }
    if (Array.isArray(overviewPayload.value_order) && overviewPayload.value_order.length > 0) {
      const order = overviewPayload.value_order.filter(nonEmptyText);
      if (order.length > 0) orientation.value_order = order;
    }
  }

  let overviewMeta = null;
  if (overviewPayload && typeof overviewPayload === "object" && !Array.isArray(overviewPayload)) {
    const meta = {};
    if (Object.keys(orientation).length > 0) meta.orientation = orientation;
    for (const key of [
      "highest_question",
      "sections",
      "worldview",
      "value_order",
      "boundaries",
      "misuse",
      "conflicts",
      "revisions",
      "shared_declarations",
      "sources",
      "examples",
    ]) {
      if (overviewPayload[key] !== undefined && overviewPayload[key] !== null) {
        meta[key] = structuredClone(overviewPayload[key]);
      }
    }
    if (Object.keys(meta).length > 0) overviewMeta = Object.freeze(meta);
  }

  let routingHints = null;
  const exactContent = exactEnvelope?.content;
  if (exactContent && typeof exactContent === "object" && !Array.isArray(exactContent)) {
    const nodeMap = new Map();
    const rawPool = [
      ...(Array.isArray(exactContent.declarations) ? exactContent.declarations : []),
      ...(Array.isArray(exactContent.closure) ? exactContent.closure : []),
    ];
    for (const node of rawPool) {
      if (!node || typeof node !== "object") continue;
      const key = typeof node.id === "string" && node.id.length > 0 ? node.id : Symbol();
      if (!nodeMap.has(key)) nodeMap.set(key, node);
    }
    const nodes = [...nodeMap.values()];
    const assetDecl = nodes.find(n => n?.role === "asset_declaration") ?? null;
    const relationships = Array.isArray(exactContent.relationships) ? exactContent.relationships : [];
    const catalogRows = Array.isArray(catalogEnvelope?.content?.catalog)
      ? catalogEnvelope.content.catalog
      : (Array.isArray(exactContent.catalog) ? exactContent.catalog : []);
    const sections = Array.isArray(overviewPayload?.sections) ? overviewPayload.sections : undefined;
    const extractedHints = util.extractCatalogRoutingHints({
      ir: { nodes, relationships, catalog: catalogRows },
      assetDecl,
      relationships,
      ...(sections ? { sections } : {}),
      catalog: catalogRows,
    });
    if (Object.keys(extractedHints).length > 0) routingHints = Object.freeze(extractedHints);
  }

  return {
    routingHints,
    orientation: Object.keys(orientation).length > 0 ? Object.freeze(orientation) : null,
    overviewMeta,
  };
}

const ORIENTATION_ASSET_KEYS = [
  "asset_uid",
  "title",
  "summary",
  "purpose",
  "scope",
  "languages",
  "creator",
  "license",
  "created_at",
  "updated_at",
  "history",
];

const nonEmptyText = value => typeof value === "string" && value.length > 0;

export function extractSidecarFromCompactCatalog(compact) {
  if (!compact || typeof compact !== "object" || Array.isArray(compact)) return null;
  if (typeof compact.compact !== "string" || !Array.isArray(compact.catalog)) return null;

  const sectionById = new Map();
  if (Array.isArray(compact.sections)) {
    for (let i = 0; i < compact.sections.length; i++) {
      const sec = compact.sections[i];
      const label = nonEmptyText(sec?.number)
        ? sec.number
        : (nonEmptyText(sec?.id) ? sec.id : String(i + 1));
      for (const jid of sec?.judgment_ids ?? []) {
        if (nonEmptyText(jid) && !sectionById.has(jid)) sectionById.set(jid, label);
      }
    }
  }

  const allHaveBoundary = compact.catalog_routing_summary?.all_have_boundary === true;
  const routingHints = {};
  for (const row of compact.catalog) {
    const jid = row?.judgment_id;
    if (!nonEmptyText(jid)) continue;
    const entry = {};
    if (nonEmptyText(row.when)) entry.when = row.when;
    const section = nonEmptyText(row.section) ? row.section : sectionById.get(jid);
    if (nonEmptyText(section)) entry.section = section;
    if (row.has_conflict === true) entry.has_conflict = true;
    if (row.has_qualify === true) entry.has_qualify = true;
    if (row.has_boundary === true || allHaveBoundary) entry.has_boundary = true;
    if (row.has_exception === true) entry.has_exception = true;
    if (row.has_calibration === true) entry.has_calibration = true;
    if (Object.keys(entry).length > 0) routingHints[jid] = Object.freeze(entry);
  }

  const orientation = {};
  if (compact.asset && typeof compact.asset === "object" && !Array.isArray(compact.asset)) {
    for (const key of ORIENTATION_ASSET_KEYS) {
      if (compact.asset[key] !== undefined && compact.asset[key] !== null) {
        orientation[key] = structuredClone(compact.asset[key]);
      }
    }
  }
  if (Array.isArray(compact.value_order) && compact.value_order.length > 0) {
    const order = compact.value_order.filter(nonEmptyText);
    if (order.length > 0) orientation.value_order = order;
  }

  return {
    routingHints: Object.keys(routingHints).length > 0 ? Object.freeze(routingHints) : null,
    orientation: Object.keys(orientation).length > 0 ? Object.freeze(orientation) : null,
  };
}

export function createStdoutLineFraming({ maxBytes = MAX_CLI_STDOUT_BYTES, onLine, onOverflow }) {
  let chunks = [];
  let bufferedBytes = 0;
  let closed = false;
  return {
    push(chunk) {
      if (closed) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      let offset = 0;
      while (offset < buf.length) {
        const nl = buf.indexOf(10, offset);
        if (nl === -1) {
          const tail = offset === 0 ? buf : buf.subarray(offset);
          bufferedBytes += tail.length;
          if (bufferedBytes > maxBytes) {
            chunks = [];
            bufferedBytes = 0;
            closed = true;
            onOverflow();
            return;
          }
          chunks.push(tail);
          return;
        }
        const part = buf.subarray(offset, nl);
        const lineBytes = bufferedBytes + part.length;
        if (lineBytes > maxBytes) {
          chunks = [];
          bufferedBytes = 0;
          closed = true;
          onOverflow();
          return;
        }
        const line = chunks.length === 0 ? part : Buffer.concat([...chunks, part], lineBytes);
        chunks = [];
        bufferedBytes = 0;
        offset = nl + 1;
        if (onLine(line) === false) {
          closed = true;
          return;
        }
      }
    },
    reset() {
      chunks = [];
      bufferedBytes = 0;
      closed = true;
    },
  };
}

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

function awaitWithSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(cancelled());
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(cancelled());
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      value => { signal.removeEventListener("abort", onAbort); resolve(value); },
      err => { signal.removeEventListener("abort", onAbort); reject(err); },
    );
  });
}

function fetchCatalogSidecar(binding, signal, sidecarChildren, sidecarExits) {
  binding.assertReadable();
  if (signal?.aborted) return Promise.reject(cancelled());
  return new Promise((resolve, reject) => {
    const pwConfig = prepareChildPassword(binding, { side: "shared", nextFd: 3 });
    const args = [
      cliEntry,
      "read",
      binding.file,
      "--mode",
      "catalog",
      "--allow-read",
      "--view",
      "body",
      "--compact",
      "--budget",
      String(MAX_CLI_STDOUT_BYTES),
      ...pwConfig.args,
    ];
    const stdio = ["ignore", "pipe", "pipe", ...pwConfig.extraPipes.map(() => "pipe")];
    const env = Object.keys(pwConfig.extraEnv).length > 0 ? { ...childEnv, ...pwConfig.extraEnv } : childEnv;
    const child = spawn(process.execPath, args, { env, stdio, shell: false });
    feedPasswordPipes(child, pwConfig.extraPipes);
    sidecarChildren.add(child);
    let resolveExit;
    const exitDone = new Promise(r => { resolveExit = r; });
    sidecarExits.add(exitDone);
    const chunks = [];
    let outputBytes = 0, errorBytes = 0, failure, killTimer;
    const stop = error => {
      failure ??= error;
      try { child.kill("SIGTERM"); } catch { /* ignore */ }
      killTimer ??= setTimeout(() => { try { child.kill("SIGKILL"); } catch { /* ignore */ } }, 1000);
    };
    const aborted = () => stop(cancelled());
    if (signal) signal.addEventListener("abort", aborted, { once: true });
    const timer = setTimeout(() => stop(new AdapterError("MCP_READ_TIMEOUT", "The bounded local CLI catalog metadata read timed out.")), 30000);
    child.on("error", () => { failure ??= unavailable(); });
    child.stdout.on("data", chunk => {
      outputBytes += chunk.length;
      if (outputBytes > MAX_CLI_STDOUT_BYTES) { stop(unavailable()); return; }
      chunks.push(chunk);
    });
    child.stderr.on("data", chunk => { errorBytes += chunk.length; if (errorBytes > 65536) stop(unavailable()); });
    child.once("close", code => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      sidecarChildren.delete(child);
      sidecarExits.delete(exitDone);
      resolveExit();
      if (signal) signal.removeEventListener("abort", aborted);
      if (failure) {
        if (failure instanceof AdapterError && failure.code === "MCP_READ_CANCELLED") {
          reject(failure);
          return;
        }
        resolve(null);
        return;
      }
      if (code !== 0) { resolve(null); return; }
      try {
        const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, outputBytes)));
        resolve(extractSidecarFromCompactCatalog(parsed));
      } catch {
        resolve(null);
      }
    });
    if (signal?.aborted) aborted();
  });
}

export class ReadSession {
  constructor(binding) {
    this.binding = binding;
    this.child = null;
    this.pending = null;
    this.queue = [];
    this.closing = null;
    this.stopped = false;
    this.sidecarAbort = new AbortController();
    this.sidecarChildren = new Set();
    this.sidecarExits = new Set();
    this.catalogSidecar = undefined;
    this.catalogSidecarPromise = null;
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
    this.child = child; this.stderrBytes = 0;
    this.framing = createStdoutLineFraming({
      maxBytes: MAX_CLI_STDOUT_BYTES,
      onOverflow: () => {
        this.rejectAll(unavailable());
        void this.close(false);
      },
      onLine: bytes => {
        const pending = this.pending;
        if (!pending) { void this.close(false); return false; }
        this.pending = null;
        pending.cleanup();
        try { pending.resolve(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))); }
        catch { pending.reject(unavailable()); this.rejectQueue(unavailable()); void this.close(false); return false; }
        this.pump();
        return !this.stopped;
      },
    });
    this.exited = new Promise(resolve => child.once("close", (code, signal) => { this.stopped = true; this.rejectAll(unavailable()); resolve({ code, signal }); }));
    child.on("error", () => { this.rejectAll(unavailable()); void this.close(false); });
    child.stdin.on("error", () => { this.rejectAll(unavailable()); void this.close(false); });
    child.stderr.on("data", chunk => { this.stderrBytes += chunk.length; if (this.stderrBytes > 65536) { this.rejectAll(unavailable()); void this.close(false); } });
    child.stdout.on("data", chunk => this.framing.push(chunk));
  }
  async ensureCatalogSidecar(signal = null, catalogEnvelope = null) {
    if (!readWeakMaps) return null;
    if (this.stopped) throw cancelled();
    if (signal?.aborted) throw cancelled();
    if (this.catalogSidecar !== undefined) return this.catalogSidecar;
    if (!this.catalogSidecarPromise) {
      const work = (async () => {
        // Primary path: query overview + all-judgment exact_selection over the
        // ALREADY-RUNNING --session child process (zero extra process spawns,
        // zero duplicate KDF decrypts on encrypted assets) and extract all three
        // WeakMaps via @aikdna/kdna-read's own util.js.
        try {
          const overviewPayload = await this._enqueueRawRequest({
            request_id: "mcp-meta-ov:" + randomUUID(),
            tuple: publicBinding.tuple,
            budget_bytes: MAX_CLI_STDOUT_BYTES,
            mode: "overview",
          }, this.sidecarAbort.signal);
          const overviewOk = Boolean(
            overviewPayload &&
            typeof overviewPayload === "object" &&
            typeof overviewPayload.overview === "string" &&
            overviewPayload.overview.startsWith("kdna.read.overview/") &&
            ["ready", "catalog_only"].includes(overviewPayload.status),
          );
          const catalogRows = Array.isArray(catalogEnvelope?.content?.catalog)
            ? catalogEnvelope.content.catalog
            : [];
          const allIds = catalogRows.map(row => row?.judgment_id).filter(nonEmptyText);
          const assetId = catalogEnvelope?.asset?.asset_id ?? overviewPayload?.asset?.asset_id ?? null;
          const assetVersion = catalogEnvelope?.asset?.asset_version ?? overviewPayload?.asset?.asset_version ?? null;

          let exactEnvelope = null;
          let exactOk = allIds.length === 0;
          if (allIds.length > 0 && nonEmptyText(assetId) && nonEmptyText(assetVersion)) {
            const exactRes = await this._enqueueRawRequest({
              request_id: "mcp-meta-ex:" + randomUUID(),
              tuple: publicBinding.tuple,
              budget_bytes: MAX_CLI_STDOUT_BYTES,
              mode: "exact_selection",
              selection: {
                asset_id: assetId,
                asset_version: assetVersion,
                judgment_ids: allIds,
              },
              handle: null,
            }, this.sidecarAbort.signal);
            if (exactRes?.channel === "read_envelope" && exactRes.envelope?.status === "ready") {
              exactEnvelope = exactRes.envelope;
              exactOk = true;
            }
          }
          if (overviewOk && exactOk) {
            const extracted = extractSidecarFromSessionPayloads(
              { overviewPayload, exactEnvelope, catalogEnvelope },
              readWeakMaps,
            );
            if (extracted) {
              if (!this.stopped) this.catalogSidecar = extracted;
              return extracted;
            }
          }
        } catch (err) {
          if (this.stopped || (err instanceof AdapterError && err.code === "MCP_READ_CANCELLED")) {
            throw cancelled();
          }
        }
        // Fallback path (e.g. if exact_selection exceeds 8 MiB clone cap or hits unresolved external):
        // invoke one-shot official CLI --mode catalog --view body --compact.
        if (this.stopped) throw cancelled();
        const fallback = await fetchCatalogSidecar(
          this.binding,
          this.sidecarAbort.signal,
          this.sidecarChildren,
          this.sidecarExits,
        );
        if (!this.stopped) this.catalogSidecar = fallback;
        return fallback;
      })().finally(() => {
        if (this.catalogSidecarPromise === work) this.catalogSidecarPromise = null;
      });
      this.catalogSidecarPromise = work;
    }
    return await awaitWithSignal(this.catalogSidecarPromise, signal);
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
  _enqueueRawRequest(value, signal = null) {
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
  async request(value, signal = null, { hydrateCatalogHints = true } = {}) {
    const response = await this._enqueueRawRequest(value, signal);
    if (
      hydrateCatalogHints &&
      readWeakMaps &&
      value?.mode === "catalog" &&
      response?.channel === "read_envelope" &&
      response.envelope?.status === "catalog_only" &&
      response.envelope?.content &&
      typeof response.envelope.content === "object"
    ) {
      const sidecar = await this.ensureCatalogSidecar(signal, response.envelope);
      if (sidecar?.routingHints) {
        readWeakMaps.setCatalogRoutingHints(response.envelope.content, sidecar.routingHints);
      }
      if (sidecar?.orientation) {
        readWeakMaps.setCatalogOrientation(response.envelope.content, sidecar.orientation);
      }
      if (sidecar?.overviewMeta && readWeakMaps.setAssetOverviewMetadata) {
        readWeakMaps.setAssetOverviewMetadata(response.envelope.content, sidecar.overviewMeta);
      }
    } else if (
      readWeakMaps?.setAssetOverviewMetadata &&
      this.catalogSidecar?.overviewMeta &&
      value?.mode === "exact_selection" &&
      response?.channel === "read_envelope" &&
      response.envelope?.status === "ready" &&
      response.envelope?.content &&
      typeof response.envelope.content === "object"
    ) {
      readWeakMaps.setAssetOverviewMetadata(response.envelope.content, this.catalogSidecar.overviewMeta);
    }
    return response;
  }
  async close(graceful = true) {
    if (this.closing) return this.closing;
    this.stopped = true;
    this.sidecarAbort.abort();
    this.framing?.reset();
    this.closing = (async () => {
      this.rejectAll(cancelled());
      for (const sidecarChild of this.sidecarChildren) {
        try { sidecarChild.kill("SIGTERM"); } catch { /* ignore */ }
      }
      const waits = [...this.sidecarExits];
      if (this.child) {
        if (graceful) this.child.stdin.end(); else this.child.kill("SIGTERM");
        const timer = setTimeout(() => this.child.kill("SIGKILL"), 1000);
        waits.push(this.exited.finally(() => clearTimeout(timer)));
      }
      if (waits.length > 0) await Promise.allSettled(waits);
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
    const chunks = [];
    let outputBytes = 0, errorBytes = 0, failure, killTimer;
    const stop = error => { failure ??= error; child.kill("SIGTERM"); killTimer ??= setTimeout(() => child.kill("SIGKILL"), 1000); };
    const aborted = () => stop(cancelled());
    if (signal) signal.addEventListener("abort", aborted, { once: true });
    const timer = setTimeout(() => stop(new AdapterError("MCP_READ_TIMEOUT", "The bounded local CLI diff timed out.")), 30000);
    child.on("error", () => { failure ??= unavailable(); });
    child.stdout.on("data", chunk => {
      outputBytes += chunk.length;
      if (outputBytes > MAX_CLI_STDOUT_BYTES) { stop(unavailable()); return; }
      chunks.push(chunk);
    });
    child.stderr.on("data", chunk => { errorBytes += chunk.length; if (errorBytes > 65536) stop(unavailable()); });
    child.once("close", code => {
      clearTimeout(timer); clearTimeout(killTimer);
      if (signal) signal.removeEventListener("abort", aborted);
      if (failure) { reject(failure); return; }
      if (code !== 0 && code !== 1) { reject(unavailable()); return; }
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, outputBytes));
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
    const chunks = [];
    let outputBytes = 0, errorBytes = 0, failure, killTimer;
    const stop = error => { failure ??= error; child.kill("SIGTERM"); killTimer ??= setTimeout(() => child.kill("SIGKILL"), 1000); };
    const aborted = () => stop(cancelled());
    if (signal) signal.addEventListener("abort", aborted, { once: true });
    const timer = setTimeout(() => stop(unavailable()), 30000);
    child.on("error", () => { failure ??= unavailable(); });
    child.stdout.on("data", chunk => {
      outputBytes += chunk.length;
      if (outputBytes > MAX_CLI_STDOUT_BYTES) { stop(unavailable()); return; }
      chunks.push(chunk);
    });
    child.stderr.on("data", chunk => { errorBytes += chunk.length; if (errorBytes > 65536) stop(unavailable()); });
    child.once("close", code => {
      clearTimeout(timer); clearTimeout(killTimer);
      if (signal) signal.removeEventListener("abort", aborted);
      if (failure) { reject(failure); return; }
      if (code !== 0 && code !== 1) { reject(unavailable()); return; }
      try { resolve(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, outputBytes)))); } catch { reject(unavailable()); }
    });
    if (signal?.aborted) aborted();
  });
}
