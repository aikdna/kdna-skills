import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');

const {
  buildNpmmirrorSyncUrl,
  parseCliArgs,
  publishCandidate,
  triggerNpmmirrorSync,
} = require('./publish-verified-artifact');
const { parseTarFiles, validatePackReport } = require('./release-evidence');
const { expectedE404 } = require('./registry-duplicate-policy');

const COMMIT_HASH = 'a'.repeat(40);
const EXPECTED_SYNC_URL =
  'https://registry-direct.npmmirror.com/@aikdna/kdna-mcp-server/sync';

function writeTarString(header, offset, length, value) {
  const bytes = Buffer.from(value);
  assert.ok(bytes.length <= length, `tar field is too long: ${value}`);
  bytes.copy(header, offset);
}

function writeTarOctal(header, offset, length, value) {
  const octal = value.toString(8).padStart(length - 1, '0');
  assert.ok(octal.length < length, `tar numeric field is too large: ${value}`);
  header.write(octal, offset, length - 1, 'ascii');
  header[offset + length - 1] = 0;
}

function buildReleaseTarball(
  manifest = { name: '@aikdna/kdna-mcp-server', version: '1.2.3' },
) {
  const data = Buffer.from(JSON.stringify(manifest));
  const header = Buffer.alloc(512);
  writeTarString(header, 0, 100, 'package/package.json');
  writeTarOctal(header, 100, 8, 0o644);
  writeTarOctal(header, 108, 8, 0);
  writeTarOctal(header, 116, 8, 0);
  writeTarOctal(header, 124, 12, data.length);
  writeTarOctal(header, 136, 12, 0);
  header.fill(0x20, 148, 156);
  header[156] = '0'.charCodeAt(0);
  writeTarString(header, 257, 6, 'ustar');
  writeTarString(header, 263, 2, '00');
  const checksum = header.reduce((total, byte) => total + byte, 0);
  header.write(checksum.toString(8).padStart(6, '0'), 148, 6, 'ascii');
  header[154] = 0;
  header[155] = 0x20;
  const padding = Buffer.alloc((512 - (data.length % 512)) % 512);
  return zlib.gzipSync(Buffer.concat([header, data, padding, Buffer.alloc(1024)]));
}

function buildVerifiedCandidate(
  pkg = { name: '@aikdna/kdna-mcp-server', version: '1.2.3' },
) {
  const tarball = buildReleaseTarball(pkg);
  const files = parseTarFiles(tarball);
  const report = [
    {
      name: pkg.name,
      version: pkg.version,
      filename: `${pkg.name.slice(1).replace('/', '-')}-${pkg.version}.tgz`,
      integrity: `sha512-${crypto.createHash('sha512').update(tarball).digest('base64')}`,
      shasum: crypto.createHash('sha1').update(tarball).digest('hex'),
      size: tarball.length,
      unpackedSize: files.reduce((total, file) => total + file.size, 0),
      entryCount: files.length,
      files,
    },
  ];
  const evidence = validatePackReport({
    reportText: JSON.stringify(report),
    tarball,
    pkg,
    source: { ref: `refs/tags/${pkg.version}`, commit: COMMIT_HASH },
  });
  return { evidence, tarball };
}

function e404Result(candidate) {
  return {
    status: 1,
    stdout: JSON.stringify({ error: { code: 'E404', ...expectedE404(candidate) } }),
    stderr: '',
  };
}

function publishedResult(candidate) {
  return {
    status: 0,
    stdout: JSON.stringify({
      name: candidate.package.name,
      version: candidate.package.version,
      gitHead: candidate.source.commit,
      'dist.integrity': candidate.artifact.integrity,
      'dist.shasum': candidate.artifact.shasum,
    }),
    stderr: '',
  };
}

function createCaptureLogger() {
  const logs = [];
  const warnings = [];
  return {
    logs,
    warnings,
    logger: {
      log: (...args) => logs.push(args.join(' ')),
      warn: (...args) => warnings.push(args.join(' ')),
    },
  };
}

test('buildNpmmirrorSyncUrl accepts valid scoped/unscoped names and rejects malicious inputs', () => {
  assert.equal(buildNpmmirrorSyncUrl('@aikdna/kdna-mcp-server'), EXPECTED_SYNC_URL);
  assert.equal(
    buildNpmmirrorSyncUrl('@aikdna/kdna-cli'),
    'https://registry-direct.npmmirror.com/@aikdna/kdna-cli/sync',
  );
  assert.equal(
    buildNpmmirrorSyncUrl('kdna-tool'),
    'https://registry-direct.npmmirror.com/kdna-tool/sync',
  );
  assert.equal(
    buildNpmmirrorSyncUrl('socket.io'),
    'https://registry-direct.npmmirror.com/socket.io/sync',
  );

  const rejected = [
    '',
    '   ',
    null,
    undefined,
    123,
    '../evil',
    '@aikdna/../evil',
    '@aikdna/foo..bar',
    'foo..bar',
    '@aikdna/kdna mcp',
    'pkg name',
    '@aikdna/kdna\nmcp',
    '@aikdna/kdna\0mcp',
    'https://evil.example/pkg',
    'http://registry-direct.npmmirror.com/pkg',
    'file:///etc/passwd',
    '@aikdna/kdna-mcp-server?force=true',
    '@aikdna/kdna-mcp-server#frag',
    '@aikdna/kdna-mcp-server/extra',
    '@aikdna/',
    '@/pkg',
    '@Aikdna/kdna-mcp-server',
    '@aikdna/%2e%2e',
    'pkg.',
    'a'.repeat(215),
  ];
  for (const candidate of rejected) {
    assert.throws(
      () => buildNpmmirrorSyncUrl(candidate),
      /invalid/i,
      `expected rejection for ${JSON.stringify(candidate)}`,
    );
  }
});

test('triggerNpmmirrorSync sends PUT with zero auth headers and returns synced on HTTP 200', async () => {
  const calls = [];
  let bodyCanceled = false;
  const { logs, warnings, logger } = createCaptureLogger();

  const result = await triggerNpmmirrorSync({
    packageName: '@aikdna/kdna-mcp-server',
    logger,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        body: {
          cancel: async () => {
            bodyCanceled = true;
          },
        },
      };
    },
  });

  assert.deepEqual(result, {
    status: 'synced',
    url: EXPECTED_SYNC_URL,
    statusCode: 200,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, EXPECTED_SYNC_URL);
  assert.equal(calls[0].init.method, 'PUT');
  assert.equal(calls[0].init.redirect, 'manual');
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.equal(calls[0].init.headers.Accept, 'application/json');
  assert.equal(calls[0].init.headers['User-Agent'], 'kdna-skills-publisher');

  const headerKeys = Object.keys(calls[0].init.headers).map((key) => key.toLowerCase());
  for (const key of headerKeys) {
    assert.doesNotMatch(key, /auth|token|cookie|secret/);
  }
  assert.equal(bodyCanceled, true);
  assert.equal(warnings.length, 0);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /npmmirror sync queued/);
});

test('triggerNpmmirrorSync fails soft on HTTP 503 without throwing', async () => {
  const { warnings, logger } = createCaptureLogger();

  const result = await triggerNpmmirrorSync({
    packageName: '@aikdna/kdna-mcp-server',
    logger,
    fetchImpl: async () => ({ ok: false, status: 503 }),
  });

  assert.equal(result.status, 'warn');
  assert.equal(result.url, EXPECTED_SYNC_URL);
  assert.equal(result.statusCode, 503);
  assert.equal(result.error, 'HTTP 503');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /HTTP 503/);
});

test('triggerNpmmirrorSync fails soft on network errors, AbortError, real timeout, and missing fetch', async () => {
  // 1. Network / DNS error
  {
    const { warnings, logger } = createCaptureLogger();
    const dnsErr = Object.assign(new Error('getaddrinfo ENOTFOUND registry-direct.npmmirror.com'), {
      code: 'ENOTFOUND',
    });
    const result = await triggerNpmmirrorSync({
      packageName: '@aikdna/kdna-mcp-server',
      logger,
      fetchImpl: async () => {
        throw dnsErr;
      },
    });
    assert.equal(result.status, 'warn');
    assert.equal(result.url, EXPECTED_SYNC_URL);
    assert.match(result.error, /ENOTFOUND/);
    assert.equal(warnings.length, 1);
  }

  // 2. Direct AbortError rejection
  {
    const { warnings, logger } = createCaptureLogger();
    const abortErr = Object.assign(new Error('operation aborted'), { name: 'AbortError' });
    const result = await triggerNpmmirrorSync({
      packageName: '@aikdna/kdna-mcp-server',
      logger,
      fetchImpl: async () => {
        throw abortErr;
      },
    });
    assert.equal(result.status, 'warn');
    assert.equal(result.url, EXPECTED_SYNC_URL);
    assert.match(result.error, /AbortError/);
    assert.equal(warnings.length, 1);
  }

  // 3. Bounded AbortController timeout firing against a hanging mock fetch
  {
    const { warnings, logger } = createCaptureLogger();
    const result = await triggerNpmmirrorSync({
      packageName: '@aikdna/kdna-mcp-server',
      timeoutMs: 25,
      logger,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener(
            'abort',
            () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
            { once: true },
          );
        }),
    });
    assert.equal(result.status, 'warn');
    assert.equal(result.url, EXPECTED_SYNC_URL);
    assert.match(result.error, /timeout after 25ms/);
    assert.equal(warnings.length, 1);
  }

  // 4. Missing fetch implementation
  {
    const { warnings, logger } = createCaptureLogger();
    const result = await triggerNpmmirrorSync({
      packageName: '@aikdna/kdna-mcp-server',
      fetchImpl: null,
      logger,
    });
    assert.equal(result.status, 'warn');
    assert.equal(result.url, EXPECTED_SYNC_URL);
    assert.match(result.error, /fetch implementation unavailable/);
    assert.equal(warnings.length, 1);
  }
});

test('triggerNpmmirrorSync respects skip and dryRun with zero fetch calls', async () => {
  let fetchCalls = 0;
  const fetchImpl = async () => {
    fetchCalls += 1;
    return { ok: true, status: 200 };
  };

  const skipped = await triggerNpmmirrorSync({
    packageName: '@aikdna/kdna-mcp-server',
    skip: true,
    fetchImpl,
  });
  assert.deepEqual(skipped, {
    status: 'skipped',
    reason: 'flag',
    url: EXPECTED_SYNC_URL,
  });

  const dry = await triggerNpmmirrorSync({
    packageName: '@aikdna/kdna-mcp-server',
    dryRun: true,
    fetchImpl,
  });
  assert.deepEqual(dry, {
    status: 'dry-run',
    url: EXPECTED_SYNC_URL,
    method: 'PUT',
  });

  assert.equal(fetchCalls, 0);
});

test('parseCliArgs supports optional --skip-npmmirror-sync and --dry-run and rejects unknown/duplicate flags', () => {
  assert.deepEqual(
    parseCliArgs(['--evidence', 'e.json', '--artifact', 'a.tgz']),
    {
      evidencePath: 'e.json',
      artifactPath: 'a.tgz',
      skipNpmmirrorSync: false,
      dryRun: false,
    },
  );
  assert.deepEqual(
    parseCliArgs([
      '--artifact',
      'a.tgz',
      '--skip-npmmirror-sync',
      '--evidence',
      'e.json',
      '--dry-run',
    ]),
    {
      evidencePath: 'e.json',
      artifactPath: 'a.tgz',
      skipNpmmirrorSync: true,
      dryRun: true,
    },
  );

  const invalidCases = [
    [],
    ['--evidence', 'e.json'],
    ['--artifact', 'a.tgz'],
    ['--evidence', '--artifact', 'a.tgz'],
    ['--evidence', 'e.json', '--artifact', 'a.tgz', '--unknown'],
    ['--evidence', 'e.json', '--artifact', 'a.tgz', 'extra-positional'],
    ['--evidence', 'e.json', '--artifact', 'a.tgz', '--dry-run', '--dry-run'],
    ['--evidence', 'e.json', '--artifact', 'a.tgz', '--skip-npmmirror-sync', '--skip-npmmirror-sync'],
    ['--evidence', 'e.json', '--evidence', 'e2.json', '--artifact', 'a.tgz'],
  ];
  for (const args of invalidCases) {
    assert.throws(() => parseCliArgs(args), /usage:/, `expected rejection for ${JSON.stringify(args)}`);
  }

  const cliRun = spawnSync(
    process.execPath,
    [
      path.join(repoRoot, 'scripts/publish-verified-artifact.js'),
      '--evidence',
      'e.json',
      '--artifact',
      'a.tgz',
      '--bogus-flag',
    ],
    {
      encoding: 'utf8',
      env: { ...process.env, NODE_AUTH_TOKEN: 'npm_fixture_must_not_leak' },
    },
  );
  assert.equal(cliRun.status, 1);
  assert.doesNotMatch(cliRun.stdout + cliRun.stderr, /npm_fixture_must_not_leak/);
});

test('publishCandidate triggers fail-soft syncMirror without token, survives sync warnings/throws, and honors skip/dryRun', async () => {
  const { evidence, tarball } = buildVerifiedCandidate();
  const secretToken = 'npm_super_secret_fixture_token';

  // 1. Successful publish invokes syncMirror without ever passing token
  {
    const order = [];
    let syncInput = null;
    const result = await publishCandidate({
      evidence,
      tarball,
      bindCurrent: () => order.push('bind'),
      lookup: () => {
        order.push('lookup');
        return e404Result(evidence);
      },
      publish: async () => {
        order.push('publish');
      },
      token: secretToken,
      syncMirror: async (params) => {
        order.push('sync');
        syncInput = params;
        return { status: 'synced', url: EXPECTED_SYNC_URL, statusCode: 201 };
      },
    });
    assert.equal(result.decision, 'publish');
    assert.deepEqual(order, ['bind', 'lookup', 'publish', 'sync']);
    assert.equal(syncInput.packageName, '@aikdna/kdna-mcp-server');
    assert.equal(syncInput.skip, false);
    assert.equal(syncInput.dryRun, false);
    assert.equal(Object.hasOwn(syncInput, 'token'), false);
    assert.equal(JSON.stringify(syncInput).includes(secretToken), false);
    assert.equal(result.npmmirrorSync.status, 'synced');
  }

  // 2. syncMirror returning warn does NOT fail primary npmjs publish
  {
    const result = await publishCandidate({
      evidence,
      tarball,
      bindCurrent: () => {},
      lookup: () => e404Result(evidence),
      publish: async () => {},
      token: secretToken,
      syncMirror: async () => ({
        status: 'warn',
        url: EXPECTED_SYNC_URL,
        statusCode: 503,
        error: 'HTTP 503',
      }),
    });
    assert.equal(result.decision, 'publish');
    assert.equal(result.npmmirrorSync.status, 'warn');
  }

  // 3. syncMirror throwing unexpectedly STILL does NOT fail primary npmjs publish
  {
    const { warnings, logger } = createCaptureLogger();
    const result = await publishCandidate({
      evidence,
      tarball,
      bindCurrent: () => {},
      lookup: () => e404Result(evidence),
      publish: async () => {},
      token: secretToken,
      logger,
      syncMirror: async () => {
        throw new Error('mirror blew up');
      },
    });
    assert.equal(result.decision, 'publish');
    assert.equal(result.npmmirrorSync.status, 'warn');
    assert.match(result.npmmirrorSync.error, /mirror blew up/);
    assert.equal(warnings.length, 1);
  }

  // 4. skipNpmmirrorSync: true skips syncMirror completely
  {
    let syncCalls = 0;
    const result = await publishCandidate({
      evidence,
      tarball,
      bindCurrent: () => {},
      lookup: () => e404Result(evidence),
      publish: async () => {},
      token: secretToken,
      skipNpmmirrorSync: true,
      syncMirror: async () => {
        syncCalls += 1;
        return { status: 'synced', url: EXPECTED_SYNC_URL, statusCode: 200 };
      },
    });
    assert.equal(result.decision, 'publish');
    assert.equal(syncCalls, 0);
    assert.deepEqual(result.npmmirrorSync, {
      status: 'skipped',
      reason: 'flag',
      url: EXPECTED_SYNC_URL,
    });
  }

  // 5. skip-identical skips both publish and syncMirror
  {
    let publishCalls = 0;
    let syncCalls = 0;
    const result = await publishCandidate({
      evidence,
      tarball,
      bindCurrent: () => {},
      lookup: () => publishedResult(evidence),
      publish: async () => {
        publishCalls += 1;
      },
      token: secretToken,
      syncMirror: async () => {
        syncCalls += 1;
      },
    });
    assert.equal(result.decision, 'skip-identical');
    assert.equal(publishCalls, 0);
    assert.equal(syncCalls, 0);
  }

  // 6. dryRun validates evidence/tarball without requiring token, lookup, publish, or syncMirror
  {
    let bindCalls = 0;
    let lookupCalls = 0;
    let publishCalls = 0;
    let syncCalls = 0;
    const result = await publishCandidate({
      evidence,
      tarball,
      bindCurrent: () => {
        bindCalls += 1;
      },
      lookup: () => {
        lookupCalls += 1;
        return e404Result(evidence);
      },
      publish: async () => {
        publishCalls += 1;
      },
      syncMirror: async () => {
        syncCalls += 1;
      },
      dryRun: true,
    });
    assert.equal(bindCalls, 1);
    assert.equal(lookupCalls, 0);
    assert.equal(publishCalls, 0);
    assert.equal(syncCalls, 0);
    assert.equal(result.decision, 'dry-run');
    assert.equal(result.shouldPublish, false);
    assert.deepEqual(result.npmmirrorSync, {
      status: 'dry-run',
      url: EXPECTED_SYNC_URL,
      method: 'PUT',
    });
  }
});

test('publish.yml triggers fail-soft npmmirror sync strictly after npmjs confirmation and without NPM_TOKEN', () => {
  const workflowPath = path.join(repoRoot, '.github/workflows/publish.yml');
  const workflow = fs.readFileSync(workflowPath, 'utf8');

  // Publish step delegates mirror sync to the post-confirm step (no duplicate sync calls).
  const publishStepMatch =
    /- name: Publish the verified package\n([\s\S]*?)\n      - name: Confirm the public commit and artifact digests/u.exec(
      workflow,
    );
  assert.ok(publishStepMatch, 'Publish step block is missing');
  assert.match(publishStepMatch[1], /--skip-npmmirror-sync/);

  // Confirm (--require-published) runs strictly before npmmirror sync, which runs before cleanup.
  const confirmIndex = workflow.indexOf('--require-published');
  const syncStepIndex = workflow.indexOf('- name: Trigger npmmirror sync (fail-soft)');
  const cleanupIndex = workflow.indexOf('- name: Remove transient release artifacts');
  assert.ok(confirmIndex > 0, 'Confirm step (--require-published) is missing');
  assert.ok(syncStepIndex > confirmIndex, 'npmmirror sync step must run after --require-published');
  assert.ok(cleanupIndex > syncStepIndex, 'npmmirror sync step must run before artifact cleanup');

  const syncBlock = workflow.slice(syncStepIndex, cleanupIndex);
  assert.match(syncBlock, /continue-on-error:\s*true/);
  assert.match(syncBlock, /registry-direct\.npmmirror\.com/);
  assert.match(syncBlock, /--request\s+PUT/);
  assert.match(syncBlock, /--proto\s+'=https'/);

  const timeoutMatch = /--max-time\s+(\d+)/.exec(syncBlock);
  assert.ok(timeoutMatch, 'npmmirror sync step must set a bounded curl --max-time');
  const maxTimeSeconds = Number(timeoutMatch[1]);
  assert.ok(
    maxTimeSeconds > 0 && maxTimeSeconds <= 30,
    `expected bounded timeout <= 30s, got ${maxTimeSeconds}s`,
  );

  // Never expose NPM_TOKEN / NODE_AUTH_TOKEN / secrets to the npmmirror sync step.
  assert.doesNotMatch(syncBlock, /NPM_TOKEN|NODE_AUTH_TOKEN|secrets\./);
  assert.equal((workflow.match(/secrets\.NPM_TOKEN/gu) || []).length, 1);
});
