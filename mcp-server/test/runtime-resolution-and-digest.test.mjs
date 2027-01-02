import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeCanonicalTempRoot } from "./support/canonical-temp-root.mjs";
import { resolveNativeRuntime, isCompatibleSameMinor } from "../bin/read-session.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixturesDir = path.join(root, "test/fixtures/public-read-native");
const installedNodeModules = path.join(root, "node_modules");

function copyInstalledPackage(pkgName, destNodeModules) {
  const parts = pkgName.split("/");
  const src = path.join(installedNodeModules, ...parts);
  const dst = path.join(destNodeModules, ...parts);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.cpSync(src, dst, { recursive: true });
  return dst;
}

const TRANSITIVE_DEPS = [
  "ajv",
  "ajv-formats",
  "cbor-x",
  "fast-deep-equal",
  "fast-uri",
  "json-schema-traverse",
  "@noble/hashes",
  "pako",
  "require-from-string",
];

// Simulates npm 11 `npm install -g @aikdna/kdna-cli @aikdna/kdna-mcp-server`,
// where each global package carries its own isolated nested node_modules tree.
function buildGlobalCoInstallLayout(tempRoot, { includeNestedMcpCopies = true } = {}) {
  const prefixNm = path.join(tempRoot, "global-prefix", "lib", "node_modules");
  const cliDir = copyInstalledPackage("@aikdna/kdna-cli", prefixNm);
  const cliNm = path.join(cliDir, "node_modules");
  copyInstalledPackage("@aikdna/kdna-core", cliNm);
  copyInstalledPackage("@aikdna/kdna-read", cliNm);
  for (const dep of TRANSITIVE_DEPS) copyInstalledPackage(dep, cliNm);

  const mcpDir = path.join(prefixNm, "@aikdna", "kdna-mcp-server");
  fs.mkdirSync(mcpDir, { recursive: true });
  fs.cpSync(path.join(root, "bin"), path.join(mcpDir, "bin"), { recursive: true });
  fs.copyFileSync(path.join(root, "package.json"), path.join(mcpDir, "package.json"));

  if (includeNestedMcpCopies) {
    // Separate nested copies of Core/Read inside mcp-server/node_modules
    // (the exact condition that triggered Day-0 MCP_RUNTIME_INVALID in 0.8.8).
    const mcpNm = path.join(mcpDir, "node_modules");
    copyInstalledPackage("@aikdna/kdna-core", mcpNm);
    copyInstalledPackage("@aikdna/kdna-read", mcpNm);
    for (const dep of TRANSITIVE_DEPS) copyInstalledPackage(dep, mcpNm);
  }
  return { prefixNm, cliDir, cliNm, mcpDir };
}

function launchMcp(t, serverEntry, argv) {
  const child = spawn(process.execPath, [serverEntry, ...argv], {
    stdio: ["pipe", "pipe", "pipe"],
    shell: false,
  });
  let buf = "", stderr = "", nextId = 1;
  const waiters = new Map();
  child.stderr.on("data", chunk => { stderr += chunk.toString("utf8"); });
  child.stdout.on("data", chunk => {
    buf += chunk.toString("utf8");
    for (let nl; (nl = buf.indexOf("\n")) !== -1;) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      const msg = JSON.parse(line);
      const resolve = waiters.get(msg.id);
      if (resolve) {
        waiters.delete(msg.id);
        resolve(msg);
      }
    }
  });
  const exited = new Promise(resolve => child.once("close", (code, signal) => resolve({ code, signal, stderr })));
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill("SIGKILL");
      await exited;
    }
  });
  const rpc = (method, params) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => reject(new Error(`MCP timeout waiting for ${method}; stderr=${stderr}`)), 20000);
    waiters.set(id, msg => { clearTimeout(timer); resolve(msg); });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params !== undefined ? { params } : {}) }) + "\n");
  });
  const notify = (method, params = {}) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  const initialize = async () => {
    const init = await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1.0" } });
    assert.ok(init.result, JSON.stringify(init));
    notify("notifications/initialized");
    return init.result;
  };
  const call = (name, args = {}) => rpc("tools/call", { name, arguments: args });
  const close = async () => { child.stdin.end(); return exited; };
  return { rpc, notify, initialize, call, close, exited, getStderr: () => stderr };
}

const decoded = msg => JSON.parse(msg.result.content[0].text);

test("npm 11 global co-install layout with isolated nested Core/Read starts cleanly and serves kdna.catalog", async (t) => {
  const temp = makeCanonicalTempRoot("mcp-global-coinstall-");
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const { cliDir, cliNm, mcpDir } = buildGlobalCoInstallLayout(temp, { includeNestedMcpCopies: true });

  // 1. Direct runtime resolution resolves Core & Read through CLI's tree, not MCP's nested copy.
  const runtime = resolveNativeRuntime(mcpDir);
  assert.equal(runtime.cli.directory, cliDir);
  assert.equal(runtime.core.directory, path.join(cliNm, "@aikdna", "kdna-core"));
  assert.equal(runtime.read.directory, path.join(cliNm, "@aikdna", "kdna-read"));

  // 2. Patch-forward and same-major minor-forward tolerance without single-commit bindingBytes SHA lockstep.
  const patchTemp = makeCanonicalTempRoot("mcp-patch-forward-");
  t.after(() => fs.rmSync(patchTemp, { recursive: true, force: true }));
  const patched = buildGlobalCoInstallLayout(patchTemp, { includeNestedMcpCopies: false });
  const cliPkgPath = path.join(patched.cliDir, "package.json");
  const cliPkg = JSON.parse(fs.readFileSync(cliPkgPath, "utf8"));
  cliPkg.version = "0.51.0";
  fs.writeFileSync(cliPkgPath, JSON.stringify(cliPkg, null, 2) + "\n");
  const readPkgPath = path.join(patched.cliNm, "@aikdna", "kdna-read", "package.json");
  const readPkg = JSON.parse(fs.readFileSync(readPkgPath, "utf8"));
  readPkg.version = "0.17.0";
  fs.writeFileSync(readPkgPath, JSON.stringify(readPkg, null, 2) + "\n");
  const bindingPath = path.join(patched.cliDir, "public-contract-binding.json");
  const cliBinding = JSON.parse(fs.readFileSync(bindingPath, "utf8"));
  cliBinding.implementation.version = "0.51.0";
  cliBinding.accepted_read.version = "0.17.0";
  cliBinding.source_binding_note = "Minor-forward compatibility test with valid container/read_contract tuple.";
  fs.writeFileSync(bindingPath, JSON.stringify(cliBinding, null, 2) + "\n");
  const patchRuntime = resolveNativeRuntime(patched.mcpDir);
  assert.equal(patchRuntime.cli.value.version, "0.51.0");
  assert.equal(patchRuntime.read.value.version, "0.17.0");

  // 3. Real stdio MCP process spawned from global co-install layout completes handshake + catalog + cancel.
  const asset = path.join(fixturesDir, "graph-cross.kdna");
  const proc = launchMcp(t, path.join(mcpDir, "bin", "kdna-mcp.mjs"), ["--asset", asset, "--allow-read"]);
  const init = await proc.initialize();
  assert.equal(init.serverInfo.version, "0.12.0");
  const status = decoded(await proc.call("kdna.binding-status"));
  assert.equal(status.state, "bound");
  assert.equal(status.body_view_contract, "kdna.read.model-view/0.2.0");
  const cat = await proc.call("kdna.catalog", {});
  assert.notEqual(cat.result.isError, true, JSON.stringify(cat));
  assert.equal(decoded(cat).status, "catalog_only");
  assert.equal(decoded(await proc.call("kdna.cancel")).binding_closed, true);
  const done = await proc.close();
  assert.equal(done.code, 0, done.stderr);
});

test("runtime guard still fails closed with MCP_RUNTIME_INVALID on diamond Core split, downgrades, untrusted symlinks, and tuple drift", async (t) => {
  assert.equal(isCompatibleSameMinor("0.50.0", "0.50.0"), true);
  assert.equal(isCompatibleSameMinor("0.50.3", "0.50.0"), true);
  assert.equal(isCompatibleSameMinor("0.51.0", "0.50.0"), true);
  assert.equal(isCompatibleSameMinor("0.17.0", "0.16.0"), true);
  assert.equal(isCompatibleSameMinor("0.49.2", "0.50.0"), false);
  assert.equal(isCompatibleSameMinor("0.15.2", "0.16.0"), false);
  assert.equal(isCompatibleSameMinor("1.0.0", "0.50.0"), false);
  assert.equal(isCompatibleSameMinor("0.50.0-rc.1", "0.50.0"), false);

  // (a) Real diamond Core split: Read has its own nested shadow Core copy distinct from CLI's Core.
  await t.test("real diamond Core split between CLI and Read", async () => {
    const temp = makeCanonicalTempRoot("mcp-diamond-core-");
    t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
    const { cliNm, mcpDir } = buildGlobalCoInstallLayout(temp, { includeNestedMcpCopies: false });
    const readNestedNm = path.join(cliNm, "@aikdna", "kdna-read", "node_modules");
    copyInstalledPackage("@aikdna/kdna-core", readNestedNm);
    assert.throws(() => resolveNativeRuntime(mcpDir), err => err.code === "MCP_RUNTIME_INVALID");

    // Verify real child process also fails closed with MCP_RUNTIME_INVALID.
    const child = spawn(process.execPath, [path.join(mcpDir, "bin", "kdna-mcp.mjs")], { stdio: ["pipe", "pipe", "pipe"] });
    let errText = "";
    child.stderr.on("data", d => { errText += d.toString("utf8"); });
    const exit = await new Promise(resolve => child.once("close", code => resolve(code)));
    assert.notEqual(exit, 0);
    assert.match(errText, /MCP_RUNTIME_INVALID/);
  });

  // (b) Version downgrades below minimum floor (CLI 0.49.2, Core 0.39.2, Read 0.15.2), wrong major, and contract tuple drift.
  for (const [label, mutate] of [
    ["CLI downgrade 0.49.2", ({ cliDir }) => {
      const p = path.join(cliDir, "package.json");
      const m = JSON.parse(fs.readFileSync(p, "utf8")); m.version = "0.49.2"; fs.writeFileSync(p, JSON.stringify(m));
      const b = path.join(cliDir, "public-contract-binding.json");
      const bm = JSON.parse(fs.readFileSync(b, "utf8")); bm.implementation.version = "0.49.2"; fs.writeFileSync(b, JSON.stringify(bm));
    }],
    ["CLI major jump 1.0.0", ({ cliDir }) => {
      const p = path.join(cliDir, "package.json");
      const m = JSON.parse(fs.readFileSync(p, "utf8")); m.version = "1.0.0"; fs.writeFileSync(p, JSON.stringify(m));
      const b = path.join(cliDir, "public-contract-binding.json");
      const bm = JSON.parse(fs.readFileSync(b, "utf8")); bm.implementation.version = "1.0.0"; fs.writeFileSync(b, JSON.stringify(bm));
    }],
    ["Core downgrade 0.39.2", ({ cliDir, cliNm }) => {
      const p = path.join(cliNm, "@aikdna", "kdna-core", "package.json");
      const m = JSON.parse(fs.readFileSync(p, "utf8")); m.version = "0.39.2"; fs.writeFileSync(p, JSON.stringify(m));
      const b = path.join(cliDir, "public-contract-binding.json");
      const bm = JSON.parse(fs.readFileSync(b, "utf8")); bm.accepted_core.version = "0.39.2"; fs.writeFileSync(b, JSON.stringify(bm));
    }],
    ["Read downgrade 0.15.2", ({ cliDir, cliNm }) => {
      const p = path.join(cliNm, "@aikdna", "kdna-read", "package.json");
      const m = JSON.parse(fs.readFileSync(p, "utf8")); m.version = "0.15.2"; fs.writeFileSync(p, JSON.stringify(m));
      const b = path.join(cliDir, "public-contract-binding.json");
      const bm = JSON.parse(fs.readFileSync(b, "utf8")); bm.accepted_read.version = "0.15.2"; fs.writeFileSync(b, JSON.stringify(bm));
    }],
    ["Tuple container drift 0.5.0", ({ cliDir }) => {
      const b = path.join(cliDir, "public-contract-binding.json");
      const bm = JSON.parse(fs.readFileSync(b, "utf8")); bm.tuple.container = "0.5.0"; fs.writeFileSync(b, JSON.stringify(bm));
    }],
    ["Tuple read contract drift", ({ cliDir }) => {
      const b = path.join(cliDir, "public-contract-binding.json");
      const bm = JSON.parse(fs.readFileSync(b, "utf8")); bm.tuple.read = "kdna.read/0.9.0-incompatible"; fs.writeFileSync(b, JSON.stringify(bm));
    }],
    ["CLI/Core binding mismatch", ({ cliDir }) => {
      const b = path.join(cliDir, "public-contract-binding.json");
      const bm = JSON.parse(fs.readFileSync(b, "utf8")); bm.accepted_core.version = "0.37.99"; fs.writeFileSync(b, JSON.stringify(bm));
    }],
  ]) {
    await t.test(label, () => {
      const temp = makeCanonicalTempRoot("mcp-downgrade-");
      t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
      const layout = buildGlobalCoInstallLayout(temp, { includeNestedMcpCopies: false });
      mutate(layout);
      assert.throws(() => resolveNativeRuntime(layout.mcpDir), err => err.code === "MCP_RUNTIME_INVALID");
    });
  }

  // (c) Untrusted symlink escape for CLI or Core.
  await t.test("untrusted symlink for CLI package", () => {
    const temp = makeCanonicalTempRoot("mcp-symlink-cli-");
    t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
    const { cliDir, mcpDir } = buildGlobalCoInstallLayout(temp, { includeNestedMcpCopies: false });
    const outside = path.join(temp, "outside-cli");
    fs.renameSync(cliDir, outside);
    fs.symlinkSync(outside, cliDir);
    assert.throws(() => resolveNativeRuntime(mcpDir), err => err.code === "MCP_RUNTIME_INVALID");
  });

  await t.test("untrusted symlink for Core package", () => {
    const temp = makeCanonicalTempRoot("mcp-symlink-core-");
    t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
    const { cliNm, mcpDir } = buildGlobalCoInstallLayout(temp, { includeNestedMcpCopies: false });
    const coreDir = path.join(cliNm, "@aikdna", "kdna-core");
    const outside = path.join(temp, "outside-core");
    fs.renameSync(coreDir, outside);
    fs.symlinkSync(outside, coreDir);
    assert.throws(() => resolveNativeRuntime(mcpDir), err => err.code === "MCP_RUNTIME_INVALID");
  });
});

test("artifact_digest disambiguates bilingual/same-(asset_id, asset_version) editions across inspect, catalog, read, and expand", async (t) => {
  const assetA = path.join(fixturesDir, "graph-cross.kdna");
  const assetB = path.join(fixturesDir, "graph-same.kdna");
  const serverEntry = process.env.KDNA_MCP_TEST_SERVER || path.join(root, "bin", "kdna-mcp.mjs");
  const proc = launchMcp(t, serverEntry, ["--asset", assetA, "--asset", assetB, "--allow-read"]);
  await proc.initialize();

  // 1. kdna.catalog_all returns distinct artifact_digest values for both editions sharing (asset:bytes, 1.0.0)
  const catAll = await proc.call("kdna.catalog_all", {});
  assert.notEqual(catAll.result.isError, true, JSON.stringify(catAll));
  const allData = decoded(catAll);
  assert.equal(allData.assets.length, 2);
  assert.equal(allData.assets[0].asset_id, "asset:bytes");
  assert.equal(allData.assets[1].asset_id, "asset:bytes");
  assert.equal(allData.assets[0].asset_version, "1.0.0");
  assert.equal(allData.assets[1].asset_version, "1.0.0");
  const digestA = allData.assets[0].artifact_digest;
  const digestB = allData.assets[1].artifact_digest;
  assert.match(digestA, /^sha256:[0-9a-f]{64}$/);
  assert.match(digestB, /^sha256:[0-9a-f]{64}$/);
  assert.notEqual(digestA, digestB);

  // 2. Without artifact_digest, kdna.catalog and kdna.read still fail closed with MCP_ASSET_AMBIGUOUS
  const ambigCat = await proc.call("kdna.catalog", { asset_id: "asset:bytes" });
  assert.equal(ambigCat.result.isError, true);
  assert.equal(decoded(ambigCat).code, "MCP_ASSET_AMBIGUOUS");

  const ambigRead = await proc.call("kdna.read", {
    budget_bytes: 1000000,
    selection: { asset_id: "asset:bytes", asset_version: "1.0.0", judgment_ids: ["j:0"] },
  });
  assert.equal(ambigRead.result.isError, true);
  assert.equal(decoded(ambigRead).code, "MCP_ASSET_AMBIGUOUS");

  // 3. With artifact_digest, kdna.inspect, kdna.catalog, and kdna.read route unambiguously to each edition
  const inspectB = await proc.call("kdna.inspect", { asset_id: "asset:bytes", artifact_digest: digestB });
  assert.notEqual(inspectB.result.isError, true, JSON.stringify(inspectB));
  assert.equal(decoded(inspectB).digests.A.observed, digestB);

  const catA = await proc.call("kdna.catalog", { asset_id: "asset:bytes", artifact_digest: digestA });
  assert.notEqual(catA.result.isError, true, JSON.stringify(catA));
  assert.equal(decoded(catA).compact, "kdna.read.compact/1.2.0");
  assert.equal(decoded(catA).attested.A, digestA);

  const readATask = await proc.call("kdna.read", {
    budget_bytes: 1000000,
    presentation: "task",
    view_budget_bytes: 1000000,
    selection: { asset_id: "asset:bytes", asset_version: "1.0.0", artifact_digest: digestA, judgment_ids: ["j:0"] },
  });
  assert.notEqual(readATask.result.isError, true, JSON.stringify(readATask));
  const readAData = decoded(readATask);
  assert.equal(readAData.status, "ready");
  assert.equal(readAData.digests.A.observed, digestA);

  const readB = await proc.call("kdna.read", {
    budget_bytes: 1000000,
    selection: { asset_id: "asset:bytes", asset_version: "1.0.0", artifact_digest: digestB, judgment_ids: ["j:0"] },
  });
  assert.notEqual(readB.result.isError, true, JSON.stringify(readB));
  const readBData = decoded(readB);
  assert.equal(readBData.compact, "kdna.read.compact/1.2.0");
  assert.equal(readBData.attested.A, digestB);

  // 4. kdna.expand enforces artifact_digest match on handle_ref (wrong edition fails closed; matching succeeds)
  const handleRef = readAData.content?.expansion_handles?.[0]?.handle_ref;
  assert.ok(handleRef, "task read of graph-cross must issue at least one expansion handle_ref");

  const wrongExpand = await proc.call("kdna.expand", {
    handle_ref: handleRef,
    artifact_digest: digestB,
    budget_bytes: 1000000,
  });
  assert.equal(wrongExpand.result.isError, true);
  assert.equal(decoded(wrongExpand).code, "MCP_ARTIFACT_DIGEST_MISMATCH");

  const okExpand = await proc.call("kdna.expand", {
    handle_ref: handleRef,
    artifact_digest: digestA,
    budget_bytes: 1000000,
  });
  assert.notEqual(okExpand.result.isError, true, JSON.stringify(okExpand));
  assert.equal(decoded(okExpand).status, "ready");
  assert.equal(decoded(okExpand).fingerprint.attested.A, digestA);

  // 5. Unknown digest on kdna.read fails closed with MCP_ARTIFACT_DIGEST_MISMATCH
  const unknownDigestRead = await proc.call("kdna.read", {
    budget_bytes: 1000000,
    selection: { asset_id: "asset:bytes", asset_version: "1.0.0", artifact_digest: "sha256:" + "0".repeat(64), judgment_ids: ["j:0"] },
  });
  assert.equal(unknownDigestRead.result.isError, true);
  assert.equal(decoded(unknownDigestRead).code, "MCP_ARTIFACT_DIGEST_MISMATCH");

  // 6. kdna.overview_all and kdna.overview disambiguate bilingual editions via artifact_digest
  const ovAllResp = await proc.call("kdna.overview_all", {});
  assert.notEqual(ovAllResp.result.isError, true, JSON.stringify(ovAllResp));
  const ovAll = decoded(ovAllResp);
  assert.equal(ovAll.status, "overview_all");
  assert.equal(ovAll.bound_asset_count, 2);
  assert.deepEqual(ovAll.assets.map(a => a.artifact_digest), [digestA, digestB]);

  const ambigOv = await proc.call("kdna.overview", { asset_id: "asset:bytes" });
  assert.equal(ambigOv.result.isError, true);
  assert.equal(decoded(ambigOv).code, "MCP_ASSET_AMBIGUOUS");

  const ovAResp = await proc.call("kdna.overview", { asset_id: "asset:bytes", artifact_digest: digestA });
  assert.notEqual(ovAResp.result.isError, true, JSON.stringify(ovAResp));
  assert.equal(decoded(ovAResp).attested.A, digestA);

  // 7. kdna.expand with handle_id and expand_target enforces artifact_digest across bilingual editions
  const readAFullResp = await proc.call("kdna.read", {
    budget_bytes: 1000000,
    presentation: "full",
    selection: { asset_id: "asset:bytes", asset_version: "1.0.0", artifact_digest: digestA, judgment_ids: ["j:0"] },
  });
  const issuedHandle = decoded(readAFullResp).envelope.content.expansion_handles[0];
  assert.ok(issuedHandle?.handle_id, "graph-cross full read must issue an expansion handle_id");

  const wrongHidExpand = await proc.call("kdna.expand", {
    handle_id: issuedHandle.handle_id,
    artifact_digest: digestB,
    budget_bytes: 100000,
  });
  assert.equal(wrongHidExpand.result.isError, true);
  assert.equal(decoded(wrongHidExpand).code, "MCP_ARTIFACT_DIGEST_MISMATCH");

  const okHidExpand = await proc.call("kdna.expand", {
    handle_id: issuedHandle.handle_id,
    artifact_digest: digestA,
    budget_bytes: 100000,
  });
  assert.notEqual(okHidExpand.result.isError, true, JSON.stringify(okHidExpand));
  assert.equal(decoded(okHidExpand).attested.A, digestA);

  const ambigTargetExpand = await proc.call("kdna.expand", {
    expand_target: `${issuedHandle.target.kind}:${issuedHandle.target.id}`,
    budget_bytes: 100000,
  });
  assert.equal(ambigTargetExpand.result.isError, true);
  assert.equal(decoded(ambigTargetExpand).code, "MCP_ASSET_SELECTION_REQUIRED");

  const okTargetExpand = await proc.call("kdna.expand", {
    expand_target: `${issuedHandle.target.kind}:${issuedHandle.target.id}`,
    asset_id: "asset:bytes",
    artifact_digest: digestA,
    budget_bytes: 100000,
  });
  assert.notEqual(okTargetExpand.result.isError, true, JSON.stringify(okTargetExpand));
  assert.equal(decoded(okTargetExpand).attested.A, digestA);

  await proc.call("kdna.cancel");
  const done = await proc.close();
  assert.equal(done.code, 0, done.stderr);
});
