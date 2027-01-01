import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { makeCanonicalTempRoot } from "./support/canonical-temp-root.mjs";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const MCP_ROOT = path.resolve(TEST_DIR, "..");
const SERVER = process.env.KDNA_MCP_TEST_SERVER || path.join(MCP_ROOT, "bin/kdna-mcp.mjs");
const FIXTURES = process.env.KDNA_PUBLIC_FIXTURES || path.join(MCP_ROOT, "test/fixtures/public-read-native");

function launchMcp(t, argv) {
  const temporary = makeCanonicalTempRoot("prompt-cache-mcp-");
  const tmp = path.join(temporary, "tmp");
  fs.mkdirSync(tmp, { mode: 0o700 });
  const child = spawn(process.execPath, [SERVER, ...argv], {
    cwd: MCP_ROOT,
    env: { ...process.env, TMPDIR: tmp },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  let pendingText = "";
  let seq = 0;
  let final = null;
  const waiting = new Map();
  const exited = new Promise(resolve => child.once("close", (code, signal) => {
    final = { code, signal };
    for (const waiter of waiting.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error("MCP exited before response: " + stderr));
    }
    waiting.clear();
    resolve(final);
  }));
  child.stdin.on("error", () => undefined);
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", chunk => { stderr += chunk; });
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", chunk => {
    pendingText += chunk;
    let nl;
    while ((nl = pendingText.indexOf("\n")) !== -1) {
      const line = pendingText.slice(0, nl);
      pendingText = pendingText.slice(nl + 1);
      const msg = JSON.parse(line);
      const waiter = waiting.get(msg.id);
      if (waiter) {
        waiting.delete(msg.id);
        clearTimeout(waiter.timer);
        waiter.resolve(msg);
      }
    }
  });
  function send(message) {
    const id = message.id ?? ++seq;
    const payload = { ...message, id };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(new Error("MCP response timeout: " + stderr));
      }, 15000);
      waiting.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify(payload) + "\n");
    });
  }
  const api = {
    rpc: (method, params = {}) => send({ jsonrpc: "2.0", method, params }),
    call: (name, args = {}) => send({ jsonrpc: "2.0", method: "tools/call", params: { name, arguments: args } }),
    notify: (method, params = {}) => {
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
    },
    async init() {
      const res = await this.rpc("initialize", {
        protocolVersion: "2026-07-28",
        capabilities: {},
        clientInfo: { name: "prompt-cache-prefix-test", version: "1.0.0" },
      });
      assert.equal(res.error, undefined, JSON.stringify(res));
      this.notify("notifications/initialized");
      return res;
    },
    async close(expected = 0) {
      if (!final) child.stdin.end();
      const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
      const exit = await exited;
      clearTimeout(timer);
      if (expected !== null) assert.equal(exit.code, expected, stderr);
      assert.deepEqual(fs.readdirSync(tmp), [], "private snapshots must be cleaned up");
      return exit;
    },
  };
  t.after(async () => {
    try { await api.close(null); } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
  });
  return api;
}

function sharedPrefixByteCount(textA, textB) {
  const bufA = Buffer.from(textA, "utf8");
  const bufB = Buffer.from(textB, "utf8");
  const limit = Math.min(bufA.length, bufB.length);
  let idx = 0;
  while (idx < limit && bufA[idx] === bufB[idx]) idx++;
  return { prefixBytes: idx, totalBytesA: bufA.length, totalBytesB: bufB.length };
}

function assertTrailingVolatilePrefix(label, textA, textB, { minPrefixRatio = 0.9, requireByteIdenticalUpToRequestId = true, expectedTailKeys = ["request_id", "snapshot_id"] } = {}) {
  const objA = JSON.parse(textA);
  const objB = JSON.parse(textB);
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);

  assert.deepEqual(keysA.slice(-expectedTailKeys.length), expectedTailKeys, `${label}: ${expectedTailKeys.join(",")} must be the very last keys (got ${keysA.slice(-4).join(",")})`);
  assert.deepEqual(keysB.slice(-expectedTailKeys.length), expectedTailKeys, `${label}: ${expectedTailKeys.join(",")} must be the very last keys on call 2`);
  assert.notEqual(objA.request_id, objB.request_id, `${label}: calls must emit distinct request_id values`);

  const reqIdxA = textA.indexOf('"request_id"');
  const reqIdxB = textB.indexOf('"request_id"');
  assert.ok(reqIdxA > 0, `${label}: missing "request_id" key in serialized output`);
  if (requireByteIdenticalUpToRequestId) {
    assert.equal(reqIdxA, reqIdxB, `${label}: "request_id" offset must match across calls`);
    assert.equal(
      textA.slice(0, reqIdxA),
      textB.slice(0, reqIdxB),
      `${label}: serialized JSON must be 100% byte-identical up to "request_id"`,
    );
  }

  const { prefixBytes, totalBytesA } = sharedPrefixByteCount(textA, textB);
  const ratio = prefixBytes / totalBytesA;
  assert.ok(
    ratio >= minPrefixRatio,
    `${label}: expected shared deterministic prefix >= ${(minPrefixRatio * 100).toFixed(1)}%, got ${(ratio * 100).toFixed(2)}% (${prefixBytes}/${totalBytesA} B)`,
  );
  return { prefixBytes, totalBytes: totalBytesA, ratio };
}

test("kdna.catalog and kdna.read emit trailing volatile UUIDs with 100% byte-identical prefix up to request_id (>= 90% UTF-8 bytes)", async t => {
  const tempDir = makeCanonicalTempRoot("prompt-cache-single-");
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  const assetPath = path.join(tempDir, "graph-cross.kdna");
  fs.copyFileSync(path.join(FIXTURES, "graph-cross.kdna"), assetPath);

  const s = launchMcp(t, ["--asset", assetPath, "--allow-read"]);
  await s.init();

  const catRes1 = await s.call("kdna.catalog", {});
  const catRes2 = await s.call("kdna.catalog", {});
  assert.notEqual(catRes1.result?.isError, true, JSON.stringify(catRes1));
  assert.notEqual(catRes2.result?.isError, true, JSON.stringify(catRes2));
  const catText1 = catRes1.result.content[0].text;
  const catText2 = catRes2.result.content[0].text;
  assertTrailingVolatilePrefix("kdna.catalog", catText1, catText2);

  const readRes1 = await s.call("kdna.read", { judgment_ids: ["j:1"] });
  const readRes2 = await s.call("kdna.read", { judgment_ids: ["j:1"] });
  assert.notEqual(readRes1.result?.isError, true, JSON.stringify(readRes1));
  assert.notEqual(readRes2.result?.isError, true, JSON.stringify(readRes2));
  assertTrailingVolatilePrefix("kdna.read(j:1)", readRes1.result.content[0].text, readRes2.result.content[0].text);

  const readWithHandle1 = await s.call("kdna.read", { judgment_ids: ["j:0"] });
  const readWithHandle2 = await s.call("kdna.read", { judgment_ids: ["j:0"] });
  assert.notEqual(readWithHandle1.result?.isError, true, JSON.stringify(readWithHandle1));
  assert.notEqual(readWithHandle2.result?.isError, true, JSON.stringify(readWithHandle2));
  assertTrailingVolatilePrefix(
    "kdna.read(j:0)",
    readWithHandle1.result.content[0].text,
    readWithHandle2.result.content[0].text,
    { requireByteIdenticalUpToRequestId: false },
  );

  await s.close();
});

test("kdna.overview, kdna.expand, and resources/read emit trailing volatile UUIDs with >= 90% shared prefix", async t => {
  const tempDir = makeCanonicalTempRoot("prompt-cache-ov-exp-");
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  const assetPath = path.join(tempDir, "graph-cross.kdna");
  fs.copyFileSync(path.join(FIXTURES, "graph-cross.kdna"), assetPath);

  const s = launchMcp(t, ["--asset", assetPath, "--allow-read"]);
  await s.init();

  const ov1 = await s.call("kdna.overview", {});
  const ov2 = await s.call("kdna.overview", {});
  assert.notEqual(ov1.result?.isError, true, JSON.stringify(ov1));
  assert.notEqual(ov2.result?.isError, true, JSON.stringify(ov2));
  assertTrailingVolatilePrefix("kdna.overview", ov1.result.content[0].text, ov2.result.content[0].text);

  const exp1 = await s.call("kdna.expand", { expand_target: "judgment:j:1", budget_bytes: 1000000 });
  const exp2 = await s.call("kdna.expand", { expand_target: "judgment:j:1", budget_bytes: 1000000 });
  assert.notEqual(exp1.result?.isError, true, JSON.stringify(exp1));
  assert.notEqual(exp2.result?.isError, true, JSON.stringify(exp2));
  assertTrailingVolatilePrefix("kdna.expand", exp1.result.content[0].text, exp2.result.content[0].text);

  const listRes = await s.rpc("resources/list", {});
  assert.equal(listRes.error, undefined, JSON.stringify(listRes));
  for (const resource of listRes.result.resources) {
    const res1 = await s.rpc("resources/read", { uri: resource.uri });
    const res2 = await s.rpc("resources/read", { uri: resource.uri });
    assert.equal(res1.error, undefined, JSON.stringify(res1));
    assert.equal(res2.error, undefined, JSON.stringify(res2));
    assertTrailingVolatilePrefix(
      `resources/read(${resource.uri})`,
      res1.result.contents[0].text,
      res2.result.contents[0].text,
    );
  }

  await s.close();
});

test("multi-asset kdna.catalog (catalog_all) and view:overview (overview_all) hoist volatile keys to trailing tail with 0 B budget drift under degrade", async t => {
  const tempDir = makeCanonicalTempRoot("prompt-cache-multi-");
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  const assetA = path.join(tempDir, "graph-cross.kdna");
  const assetB = path.join(tempDir, "graph-asset.kdna");
  fs.copyFileSync(path.join(FIXTURES, "graph-cross.kdna"), assetA);
  fs.copyFileSync(path.join(FIXTURES, "graph-asset.kdna"), assetB);

  const s = launchMcp(t, ["--asset", assetA, "--asset", assetB, "--allow-read"]);
  await s.init();

  const catAll1 = await s.call("kdna.catalog", {});
  const catAll2 = await s.call("kdna.catalog", {});
  assert.notEqual(catAll1.result?.isError, true, JSON.stringify(catAll1));
  assert.notEqual(catAll2.result?.isError, true, JSON.stringify(catAll2));
  const catText1 = catAll1.result.content[0].text;
  const catText2 = catAll2.result.content[0].text;
  const parsedCat1 = JSON.parse(catText1);
  assert.equal(parsedCat1.status, "catalog_all");
  assert.equal(parsedCat1.assets.length, 2);
  assert.equal(parsedCat1.snapshot_ids.length, 2);
  assert.ok(parsedCat1.routing_summary?.routing_guidance?.multi_asset_safety_gate);
  assert.deepEqual(
    parsedCat1.routing_summary?.routing_guidance?.zero_selection_states,
    ["out_of_domain", "asset_metadata_only"],
  );
  assertTrailingVolatilePrefix("catalog_all (whole payload)", catText1, catText2, {
    minPrefixRatio: 0.9,
    expectedTailKeys: ["request_id", "snapshot_ids"],
  });
  for (let i = 0; i < parsedCat1.assets.length; i++) {
    assert.equal(Object.hasOwn(parsedCat1.assets[i].catalog, "request_id"), false);
    assert.equal(Object.hasOwn(parsedCat1.assets[i].catalog, "snapshot_id"), false);
    assert.equal(Object.hasOwn(parsedCat1.assets[i].catalog, "precedence_notice"), false);
  }

  const ovAll1 = await s.call("kdna.catalog", { view: "overview" });
  const ovAll2 = await s.call("kdna.catalog", { view: "overview" });
  assert.notEqual(ovAll1.result?.isError, true, JSON.stringify(ovAll1));
  assert.notEqual(ovAll2.result?.isError, true, JSON.stringify(ovAll2));
  const ovText1 = ovAll1.result.content[0].text;
  const ovText2 = ovAll2.result.content[0].text;
  const parsedOv1 = JSON.parse(ovText1);
  assert.equal(parsedOv1.status, "overview_all");
  assert.equal(parsedOv1.assets.length, 2);
  assert.equal(parsedOv1.snapshot_ids.length, 2);
  assertTrailingVolatilePrefix("overview_all (whole payload)", ovText1, ovText2, {
    minPrefixRatio: 0.9,
    expectedTailKeys: ["request_id", "snapshot_ids"],
  });
  for (let i = 0; i < parsedOv1.assets.length; i++) {
    assert.equal(Object.hasOwn(parsedOv1.assets[i].overview, "request_id"), false);
    assert.equal(Object.hasOwn(parsedOv1.assets[i].overview, "snapshot_id"), false);
    assert.equal(Object.hasOwn(parsedOv1.assets[i].overview, "precedence_notice"), false);
  }

  // 1. Trigger genuine degrade (with truncation_diagnostic & exact 0 B floor retry) on a self-contained
  //    fixture carrying >1 KiB of strippable auxiliary summary/reasons so floor_bytes << untruncated_bytes
  //    under both published 0.14.0 and staged Wave 3 + Phase 0 kdna-read.
  const degradeDraftPath = path.join(tempDir, "rich-aux.draft.json");
  const degradeAssetPath = path.join(tempDir, "rich-aux.kdna");
  fs.writeFileSync(degradeDraftPath, JSON.stringify({
    format: "kdna.draft/1",
    asset: {
      id: "prompt-cache-degrade-test",
      title: "Prompt Cache Degrade Test",
      summary: "Auxiliary overview context for degrade verification. ".repeat(20).trim(),
      version: "1.0.0",
      language: "en",
    },
    actors: [{ id: "author", name: "Test Author" }],
    scope: "Testing degraded compact MCP prompt-cache prefix stability with strippable auxiliary fields.",
    highest_question: "How should degraded compact reads preserve safety floors and trailing volatile IDs?",
    judgments: [
      {
        id: "j:rich",
        focus: "How should safety limits remain intact when auxiliary prose is trimmed?",
        statement: "Preserve core statement, boundaries, and conflict brakes intact while trimming auxiliary prose under tight budgets.",
        applies_when: "When a caller passes budget_strategy degrade with a tight byte limit.",
        reasons: [
          "Auxiliary reasoning detail that can be safely shed under tier 3 budget pressure. ".repeat(6).trim(),
          "Additional explanatory rationale retained in full reads and shed during degrade. ".repeat(6).trim(),
        ],
        boundaries: ["Never drop core boundaries or conflict brakes to fit a tight byte budget."],
        misuse: ["Silently discarding safety limits instead of failing closed when below floor."],
      },
    ],
  }, null, 2));
  const cliEntry = path.resolve(MCP_ROOT, "node_modules/@aikdna/kdna-cli/src/cli.js");
  const created = spawnSync(process.execPath, [cliEntry, "create", "--draft", degradeDraftPath, "--output", degradeAssetPath, "--allow-create"], { encoding: "utf8" });
  assert.equal(created.status, 0, created.stderr || created.stdout);

  const sDeg = launchMcp(t, ["--asset", degradeAssetPath, "--allow-read"]);
  await sDeg.init();
  const floorProbe = await sDeg.call("kdna.read", {
    judgment_ids: ["j:rich"],
    budget_bytes: 500,
    budget_strategy: "degrade",
  });
  assert.equal(floorProbe.result?.isError, true, JSON.stringify(floorProbe));
  const probeObj = JSON.parse(floorProbe.result.content[0].text);
  assert.equal(probeObj.code, "READ_BUDGET_INSUFFICIENT");
  const readDegradeBudget = Number(probeObj.budget?.floor_bytes);
  assert.ok(Number.isSafeInteger(readDegradeBudget) && readDegradeBudget > 500, JSON.stringify(probeObj));
  const degradedRead1 = await sDeg.call("kdna.read", {
    judgment_ids: ["j:rich"],
    budget_bytes: readDegradeBudget,
    budget_strategy: "degrade",
  });
  const degradedRead2 = await sDeg.call("kdna.read", {
    judgment_ids: ["j:rich"],
    budget_bytes: readDegradeBudget,
    budget_strategy: "degrade",
  });
  assert.notEqual(degradedRead1.result?.isError, true, JSON.stringify(degradedRead1));
  assert.notEqual(degradedRead2.result?.isError, true, JSON.stringify(degradedRead2));
  const degradedReadText1 = degradedRead1.result.content[0].text;
  const degradedReadText2 = degradedRead2.result.content[0].text;
  const degradedReadBytes1 = Buffer.byteLength(degradedReadText1, "utf8");
  assert.ok(
    degradedReadBytes1 <= readDegradeBudget,
    `degraded kdna.read exceeded budget: ${degradedReadBytes1} > ${readDegradeBudget}`,
  );
  const degradedReadObj1 = JSON.parse(degradedReadText1);
  assert.equal(degradedReadObj1.truncation_diagnostic?.code, "READ_COMPACT_DEGRADED");
  assert.deepEqual(
    Object.keys(degradedReadObj1).slice(-3),
    ["truncation_diagnostic", "request_id", "snapshot_id"],
    `degraded kdna.read must end with truncation_diagnostic, request_id, snapshot_id; got ${JSON.stringify(Object.keys(degradedReadObj1).slice(-5))}`,
  );
  assertTrailingVolatilePrefix("degraded kdna.read(j:rich)", degradedReadText1, degradedReadText2, {
    minPrefixRatio: 0.90,
  });
  await sDeg.close();

  // 2. Verify catalog_all degrade either fits budget with trailing volatile keys OR fails closed
  //    with an honest aggregated floor_bytes > limit_bytes (never a single-slot floor < limit_bytes).
  const fullCatBytes = Buffer.byteLength(catAll1.result.content[0].text, "utf8");
  const degradeBudget = fullCatBytes - 10;
  const degradedRes = await s.call("kdna.catalog", { budget_bytes: degradeBudget, budget_strategy: "degrade" });
  const degradedText = degradedRes.result.content[0].text;
  const degradedObj = JSON.parse(degradedText);
  if (degradedRes.result?.isError === true) {
    assert.equal(degradedObj.code, "READ_BUDGET_INSUFFICIENT");
    assert.ok(
      Number(degradedObj.budget?.floor_bytes) > degradeBudget,
      `catalog_all floor_bytes (${degradedObj.budget?.floor_bytes}) must exceed limit_bytes (${degradeBudget})`,
    );
  } else {
    assert.ok(
      Buffer.byteLength(degradedText, "utf8") <= degradeBudget,
      `degraded catalog_all exceeded budget: ${Buffer.byteLength(degradedText, "utf8")} > ${degradeBudget}`,
    );
    assert.deepEqual(
      Object.keys(degradedObj).slice(-2),
      ["request_id", "snapshot_ids"],
      "degraded catalog_all must end with trailing request_id, snapshot_ids",
    );
    for (let i = 0; i < degradedObj.assets.length; i++) {
      assert.equal(Object.hasOwn(degradedObj.assets[i].catalog, "request_id"), false);
      assert.equal(Object.hasOwn(degradedObj.assets[i].catalog, "snapshot_id"), false);
    }
  }

  // 3. Always assert honest aggregated floor_bytes > limit_bytes when catalog_all budget is too small
  const tinyBudget = 1200;
  const rejectedCat = await s.call("kdna.catalog", { budget_bytes: tinyBudget, budget_strategy: "degrade" });
  assert.equal(rejectedCat.result?.isError, true);
  const rejectedObj = JSON.parse(rejectedCat.result.content[0].text);
  assert.equal(rejectedObj.code, "READ_BUDGET_INSUFFICIENT");
  assert.ok(
    Number(rejectedObj.budget?.floor_bytes) > tinyBudget,
    `rejected catalog_all floor_bytes (${rejectedObj.budget?.floor_bytes}) must exceed limit_bytes (${tinyBudget})`,
  );

  await s.close();
});

test("cross-session kdna.catalog and kdna.read stay 100% byte-identical up to request_id even when both request_id and snapshot_id change", async t => {
  const tempDir = makeCanonicalTempRoot("prompt-cache-cross-session-");
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  const assetPath = path.join(tempDir, "graph-cross.kdna");
  fs.copyFileSync(path.join(FIXTURES, "graph-cross.kdna"), assetPath);

  const s1 = launchMcp(t, ["--asset", assetPath, "--allow-read"]);
  const s2 = launchMcp(t, ["--asset", assetPath, "--allow-read"]);
  await s1.init();
  await s2.init();

  const cat1 = await s1.call("kdna.catalog", {});
  const cat2 = await s2.call("kdna.catalog", {});
  const catText1 = cat1.result.content[0].text;
  const catText2 = cat2.result.content[0].text;
  assert.notEqual(JSON.parse(catText1).snapshot_id, JSON.parse(catText2).snapshot_id);
  assertTrailingVolatilePrefix("cross-session kdna.catalog", catText1, catText2);

  const read1 = await s1.call("kdna.read", { judgment_ids: ["j:1"] });
  const read2 = await s2.call("kdna.read", { judgment_ids: ["j:1"] });
  const readText1 = read1.result.content[0].text;
  const readText2 = read2.result.content[0].text;
  assert.notEqual(JSON.parse(readText1).snapshot_id, JSON.parse(readText2).snapshot_id);
  assertTrailingVolatilePrefix("cross-session kdna.read(j:1)", readText1, readText2);

  await s1.close();
  await s2.close();
});

test("F-10 multi-asset MCP kdna.catalog achieves >=99.0% cross-session shared prefix vs <50% naive concat and passes 16-way concurrency", async t => {
  const realFiles = (process.env.KDNA_TEST_REAL_TRIO || "")
    .split(",")
    .map(p => p.trim())
    .filter(Boolean);
  const hasRealTrio = realFiles.length === 3 && realFiles.every(f => fs.existsSync(f));
  const tempDir = makeCanonicalTempRoot("prompt-cache-f10-3asset-");
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  let boundFiles;
  if (hasRealTrio) {
    boundFiles = realFiles.map((src, idx) => {
      const dst = path.join(tempDir, `real-${idx}-${path.basename(src)}`);
      fs.copyFileSync(src, dst);
      return dst;
    });
  } else {
    const cliEntry = path.resolve(MCP_ROOT, "node_modules/@aikdna/kdna-cli/src/cli.js");
    boundFiles = [0, 1, 2].map(idx => {
      const draftPath = path.join(tempDir, `synth-${idx}.draft.json`);
      const outPath = path.join(tempDir, `synth-${idx}.kdna`);
      const judgments = Array.from({ length: 42 }, (_, j) => ({
        id: j === 0 ? `bound:safety-${idx}` : `j:${idx}-${j}`,
        focus: j === 0 ? `When should safety brake ${idx} stop execution?` : `How should asset ${idx} resolve case ${j}?`,
        statement: `Deterministic authoritative policy text for asset ${idx} item ${j} providing realistic catalog sizing. `.repeat(2).trim(),
        applies_when: j === 0
          ? `When a turn triggers a safety boundary or hard stop in asset ${idx}.`
          : `When handling standard scenario ${j} in asset ${idx}.`,
        ...(j === 0 ? { boundaries: ["Never bypass this safety brake."] } : {}),
      }));
      fs.writeFileSync(draftPath, JSON.stringify({
        format: "kdna.draft/1",
        asset: {
          id: `f10-synth-${idx}`,
          title: `F10 Synth Asset ${idx}`,
          summary: `Deterministic synthetic asset ${idx} for F-10 multi-asset catalog prefix verification.`,
          version: "1.0.0",
          language: "en",
        },
        actors: [{ id: "author", name: "Synth Author" }],
        scope: `Authoritative scope for F10 synthetic asset ${idx}.`,
        highest_question: `What governs F10 synthetic asset ${idx}?`,
        judgments,
      }));
      const created = spawnSync(process.execPath, [cliEntry, "create", "--draft", draftPath, "--output", outPath, "--allow-create"], { encoding: "utf8" });
      assert.equal(created.status, 0, created.stderr || created.stdout);
      return outPath;
    });
  }

  const argv = boundFiles.flatMap(f => ["--asset", f]).concat(["--allow-read"]);
  const s1 = launchMcp(t, argv);
  const s2 = launchMcp(t, argv);
  await s1.init();
  await s2.init();

  const unified1 = await s1.call("kdna.catalog", {});
  const unified2 = await s2.call("kdna.catalog", {});
  assert.notEqual(unified1.result?.isError, true, JSON.stringify(unified1));
  assert.notEqual(unified2.result?.isError, true, JSON.stringify(unified2));
  const uText1 = unified1.result.content[0].text;
  const uText2 = unified2.result.content[0].text;
  const uObj1 = JSON.parse(uText1);
  const uObj2 = JSON.parse(uText2);
  assert.equal(uObj1.status, "catalog_all");
  assert.equal(uObj1.assets.length, 3);
  assert.equal(uObj1.snapshot_ids.length, 3);
  assert.notDeepEqual(uObj1.snapshot_ids, uObj2.snapshot_ids);
  assertTrailingVolatilePrefix("F-10 3-asset cross-session kdna.catalog", uText1, uText2, {
    minPrefixRatio: 0.99,
    expectedTailKeys: ["request_id", "snapshot_ids"],
  });

  // Negative control: naive concatenation of 3 separate single-asset catalogs breaks prefix at asset 0 tail (< 50%)
  const assetIds = uObj1.assets.map(a => a.asset_id);
  const naiveParts1 = [];
  const naiveParts2 = [];
  for (const aid of assetIds) {
    const r1 = await s1.call("kdna.catalog", { asset_id: aid });
    const r2 = await s2.call("kdna.catalog", { asset_id: aid });
    assert.notEqual(r1.result?.isError, true, JSON.stringify(r1));
    assert.notEqual(r2.result?.isError, true, JSON.stringify(r2));
    naiveParts1.push(r1.result.content[0].text);
    naiveParts2.push(r2.result.content[0].text);
  }
  const naiveConcat1 = naiveParts1.join("\n");
  const naiveConcat2 = naiveParts2.join("\n");
  const naivePrefix = sharedPrefixByteCount(naiveConcat1, naiveConcat2);
  const naiveRatio = naivePrefix.prefixBytes / naivePrefix.totalBytesA;
  assert.ok(
    naiveRatio < 0.50,
    `naive 3-asset concatenation should drop below 50% shared prefix, got ${(naiveRatio * 100).toFixed(2)}%`,
  );

  // 16-way concurrent multi-asset kdna.catalog stress test: 0 errors, 0 cross-bleed, identical static prefix
  const concurrent = await Promise.all(Array.from({ length: 16 }, () => s1.call("kdna.catalog", {})));
  const seenReqIds = new Set();
  const expectedPrefix = uText1.slice(0, uText1.indexOf('"request_id"'));
  for (let i = 0; i < concurrent.length; i++) {
    assert.notEqual(concurrent[i].result?.isError, true, `concurrent call ${i} failed`);
    const txt = concurrent[i].result.content[0].text;
    const obj = JSON.parse(txt);
    assert.equal(obj.assets.length, 3);
    assert.deepEqual(obj.assets.map(a => a.asset_id), assetIds);
    assert.deepEqual(Object.keys(obj).slice(-2), ["request_id", "snapshot_ids"]);
    assert.equal(seenReqIds.has(obj.request_id), false, `duplicate request_id on concurrent call ${i}`);
    seenReqIds.add(obj.request_id);
    assert.equal(txt.slice(0, txt.indexOf('"request_id"')), expectedPrefix, `concurrent call ${i} prefix drift`);
  }

  await s1.close();
  await s2.close();
});
