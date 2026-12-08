import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { runReleaseLifecycleFixture } from "./support/release-lifecycle-fixture.mjs";

const require = createRequire(import.meta.url);
const packageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const root = path.resolve(packageRoot, "..");
const {
  validateCurrentReleaseBinding,
} = require("../../scripts/current-release-binding");
const { validateReleaseContext } = require("../../scripts/release-policy");
const {
  parseTarFiles,
  validateEvidenceArtifact,
  validatePackReport,
} = require("../../scripts/release-evidence");
const {
  formatPublisherFailure,
  publishCandidate,
} = require("../../scripts/publish-verified-artifact");
const { guardCandidate } = require("../../scripts/registry-duplicate-guard");
const {
  evaluateRegistryResult,
  expectedE404,
} = require("../../scripts/registry-duplicate-policy");

const HASH = "a".repeat(40);
const CHECKOUT_ACTION_SHA = "3d3c42e5aac5ba805825da76410c181273ba90b1";
const SETUP_NODE_ACTION_SHA = "8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce";

function writeTarString(header, offset, length, value) {
  const bytes = Buffer.from(value);
  assert.ok(bytes.length <= length, `tar field is too long: ${value}`);
  bytes.copy(header, offset);
}

function writeTarOctal(header, offset, length, value) {
  const octal = value.toString(8).padStart(length - 1, "0");
  assert.ok(octal.length < length, `tar numeric field is too large: ${value}`);
  header.write(octal, offset, length - 1, "ascii");
  header[offset + length - 1] = 0;
}

function tarEntry({ name, content = Buffer.alloc(0), type = "0" }) {
  const data = Buffer.isBuffer(content) ? content : Buffer.from(content);
  const header = Buffer.alloc(512);
  writeTarString(header, 0, 100, name);
  writeTarOctal(header, 100, 8, 0o644);
  writeTarOctal(header, 108, 8, 0);
  writeTarOctal(header, 116, 8, 0);
  writeTarOctal(header, 124, 12, data.length);
  writeTarOctal(header, 136, 12, 0);
  header.fill(0x20, 148, 156);
  header[156] = type.charCodeAt(0);
  writeTarString(header, 257, 6, "ustar");
  writeTarString(header, 263, 2, "00");
  const checksum = header.reduce((total, byte) => total + byte, 0);
  header.write(checksum.toString(8).padStart(6, "0"), 148, 6, "ascii");
  header[154] = 0;
  header[155] = 0x20;
  return Buffer.concat([
    header,
    data,
    Buffer.alloc((512 - (data.length % 512)) % 512),
  ]);
}

function tarGzip(entries, { endBlocks = 2, trailing = Buffer.alloc(0) } = {}) {
  return zlib.gzipSync(
    Buffer.concat([
      ...entries.map((entry) => tarEntry(entry)),
      Buffer.alloc(512 * endBlocks),
      trailing,
    ]),
  );
}

function paxRecord(key, value) {
  const body = `${key}=${value}\n`;
  let length = Buffer.byteLength(`0 ${body}`);
  while (true) {
    const record = `${length} ${body}`;
    const actual = Buffer.byteLength(record);
    if (actual === length) return Buffer.from(record);
    length = actual;
  }
}

function releaseTarball(manifest = { name: "@aikdna/kdna-mcp-server", version: "1.2.3" }) {
  return tarGzip([
    { name: "package/package.json", content: JSON.stringify(manifest) },
  ]);
}

function packReport(bytes, files = parseTarFiles(bytes)) {
  return [
    {
      name: "@aikdna/kdna-mcp-server",
      version: "1.2.3",
      filename: "aikdna-kdna-mcp-server-1.2.3.tgz",
      integrity: `sha512-${crypto.createHash("sha512").update(bytes).digest("base64")}`,
      shasum: crypto.createHash("sha1").update(bytes).digest("hex"),
      size: bytes.length,
      unpackedSize: files.reduce((total, file) => total + file.size, 0),
      entryCount: files.length,
      files,
    },
  ];
}

function evidenceForBytes(bytes) {
  return evidence({
    artifact: {
      filename: "aikdna-kdna-mcp-server-1.2.3.tgz",
      integrity: `sha512-${crypto.createHash("sha512").update(bytes).digest("base64")}`,
      shasum: crypto.createHash("sha1").update(bytes).digest("hex"),
      packed_size: bytes.length,
      unpacked_size: 200,
      file_count: 1,
      files: [{ path: "package.json", size: 200 }],
    },
  });
}

function releaseInput(overrides = {}) {
  const version = overrides.pkg?.version || "1.2.3";
  return {
    pkg: { name: "@aikdna/kdna-mcp-server", version, ...overrides.pkg },
    changelog:
      overrides.changelog ?? `# Changelog\n\n## ${version} (2026-07-15)\n`,
    env: {
      GITHUB_EVENT_NAME: "release",
      GITHUB_REPOSITORY: "aikdna/kdna-skills",
      RELEASE_EVENT_ACTION: "published",
      RELEASE_TAG_NAME: version,
      RELEASE_IS_DRAFT: "false",
      RELEASE_IS_PRERELEASE: "false",
      GITHUB_REF: `refs/tags/${version}`,
      GITHUB_SHA: HASH,
      ...overrides.env,
    },
    git: { status: "", head: HASH, tagCommit: HASH, ...overrides.git },
  };
}

function evidence(overrides = {}) {
  const base = {
    schema: "kdna.mcp.release-evidence",
    version: "1.0",
    source: { ref: "refs/tags/1.2.3", commit: HASH },
    package: { name: "@aikdna/kdna-mcp-server", version: "1.2.3" },
    artifact: {
      filename: "aikdna-kdna-mcp-server-1.2.3.tgz",
      integrity: `sha512-${Buffer.alloc(64).toString("base64")}`,
      shasum: "b".repeat(40),
      packed_size: 100,
      unpacked_size: 200,
      file_count: 1,
      files: [{ path: "package.json", size: 200 }],
    },
  };
  return {
    ...base,
    ...overrides,
    source: { ...base.source, ...overrides.source },
    package: { ...base.package, ...overrides.package },
    artifact: { ...base.artifact, ...overrides.artifact },
  };
}

function e404Result(candidate = evidence()) {
  const expected = expectedE404(candidate);
  return {
    status: 1,
    stdout: JSON.stringify({ error: { code: "E404", ...expected } }),
    stderr: "",
  };
}

function registryMetadata(candidate = evidence(), overrides = {}) {
  return JSON.stringify({
    name: candidate.package.name,
    version: candidate.package.version,
    gitHead: candidate.source.commit,
    "dist.integrity": candidate.artifact.integrity,
    "dist.shasum": candidate.artifact.shasum,
    ...overrides,
  });
}

test("source Runtime 0.8.11 binds release-ready CLI Core and Read", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(packageRoot, "package.json"), "utf8"));
  const lock = JSON.parse(fs.readFileSync(path.join(packageRoot, "package-lock.json"), "utf8"));
  const serverManifest = JSON.parse(fs.readFileSync(path.join(packageRoot, "server.json"), "utf8"));
  assert.equal(pkg.version, "0.8.11"); assert.equal(pkg.private, undefined);
  assert.equal(pkg.mcpName, "io.github.aikdna/kdna-mcp-server");
  assert.equal(serverManifest.$schema, "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json");
  assert.equal(serverManifest.name, pkg.mcpName);
  assert.equal(serverManifest.version, pkg.version);
  assert.ok(typeof serverManifest.description === "string" && serverManifest.description.length > 0 && serverManifest.description.length <= 100);
  assert.equal(serverManifest.websiteUrl, pkg.homepage);
  assert.equal(serverManifest.repository?.url, "https://github.com/aikdna/kdna-skills");
  assert.equal(serverManifest.repository?.source, "github");
  assert.equal(serverManifest.repository?.subfolder, "mcp-server");
  assert.deepEqual(serverManifest.packages, [{
    registryType: "npm",
    identifier: pkg.name,
    version: pkg.version,
    transport: { type: "stdio" },
  }]);
  const versions = {cli:"0.47.7",core:"0.37.16",read:"0.13.10"};
  assert.deepEqual(pkg.dependencies, { "@aikdna/kdna-cli": versions.cli });
  assert.equal(pkg.overrides, undefined);
  assert.deepEqual(lock.packages[""].dependencies, pkg.dependencies);
  for (const [name,version] of Object.entries(versions)) {
    const key = "node_modules/@aikdna/kdna-"+name;
    assert.equal(lock.packages[key].version, version);
    assert.equal(lock.packages[key].resolved, "file:vendor/aikdna-kdna-"+name+"-"+version+".tgz");
    const installed = JSON.parse(fs.readFileSync(path.join(packageRoot,key,"package.json"),"utf8"));
    assert.equal(installed.version,version);
    assert.deepEqual(Object.keys(lock.packages).filter(k=>k.endsWith(key)),[key]);
  }
  assert.equal(lock.packages["node_modules/@aikdna/kdna-cli"].dependencies["@aikdna/kdna-core"],"0.37.16");
  assert.equal(lock.packages["node_modules/@aikdna/kdna-cli"].dependencies["@aikdna/kdna-read"],"0.13.10");
  assert.equal(lock.packages["node_modules/fast-uri"].version,"3.1.9");
});

test("publish workflow is stable release-only and publishes only the verified tarball", () => {
  const workflow = fs.readFileSync(
    path.join(root, ".github/workflows/publish.yml"),
    "utf8",
  );
  assert.doesNotMatch(workflow, /workflow_dispatch/);
  assert.match(workflow, /release:\n\s+types: \[published\]/);
  assert.match(workflow, /release\.draft == false/);
  assert.match(workflow, /release\.prerelease == false/);
  assert.doesNotMatch(
    workflow,
    /startsWith\(github\.event\.release\.tag_name,\s*['"]v['"]\)/,
  );
  assert.match(workflow, new RegExp(`actions/checkout@${CHECKOUT_ACTION_SHA}`));
  assert.match(
    workflow,
    new RegExp(`actions/setup-node@${SETUP_NODE_ACTION_SHA}`),
  );
  assert.match(workflow, /https:\/\/registry\.npmjs\.org\/npm\/-\/npm-11\.17\.0\.tgz/);
  assert.match(workflow, /b290bbb35b9e72c3ef84edbe041f28c4479c4d9ee79f555817b8caafe7ce4bba/);
  assert.match(workflow, /sha256sum --check --status/);
  assert.match(workflow, /id-token: write/);
  assert.equal((workflow.match(/secrets\.NPM_TOKEN/gu) || []).length, 1);
  assert.match(workflow, /release:dependency-guard/);
  assert.match(workflow, /registry-duplicate-guard\.js/);
  assert.match(workflow, /publish-verified-artifact\.js/);
  assert.match(workflow, /--artifact "\$RUNNER_TEMP\/kdna-mcp-release\.tgz"/);
  assert.match(workflow, /--require-published/);
  assert.doesNotMatch(workflow, /npm publish --provenance/);
  // The job-level guard chain is the whole trigger surface of this workflow.
  // Pin the conditions and evaluate them against rehearsal release
  // events: a non-MCP coordinate (the 0.5.1 badge release) must be skipped
  // before any step runs, the rc pre-releases stay skipped, and the intended
  // future stable MCP release still enters the job.
  const guard = /if: >-\n([\s\S]*?)\n    runs-on:/u.exec(workflow);
  assert.ok(guard, "publish job condition block is missing");
  const conditions = guard[1]
    .trim()
    .split(/\n\s*/u)
    .map((line) => line.replace(/\s*&&\s*$/u, "").trim());
  assert.deepEqual(conditions, [
    "github.repository == 'aikdna/kdna-skills'",
    "github.event.action == 'published'",
    "github.event.release.draft == false",
    "github.event.release.prerelease == false",
    "startsWith(github.event.release.tag_name, 'kdna-mcp-server-')",
  ]);
  const enters = (event, repository = "aikdna/kdna-skills") =>
    conditions.every((condition) => {
      if (condition === "github.repository == 'aikdna/kdna-skills'") return repository === "aikdna/kdna-skills";
      if (condition === "github.event.action == 'published'") return event.action === "published";
      if (condition === "github.event.release.draft == false") return event.release.draft === false;
      if (condition === "github.event.release.prerelease == false") return event.release.prerelease === false;
      const prefix = /^startsWith\(github\.event\.release\.tag_name, '([^']+)'\)$/u.exec(condition);
      assert.ok(prefix, `unrecognized publish guard condition: ${condition}`);
      return event.release.tag_name.startsWith(prefix[1]);
    });
  const release = (tag, prerelease, draft = false) => ({ action: "published", release: { tag_name: tag, draft, prerelease } });
  assert.equal(enters(release("0.5.1", false)), false, "a non-MCP release must not enter the publish job");
  assert.equal(enters(release("kdna-mcp-server-0.8.0-rc.native-sections.3", true)), false);
  assert.equal(enters(release("kdna-mcp-server-0.9.0", false)), true, "the intended stable MCP release must still enter");
  assert.equal(enters(release("kdna-mcp-server-0.9.0", false), "fork/kdna-skills"), false);
  assert.equal(enters(release("kdna-mcp-server-0.9.0", false, true)), false);
  assert.equal(enters({ action: "edited", release: { tag_name: "kdna-mcp-server-0.9.0", draft: false, prerelease: false } }), false);
});

test("release context binds event, stable package, tag, ref, SHA, HEAD, clean tree, and changelog", async (t) => {
  assert.equal(validateReleaseContext(releaseInput()).commit, HASH);
  const cases = [
    releaseInput({ pkg: { name: "@other/name" } }),
    releaseInput({ pkg: { version: "1.2.3-rc.1" } }),
    releaseInput({ env: { GITHUB_EVENT_NAME: "workflow_dispatch" } }),
    releaseInput({ env: { GITHUB_REPOSITORY: "fork/kdna-skills" } }),
    releaseInput({ env: { RELEASE_IS_DRAFT: "true" } }),
    releaseInput({ env: { RELEASE_IS_PRERELEASE: "true" } }),
    releaseInput({
      env: {
        RELEASE_TAG_NAME: ["v", "1.2.3"].join(""),
        GITHUB_REF: ["refs/tags/", "v", "1.2.3"].join(""),
      },
    }),
    releaseInput({ env: { GITHUB_REF: "refs/heads/main" } }),
    releaseInput({ env: { GITHUB_SHA: "c".repeat(40) } }),
    releaseInput({ git: { status: "?? artifact.tgz" } }),
    releaseInput({ git: { tagCommit: "c".repeat(40) } }),
    releaseInput({ changelog: "# Changelog\n\nnotes for 1.2.3 only\n" }),
    releaseInput({ changelog: "# Changelog\n\n## 1.2.2\n\n## 1.2.3\n" }),
  ];
  for (const candidate of cases)
    await t.test("rejects ambiguous input", () =>
      assert.throws(() => validateReleaseContext(candidate)),
    );
});

test("current 0.8.11 release coordinate satisfies release context for both plain and workflow-prefixed tags", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(packageRoot,"package.json"),"utf8"));
  const changelog = fs.readFileSync(path.join(root,"CHANGELOG.md"),"utf8");
  assert.equal(pkg.private, undefined); assert.equal(pkg.version, "0.8.11");
  assert.equal(validateReleaseContext(releaseInput({ pkg, changelog })).version, "0.8.11");
  assert.equal(
    validateReleaseContext(
      releaseInput({
        pkg,
        changelog,
        env: {
          RELEASE_TAG_NAME: "kdna-mcp-server-0.8.11",
          GITHUB_REF: "refs/tags/kdna-mcp-server-0.8.11",
        },
      }),
    ).tag,
    "kdna-mcp-server-0.8.11",
  );
  assert.throws(() => validateReleaseContext(releaseInput({ pkg: { ...pkg, private: true }, changelog })), /private/i);
});

test("independent tar parser supports strict PAX paths and GNU long names", () => {
  const paxPath = `package/nested/${"p".repeat(96)}.js`;
  const paxBytes = tarGzip([
    { name: "PaxHeader", type: "x", content: paxRecord("path", paxPath) },
    { name: "package/placeholder", content: "pax" },
  ]);
  assert.deepEqual(parseTarFiles(paxBytes), [
    { path: paxPath.slice("package/".length), size: 3 },
  ]);

  const longPath = `package/nested/${"g".repeat(96)}.js`;
  const longNameBytes = tarGzip([
    { name: "././@LongLink", type: "L", content: `${longPath}\0` },
    { name: "package/placeholder", content: "gnu" },
  ]);
  assert.deepEqual(parseTarFiles(longNameBytes), [
    { path: longPath.slice("package/".length), size: 3 },
  ]);
});

test("independent tar parser rejects hostile archive structure and paths", () => {
  const valid = releaseTarball();
  const tar = zlib.gunzipSync(valid);
  const checksumDamage = Buffer.from(tar);
  checksumDamage[0] ^= 1;
  const danglingPax = tarGzip([
    {
      name: "PaxHeader",
      type: "x",
      content: paxRecord("path", "package/unbound.js"),
    },
  ]);
  const danglingLongName = tarGzip([
    { name: "././@LongLink", type: "L", content: "package/unbound.js\0" },
  ]);
  const paxSizeMismatch = tarGzip([
    { name: "PaxHeader", type: "x", content: paxRecord("size", "99") },
    { name: "package/package.json", content: "{}" },
  ]);
  const cases = [
    ["non-gzip", Buffer.from("ordinary bytes"), /gzip/],
    ["truncated gzip", valid.subarray(0, valid.length - 8), /gzip/],
    [
      "truncated tar entry",
      zlib.gzipSync(tar.subarray(0, 520)),
      /truncated tar entry/,
    ],
    ["header checksum", zlib.gzipSync(checksumDamage), /checksum/],
    [
      "single end block",
      tarGzip([{ name: "package/package.json", content: "{}" }], {
        endBlocks: 1,
      }),
      /end marker/,
    ],
    [
      "trailing data",
      tarGzip([{ name: "package/package.json", content: "{}" }], {
        trailing: Buffer.from("hidden"),
      }),
      /data after/,
    ],
    [
      "duplicate path",
      tarGzip([
        { name: "package/package.json", content: "{}" },
        { name: "package/package.json", content: "[]" },
      ]),
      /duplicate/,
    ],
    [
      "parent traversal",
      tarGzip([{ name: "package/../escape.js", content: "x" }]),
      /unsafe/,
    ],
    [
      "dot segment",
      tarGzip([{ name: "package/./escape.js", content: "x" }]),
      /unsafe/,
    ],
    [
      "absolute-like path",
      tarGzip([{ name: "package//escape.js", content: "x" }]),
      /unsafe/,
    ],
    [
      "backslash path",
      tarGzip([{ name: "package/..\\escape.js", content: "x" }]),
      /unsafe/,
    ],
    [
      "symbolic link",
      tarGzip([{ name: "package/link", type: "2" }]),
      /unsupported/,
    ],
    [
      "hard link",
      tarGzip([{ name: "package/link", type: "1" }]),
      /unsupported/,
    ],
    ["PAX size mismatch", paxSizeMismatch, /PAX file size/],
    ["dangling PAX metadata", danglingPax, /metadata record/],
    ["dangling GNU long name", danglingLongName, /metadata record/],
  ];
  for (const [name, bytes, pattern] of cases) {
    assert.throws(() => parseTarFiles(bytes), pattern, name);
  }
});

test("npm report and retained evidence must exactly match the parsed tar manifest", () => {
  const bytes = releaseTarball();
  const report = packReport(bytes);
  report[0].files = [{ path: "README.md", size: report[0].files[0].size }];
  assert.throws(
    () =>
      validatePackReport({
        reportText: JSON.stringify(report),
        tarball: bytes,
        pkg: { name: "@aikdna/kdna-mcp-server", version: "1.2.3" },
        source: { ref: "refs/tags/1.2.3", commit: HASH },
      }),
    /file report/,
  );

  const candidate = validatePackReport({
    reportText: JSON.stringify(packReport(bytes)),
    tarball: bytes,
    pkg: { name: "@aikdna/kdna-mcp-server", version: "1.2.3" },
    source: { ref: "refs/tags/1.2.3", commit: HASH },
  });
  const drifted = {
    ...candidate,
    artifact: {
      ...candidate.artifact,
      files: [{ path: "README.md", size: candidate.artifact.files[0].size }],
    },
  };
  assert.throws(
    () => validateEvidenceArtifact(drifted, bytes),
    /artifact files/,
  );
});

test("non-tar bytes cannot reach registry lookup or npm publication with matching outer hashes", async () => {
  const bytes = Buffer.from("ordinary strings are not npm tarballs");
  const candidate = evidenceForBytes(bytes);
  let lookupCalls = 0;
  let publishCalls = 0;
  assert.throws(
    () =>
      guardCandidate({
        evidence: candidate,
        tarball: bytes,
        bindCurrent: () => candidate,
        lookup: () => {
          lookupCalls += 1;
        },
      }),
    /gzip/,
  );
  await assert.rejects(
    () =>
      publishCandidate({
        evidence: candidate,
        tarball: bytes,
        bindCurrent: () => candidate,
        lookup: () => {
          lookupCalls += 1;
        },
        publish: () => {
          publishCalls += 1;
        },
      }),
    /gzip/,
  );
  assert.equal(lookupCalls, 0);
  assert.equal(publishCalls, 0);
});

test("npm dry-run verifies pack once before the real release policy rejects the wrong tag", (t) => {
  const result = runReleaseLifecycleFixture({ wrongTag: true });
  assert.equal(result.error, undefined, result.output);
  assert.equal(result.signal, null, result.output);
  assert.equal(result.status, 1, result.output);
  assert.equal(result.packRuns, 1, result.output);
  assert.match(result.output, /^# tests 1$/m);
  assert.match(result.output, /^# pass 1$/m);
  assert.match(result.output, /^# fail 0$/m);
  assert.match(result.output, /^# skipped 0$/m);
  assert.match(result.output, /Release context rejected: release tag must be exactly 1\.2\.3(?:\r?\n|$)/);
  assert.doesNotMatch(result.output, /Release dependencies verified:|Release dependency rejected:/);
  assert.doesNotMatch(result.output, /ENOENT|no such file[^\n]*\.tgz|MCP response timeout|fresh packed consumer|official catalog and every canonical selection/);
  t.diagnostic(result.output);
});

test("npm dry-run reaches the unchanged dependency gate only after a matching release tag", (t) => {
  const result = runReleaseLifecycleFixture({ wrongTag: false });
  assert.equal(result.error, undefined, result.output);
  assert.equal(result.signal, null, result.output);
  assert.equal(result.status, 1, result.output);
  assert.equal(result.packRuns, 1, result.output);
  assert.match(result.output, /^# tests 1$/m);
  assert.match(result.output, /^# pass 1$/m);
  assert.match(result.output, /^# fail 0$/m);
  assert.match(result.output, /^# skipped 0$/m);
  assert.match(result.output, /Release context verified: @aikdna\/kdna-mcp-server@1\.2\.3 [a-f0-9]{40}/);
  assert.match(result.output, /Release dependency rejected:/);
  assert.doesNotMatch(result.output, /Release dependencies verified:|Release context rejected:|MCP response timeout|fresh packed consumer/);
  t.diagnostic(result.output);
});

test("stale release evidence blocks lookup and publish before either side effect", async () => {
  let calls = 0;
  const stale = () => {
    throw new Error("stale binding");
  };
  assert.throws(() =>
    guardCandidate({
      evidence: evidence(),
      tarball: Buffer.from("x"),
      bindCurrent: stale,
      lookup: () => {
        calls += 1;
      },
    }),
  );
  await assert.rejects(() =>
    publishCandidate({
      evidence: evidence(),
      tarball: Buffer.from("x"),
      bindCurrent: stale,
      publish: () => {
        calls += 1;
      },
    }),
  );
  assert.equal(calls, 0);
  assert.throws(() =>
    validateCurrentReleaseBinding({
      evidence: evidence(),
      ...releaseInput({ git: { status: " M package.json" } }),
    }),
  );
});

test("only an exact target-bound registry E404 permits new publication", async (t) => {
  assert.deepEqual(evaluateRegistryResult(e404Result(), evidence()), {
    decision: "publish",
    shouldPublish: true,
  });
  const base = e404Result();
  const wrongTarget = JSON.parse(base.stdout);
  wrongTarget.error.detail = wrongTarget.error.detail.replace("1.2.3", "9.9.9");
  const cases = [
    { ...base, stdout: `notice\n${base.stdout}` },
    { ...base, stdout: JSON.stringify(wrongTarget) },
    { ...base, stderr: "npm error code E401\n" },
    { status: 2, stdout: "", stderr: "network unavailable" },
    { status: null, stdout: "", stderr: "", error: new Error("ETIMEDOUT") },
  ];
  for (const result of cases)
    await t.test("rejects registry ambiguity", () =>
      assert.throws(() => evaluateRegistryResult(result, evidence())),
    );
});

test("existing version skips only for exact identity, commit and artifact hashes", async (t) => {
  const candidate = evidence();
  assert.deepEqual(
    evaluateRegistryResult(
      { status: 0, stdout: registryMetadata(candidate), stderr: "" },
      candidate,
    ),
    { decision: "skip-identical", shouldPublish: false },
  );
  for (const changes of [
    { name: "@other/name" },
    { version: "1.2.4" },
    { gitHead: undefined },
    { gitHead: "c".repeat(40) },
    { "dist.integrity": `sha512-${Buffer.alloc(64, 1).toString("base64")}` },
    { "dist.shasum": "c".repeat(40) },
  ]) {
    await t.test("rejects collision", () =>
      assert.throws(() =>
        evaluateRegistryResult(
          {
            status: 0,
            stdout: registryMetadata(candidate, changes),
            stderr: "",
          },
          candidate,
        ),
      ),
    );
  }
});

test("publisher binds the verified manifest to the release commit and submits the original buffer with provenance", async () => {
  const tarball = releaseTarball();
  const candidate = validatePackReport({
    reportText: JSON.stringify(packReport(tarball)),
    tarball,
    pkg: evidence().package,
    source: evidence().source,
  });
  const calls = [];
  const request = {
    evidence: candidate,
    tarball,
    bindCurrent: (item) => assert.equal(item, candidate),
    lookup: (spec) => {
      assert.equal(spec, "@aikdna/kdna-mcp-server@1.2.3");
      calls.push("lookup");
      return e404Result(candidate);
    },
    publish: (manifest, bytes, options) => {
      calls.push("publish");
      assert.deepEqual(manifest, { ...candidate.package, gitHead: candidate.source.commit });
      assert.equal(bytes, tarball);
      assert.deepEqual(options, {
        "//registry.npmjs.org/:_authToken": "local-fixture",
        access: "public",
        algorithms: ["sha512"],
        defaultTag: "latest",
        npmVersion: "11.17.0",
        provenance: true,
        registry: "https://registry.npmjs.org/",
      });
    },
    token: "local-fixture",
  };
  assert.equal((await publishCandidate(request)).decision, "publish");
  assert.deepEqual(calls, ["lookup", "publish"]);

  const publish = () => assert.fail("a published coordinate cannot be overwritten");
  const lookup = (overrides) => () => ({
    status: 0, stdout: registryMetadata(candidate, overrides), stderr: "",
  });
  assert.equal((await publishCandidate({ ...request, lookup: lookup(), publish })).decision, "skip-identical");
  await assert.rejects(
    () => publishCandidate({ ...request, lookup: lookup({ gitHead: "c".repeat(40) }), publish }),
    /gitHead collides/,
  );
  await assert.rejects(() => publishCandidate({ ...request, token: "", publish }), /credential/);

  for (const packedManifest of [
    { name: "@other/name", version: candidate.package.version },
    { ...candidate.package, gitHead: "c".repeat(40) },
    { ...candidate.package, publishConfig: { registry: "https://example.invalid/" } },
  ]) {
    const bytes = releaseTarball(packedManifest);
    const artifact = validatePackReport({
      reportText: JSON.stringify(packReport(bytes)),
      tarball: bytes,
      pkg: candidate.package,
      source: candidate.source,
    });
    await assert.rejects(
      () => publishCandidate({
        ...request, evidence: artifact, tarball: bytes, bindCurrent: () => {},
        lookup: () => assert.fail("malformed package must be rejected before lookup"),
        publish,
      }),
      /packed manifest/,
    );
  }
});

test("publisher failure reporter surfaces safe uppercase npm error codes and status codes without echoing messages or tokens", () => {
  const eotp = Object.assign(new Error("OTP required for token npm_secret_value"), {
    code: "EOTP",
    statusCode: 401,
  });
  assert.deepEqual(formatPublisherFailure(eotp), {
    name: "PublisherFailure",
    code: "EOTP",
    statusCode: 401,
  });

  const unsafeCode = Object.assign(new Error("npm_secret_value"), {
    code: "npm_secret_value",
    statusCode: "403",
  });
  assert.deepEqual(formatPublisherFailure(unsafeCode), {
    name: "PublisherFailure",
    code: null,
    statusCode: null,
  });

  const cliRun = spawnSync(
    process.execPath,
    [path.join(root, "scripts/publish-verified-artifact.js"), "--invalid"],
    {
      encoding: "utf8",
      env: { ...process.env, NODE_AUTH_TOKEN: "npm_sensitive_fixture_token" },
    },
  );
  assert.equal(cliRun.status, 1);
  assert.match(cliRun.stderr, /Verified MCP publisher rejected the request/);
  assert.match(cliRun.stderr, /\{"name":"PublisherFailure","code":null,"statusCode":null\}/);
  assert.doesNotMatch(cliRun.stdout + cliRun.stderr, /npm_sensitive_fixture_token/);
});
