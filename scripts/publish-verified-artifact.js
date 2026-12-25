#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { readCurrentReleaseBinding } = require('./current-release-binding');
const { lookupOfficialRegistry } = require('./registry-duplicate-guard');
const { evaluateRegistryResult } = require('./registry-duplicate-policy');
const { parseJsonDocument, validateEvidenceArtifact } = require('./release-evidence');

const NPM_VERSION = '11.17.0';
const NPMMIRROR_SYNC_ORIGIN = 'https://registry-direct.npmmirror.com';
const DEFAULT_NPMMIRROR_TIMEOUT_MS = 15_000;
const MAX_NPM_PACKAGE_NAME_LENGTH = 214;
const NPM_PACKAGE_SEGMENT_RE = /^[a-z0-9][a-z0-9._-]*$/;

function fail(message) { throw new Error(message); }

function isValidPackageSegment(segment) {
  return (
    typeof segment === 'string' &&
    segment.length > 0 &&
    NPM_PACKAGE_SEGMENT_RE.test(segment) &&
    !segment.includes('..') &&
    !segment.endsWith('.')
  );
}

function buildNpmmirrorSyncUrl(packageName) {
  if (
    typeof packageName !== 'string' ||
    packageName.length === 0 ||
    packageName.length > MAX_NPM_PACKAGE_NAME_LENGTH ||
    /[\s\0-\x1f\x7f?#\\:%]/.test(packageName) ||
    packageName.includes('..')
  ) {
    fail('invalid npm package name for npmmirror sync');
  }

  if (packageName.startsWith('@')) {
    const parts = packageName.split('/');
    if (parts.length !== 2) fail('invalid scoped npm package name for npmmirror sync');
    const scope = parts[0].slice(1);
    const name = parts[1];
    if (!isValidPackageSegment(scope) || !isValidPackageSegment(name)) {
      fail('invalid scoped npm package name for npmmirror sync');
    }
  } else {
    if (packageName.includes('/') || packageName.includes('@') || !isValidPackageSegment(packageName)) {
      fail('invalid npm package name for npmmirror sync');
    }
  }

  const expectedPath = `/${packageName}/sync`;
  const url = new URL(`${NPMMIRROR_SYNC_ORIGIN}${expectedPath}`);
  if (
    url.origin !== NPMMIRROR_SYNC_ORIGIN ||
    url.pathname !== expectedPath ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    fail('invalid npmmirror sync target');
  }
  return url.href;
}

function formatSyncError(error) {
  if (error?.name === 'AbortError') {
    return typeof error?.message === 'string' && error.message
      ? `AbortError: ${error.message}`
      : 'request aborted (AbortError)';
  }
  if (typeof error?.code === 'string' && error.code) {
    return typeof error?.message === 'string' && error.message
      ? `${error.code}: ${error.message}`
      : error.code;
  }
  if (typeof error?.message === 'string' && error.message) return error.message;
  return 'request failed';
}

async function triggerNpmmirrorSync({
  packageName,
  skip = false,
  dryRun = false,
  timeoutMs = DEFAULT_NPMMIRROR_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
  logger = console,
}) {
  const url = buildNpmmirrorSyncUrl(packageName);
  if (skip === true) {
    return { status: 'skipped', reason: 'flag', url };
  }
  if (dryRun === true) {
    return { status: 'dry-run', url, method: 'PUT' };
  }

  const warn = typeof logger?.warn === 'function' ? (...args) => logger.warn(...args) : () => {};
  const log = typeof logger?.log === 'function' ? (...args) => logger.log(...args) : () => {};

  if (typeof fetchImpl !== 'function') {
    const error = 'fetch implementation unavailable';
    warn(`Warning: npmmirror sync failed (${error}) for ${url}; primary npmjs publication is unaffected`);
    return { status: 'warn', url, error };
  }

  const effectiveTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0
    ? Math.trunc(timeoutMs)
    : DEFAULT_NPMMIRROR_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, effectiveTimeoutMs);
  if (typeof timer.unref === 'function') timer.unref();

  try {
    const response = await fetchImpl(url, {
      method: 'PUT',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'kdna-skills-publisher',
      },
      redirect: 'manual',
      signal: controller.signal,
    });
    try {
      if (typeof response?.body?.cancel === 'function') {
        await response.body.cancel();
      }
    } catch {
      // Ignore stream cleanup failures on non-blocking mirror sync responses.
    }
    const statusCode = Number.isInteger(response?.status) ? response.status : null;
    const ok = Boolean(response?.ok) || (statusCode !== null && statusCode >= 200 && statusCode < 300);
    if (ok) {
      const code = statusCode ?? 200;
      log(`npmmirror sync queued: ${url} (HTTP ${code})`);
      return { status: 'synced', url, statusCode: code };
    }
    const error = statusCode !== null ? `HTTP ${statusCode}` : 'unexpected response';
    warn(`Warning: npmmirror sync failed (${error}) for ${url}; primary npmjs publication is unaffected`);
    return statusCode !== null
      ? { status: 'warn', url, statusCode, error }
      : { status: 'warn', url, error };
  } catch (err) {
    const error = timedOut ? `timeout after ${effectiveTimeoutMs}ms` : formatSyncError(err);
    warn(`Warning: npmmirror sync failed (${error}) for ${url}; primary npmjs publication is unaffected`);
    return { status: 'warn', url, error };
  } finally {
    clearTimeout(timer);
  }
}

function parseCliArgs(argv) {
  const usage =
    'usage: publish-verified-artifact.js --evidence <release-evidence.json> --artifact <verified.tgz> [--skip-npmmirror-sync] [--dry-run]';
  if (!Array.isArray(argv)) fail(usage);

  let evidencePath = null;
  let artifactPath = null;
  let skipNpmmirrorSync = false;
  let dryRun = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--evidence') {
      if (evidencePath !== null) fail(usage);
      const value = argv[index + 1];
      if (typeof value !== 'string' || value === '' || value.startsWith('--')) fail(usage);
      evidencePath = value;
      index += 1;
    } else if (arg === '--artifact') {
      if (artifactPath !== null) fail(usage);
      const value = argv[index + 1];
      if (typeof value !== 'string' || value === '' || value.startsWith('--')) fail(usage);
      artifactPath = value;
      index += 1;
    } else if (arg === '--skip-npmmirror-sync') {
      if (skipNpmmirrorSync) fail(usage);
      skipNpmmirrorSync = true;
    } else if (arg === '--dry-run') {
      if (dryRun) fail(usage);
      dryRun = true;
    } else {
      fail(usage);
    }
  }

  if (evidencePath === null || artifactPath === null) fail(usage);
  return { evidencePath, artifactPath, skipNpmmirrorSync, dryRun };
}

async function publishCandidate({
  evidence,
  tarball,
  bindCurrent,
  lookup,
  publish,
  token,
  syncMirror,
  skipNpmmirrorSync = false,
  dryRun = false,
  logger = console,
}) {
  bindCurrent(evidence);
  let manifest;
  validateEvidenceArtifact(evidence, tarball, (data) => {
    manifest = parseJsonDocument(data.toString('utf8'), 'packed package.json');
  });
  if (manifest?.name !== evidence.package.name || manifest.version !== evidence.package.version) {
    fail('packed manifest does not match the release package');
  }
  if (['dist', 'tag', 'publishConfig', 'gitHead', 'private'].some((field) => Object.hasOwn(manifest, field))) {
    fail('packed manifest contains conflicting publication metadata');
  }

  if (dryRun) {
    const syncUrl = buildNpmmirrorSyncUrl(manifest.name);
    const npmmirrorSync = skipNpmmirrorSync
      ? { status: 'skipped', reason: 'flag', url: syncUrl }
      : { status: 'dry-run', url: syncUrl, method: 'PUT' };
    return Object.freeze({
      decision: 'dry-run',
      shouldPublish: false,
      package: { name: manifest.name, version: manifest.version },
      commit: evidence.source.commit,
      registry: 'https://registry.npmjs.org/',
      npmmirrorSync,
    });
  }

  const decision = evaluateRegistryResult(lookup(`${manifest.name}@${manifest.version}`), evidence);
  if (!decision.shouldPublish) return decision;
  if (typeof token !== 'string' || token === '' || /[\r\n\0]/u.test(token)) {
    fail('publisher credential missing or invalid');
  }
  await publish({ ...manifest, gitHead: evidence.source.commit }, tarball, {
    '//registry.npmjs.org/:_authToken': token,
    access: 'public',
    algorithms: ['sha512'],
    defaultTag: 'latest',
    npmVersion: NPM_VERSION,
    provenance: true,
    registry: 'https://registry.npmjs.org/',
  });

  if (skipNpmmirrorSync) {
    return Object.freeze({
      ...decision,
      npmmirrorSync: {
        status: 'skipped',
        reason: 'flag',
        url: buildNpmmirrorSyncUrl(manifest.name),
      },
    });
  }

  if (typeof syncMirror === 'function') {
    let npmmirrorSync;
    try {
      npmmirrorSync = await syncMirror({
        packageName: manifest.name,
        skip: false,
        dryRun: false,
        logger,
      });
    } catch (error) {
      const message = formatSyncError(error);
      if (typeof logger?.warn === 'function') {
        logger.warn(`Warning: npmmirror sync failed (${message}); primary npmjs publication is unaffected`);
      }
      npmmirrorSync = {
        status: 'warn',
        url: buildNpmmirrorSyncUrl(manifest.name),
        error: message,
      };
    }
    return Object.freeze({ ...decision, npmmirrorSync });
  }

  return decision;
}

function publishWithAuditedNpm(manifest, tarball, options) {
  const npmRoot = process.env.KDNA_RELEASE_NPM_ROOT;
  if (!npmRoot || !path.isAbsolute(npmRoot)) fail('audited npm installation is required');
  const npm = parseJsonDocument(fs.readFileSync(path.join(npmRoot, 'package.json'), 'utf8'), 'npm package.json');
  if (npm.name !== 'npm' || npm.version !== NPM_VERSION) fail('audited npm version mismatch');
  const { publish } = require(path.join(npmRoot, 'node_modules', 'libnpmpublish'));
  return publish(manifest, tarball, options);
}

async function main() {
  const token = process.env.NODE_AUTH_TOKEN;
  delete process.env.NODE_AUTH_TOKEN;
  const parsed = parseCliArgs(process.argv.slice(2));
  const evidencePath = path.resolve(parsed.evidencePath);
  const artifactPath = path.resolve(parsed.artifactPath);
  const evidence = JSON.parse(fs.readFileSync(evidencePath, 'utf8'));
  const decision = await publishCandidate({
    evidence,
    tarball: fs.readFileSync(artifactPath),
    bindCurrent: (candidate) => readCurrentReleaseBinding({ root: path.resolve(__dirname, '..'), evidence: candidate }),
    lookup: lookupOfficialRegistry,
    publish: publishWithAuditedNpm,
    token,
    syncMirror: triggerNpmmirrorSync,
    skipNpmmirrorSync: parsed.skipNpmmirrorSync,
    dryRun: parsed.dryRun,
  });
  if (parsed.dryRun) {
    console.log(
      `Dry-run verified MCP publication: ${decision.package.name}@${decision.package.version} ` +
      `(commit ${decision.commit}, registry ${decision.registry}, ` +
      `npmmirror ${decision.npmmirrorSync.status}: ${decision.npmmirrorSync.url})`,
    );
    return;
  }
  console.log(`Verified MCP publication: ${decision.decision}`);
}

function formatPublisherFailure(error) {
  return {
    name: 'PublisherFailure',
    code: typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : null,
    statusCode: Number.isInteger(error?.statusCode) ? error.statusCode : null,
  };
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Verified MCP publisher rejected the request');
    console.error(JSON.stringify(formatPublisherFailure(error)));
    process.exitCode = 1;
  });
}

module.exports = {
  buildNpmmirrorSyncUrl,
  formatPublisherFailure,
  parseCliArgs,
  publishCandidate,
  triggerNpmmirrorSync,
};
