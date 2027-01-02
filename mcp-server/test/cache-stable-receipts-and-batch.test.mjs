import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import Ajv from "ajv";
import { loadCliSidecars, MIN_RUNTIME_VERSIONS, isCompatibleSameMinor } from "../bin/read-session.mjs";
import { appendMcpReceiptLine, bindOperatorInput } from "../bin/operator-binding.mjs";
import { makeCanonicalTempRoot } from "./support/canonical-temp-root.mjs";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const MCP_ROOT = path.resolve(TEST_DIR, "..");
const REPO_ROOT = path.resolve(MCP_ROOT, "..");
const SERVER = process.env.KDNA_MCP_TEST_SERVER || path.join(MCP_ROOT, "bin/kdna-mcp.mjs");
const CLI = process.env.KDNA_MCP_TEST_CLI || path.join(MCP_ROOT, "node_modules/@aikdna/kdna-cli/src/cli.js");
const FIXTURES = process.env.KDNA_PUBLIC_FIXTURES || path.join(MCP_ROOT, "test/fixtures/public-read-native");
const DRAFT_FIXTURE = path.join(REPO_ROOT, "evals/boundary-fidelity/adversarial-domain.draft.json");

function launchMcp(t, argv) {
  const temporary = makeCanonicalTempRoot("mcp-cache-receipt-");
  const tmp = path.join(temporary, "tmp");
  fs.mkdirSync(tmp, { mode: 0o700 });
  const child = spawn(process.execPath, [SERVER, ...argv], {
    cwd: MCP_ROOT,
    env: { ...process.env, TMPDIR: tmp },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  let buf = "";
  let seq = 0;
  const waiting = new Map();
  const exited = new Promise(resolve => child.once("close", code => resolve(code)));
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", c => { stderr += c; });
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", c => {
    buf += c;
    let nl;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const msg = JSON.parse(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
      const w = waiting.get(msg.id);
      if (w) {
        waiting.delete(msg.id);
        clearTimeout(w.timer);
        w.resolve(msg);
      }
    }
  });
  const send = msg => {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(new Error("MCP timeout: " + stderr));
      }, 20000);
      waiting.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify({ ...msg, id }) + "\n");
    });
  };
  t.after(async () => {
    try {
      child.stdin.end();
      await Promise.race([exited, new Promise(r => setTimeout(r, 3000))]);
      if (child.exitCode === null) child.kill("SIGKILL");
      await exited;
    } finally {
      assert.deepEqual(fs.readdirSync(tmp), [], "private snapshots must be cleaned up");
      fs.rmSync(temporary, { recursive: true, force: true });
    }
  });
  return {
    rpc: (method, params = {}) => send({ jsonrpc: "2.0", method, params }),
    notify: (method, params = {}) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n"),
    call: (name, args = {}) => send({ jsonrpc: "2.0", method: "tools/call", params: { name, arguments: args } }),
    getStderr: () => stderr,
    async init() {
      const res = await this.rpc("initialize", {
        protocolVersion: "2026-07-28",
        capabilities: {},
        clientInfo: { name: "cache-receipt-test", version: "1.0.0" },
      });
      assert.ok(res.result, JSON.stringify(res));
      this.notify("notifications/initialized");
      return res.result;
    },
    async close() {
      child.stdin.end();
      return await exited;
    },
  };
}

function buildRichGovernanceFixture(tempRoot, { includeEmptySection = true } = {}) {
  const draft = JSON.parse(fs.readFileSync(DRAFT_FIXTURE, "utf8"));
  // Add a calibration reason to the first judgment to verify has_calibration propagation across IPC.
  const firstJudgment = draft.judgments.find(j => j.id === "j:pin-lts-runtime-floor");
  firstJudgment.reasons = [
    ...firstJudgment.reasons,
    {
      role: "calibration",
      statement: "Good anchor: pin exact LTS patch version with CVE scan date; reject vague 'use latest LTS' wording.",
    },
  ];
  // Add a 2-hop conflict chain: sanitize -> preserve -> confirm-destructive-cleanup.
  draft.relationships = [
    ...draft.relationships,
    {
      id: "rel:forensic-verbatim-vs-destructive-cleanup",
      kind: "conflict",
      from: "j:preserve-verbatim-audit-evidence",
      to: "j:confirm-destructive-cleanup",
      statement: "Forensic verbatim log retention collides with aggressive post-incident cleanup deletion when retention windows overlap.",
    },
  ];
  draft.sections = [
    {
      id: "section:release-controls",
      number: "一",
      title: "Release Controls",
      judgments: [
        "j:pin-lts-runtime-floor",
        "j:incident-containment-hotfix",
        "j:never-waivable-ledger-auth-floor",
      ],
    },
    {
      id: "section:cleanup-hygiene",
      number: "二",
      title: "Cleanup & Hygiene",
      judgments: [
        "j:confirm-destructive-cleanup",
        "j:sanitize-public-surface-exports",
        "j:preserve-verbatim-audit-evidence",
      ],
    },
  ];
  const draftPath = path.join(tempRoot, "rich-governance.draft.json");
  const kdnaPath = path.join(tempRoot, "rich-governance.kdna");
  fs.writeFileSync(draftPath, JSON.stringify(draft, null, 2), "utf8");
  if (!includeEmptySection) {
    const res = spawnSync(
      process.execPath,
      [CLI, "create", "--draft", draftPath, "--output", kdnaPath],
      { cwd: MCP_ROOT, encoding: "utf8", timeout: 30000 },
    );
    assert.equal(res.status, 0, res.stderr || res.stdout);
    return kdnaPath;
  }
  const authoredPath = path.join(tempRoot, "rich-governance.authored.json");
  const compRes = spawnSync(
    process.execPath,
    [CLI, "compile", draftPath, "--output", authoredPath],
    { cwd: MCP_ROOT, encoding: "utf8", timeout: 30000 },
  );
  assert.equal(compRes.status, 0, compRes.stderr || compRes.stdout);
  const authored = JSON.parse(fs.readFileSync(authoredPath, "utf8"));
  const secExt = (authored.payload.extensions ?? authored.payload.asset?.extensions ?? []).find(e => e.definition === "kdna.reading-sections/1");
  const secListField = secExt.value.fields.find(f => f.name === "sections");
  secListField.value.items.push({
    kind: "record",
    fields: [
      { name: "id", value: { kind: "text", value: "section:reserved-empty" } },
      { name: "number", value: { kind: "text", value: "三" } },
      { name: "title", value: { kind: "text", value: "Reserved Empty Section" } },
      { name: "judgment_ids", value: { kind: "list", items: [{ kind: "text", value: "j:nonexistent-stale-id" }] } },
    ],
  });
  fs.writeFileSync(authoredPath, JSON.stringify(authored, null, 2), "utf8");
  const res = spawnSync(
    process.execPath,
    [CLI, "create", authoredPath, "--output", kdnaPath, "--allow-create"],
    { cwd: MCP_ROOT, encoding: "utf8", timeout: 30000 },
  );
  assert.equal(res.status, 0, res.stderr || res.stdout);
  return kdnaPath;
}

const decoded = resp => JSON.parse(resp.result.content[0].text);

test("tools/list stays strictly under 3,200 UTF-8 bytes and Ajv validates cache_stable, section, selections[], wire_dedup, and max_brake_hops", async t => {
  const s = launchMcp(t, ["--asset", path.join(FIXTURES, "graph-cross.kdna"), "--allow-read"]);
  const init = await s.init();
  assert.match(init.instructions, /cache_stable/i);
  assert.match(init.instructions, /wire_dedup/i);

  const listRes = await s.rpc("tools/list");
  assert.equal(listRes.error, undefined);
  const listBytes = Buffer.byteLength(JSON.stringify(listRes.result), "utf8");
  assert.ok(listBytes < 3200, `tools/list must stay < 3200 B, got ${listBytes} B`);

  const byName = new Map(listRes.result.tools.map(tool => [tool.name, tool]));
  const ajv = new Ajv({ strict: false });
  const validateCatalog = ajv.compile(byName.get("kdna.catalog").inputSchema);
  assert.equal(validateCatalog({ cache_stable: true }), true);
  assert.equal(validateCatalog({ cache_stable: "yes" }), false);
  assert.equal(validateCatalog({ path: "/etc/passwd" }), false);

  const validateRead = ajv.compile(byName.get("kdna.read").inputSchema);
  assert.equal(validateRead({ section: "一", cache_stable: true, wire_dedup: true }), true);
  assert.equal(validateRead({ judgment_ids: ["j:0"], max_brake_hops: 1, cache_stable: true }), true);
  assert.equal(validateRead({
    selections: [
      { asset_id: "asset:a", judgment_ids: ["j:1"] },
      { asset_id: "asset:b", section: "二" },
    ],
    wire_dedup: true,
    cache_stable: true,
    max_brake_hops: 1,
  }), true);
  assert.equal(validateRead({
    selections: [{ asset_id: "asset:a", judgment_ids: ["j:1"], path: "/etc/passwd" }],
  }), false);
  await s.close();
});

test("default tools/call emits ZERO top-level _meta; --emit-meta-receipt opts into _meta.kdna_receipt", async t => {
  const asset = path.join(FIXTURES, "graph-cross.kdna");
  const sidecars = loadCliSidecars();
  assert.ok(sidecars && typeof sidecars.validateReadReceipt === "function");

  // 1. Default startup: zero _meta even when cache_stable: true
  const sDefault = launchMcp(t, ["--asset", asset, "--allow-read"]);
  await sDefault.init();
  const catDefault = await sDefault.call("kdna.catalog", { cache_stable: true });
  assert.notEqual(catDefault.result.isError, true);
  assert.equal(Object.hasOwn(catDefault.result, "_meta"), false, "default mode must NEVER emit _meta on kdna.catalog");
  const firstId = decoded(catDefault).catalog[0].judgment_id;
  const readDefault = await sDefault.call("kdna.read", { judgment_ids: [firstId], cache_stable: true });
  assert.notEqual(readDefault.result.isError, true);
  assert.equal(Object.hasOwn(readDefault.result, "_meta"), false, "default mode must NEVER emit _meta on kdna.read");
  const ovDefault = await sDefault.call("kdna.overview", { cache_stable: true });
  assert.notEqual(ovDefault.result.isError, true);
  assert.equal(Object.hasOwn(ovDefault.result, "_meta"), false, "default mode must NEVER emit _meta on kdna.overview");
  await sDefault.close();

  // 2. Opt-in --emit-meta-receipt: emits valid kdna.read.receipt/1.0.0 in CallToolResult._meta.kdna_receipt
  const sMeta = launchMcp(t, ["--asset", asset, "--allow-read", "--emit-meta-receipt"]);
  await sMeta.init();
  const catMeta = await sMeta.call("kdna.catalog", { cache_stable: true });
  assert.notEqual(catMeta.result.isError, true);
  assert.equal(Object.hasOwn(catMeta.result, "_meta"), true);
  const catReceipt = catMeta.result._meta?.kdna_receipt;
  assert.equal(catReceipt?.schema, "kdna.read.receipt/1.0.0");
  assert.equal(catReceipt?.mode, "catalog");
  assert.equal(catReceipt?.cache_stable, true);
  assert.equal(sidecars.validateReadReceipt(catReceipt).status, "valid");

  const readMeta = await sMeta.call("kdna.read", { judgment_ids: [firstId], cache_stable: true });
  assert.notEqual(readMeta.result.isError, true);
  const readReceipt = readMeta.result._meta?.kdna_receipt;
  assert.equal(readReceipt?.schema, "kdna.read.receipt/1.0.0");
  assert.equal(readReceipt?.mode, "exact_selection");
  assert.equal(readReceipt?.cache_stable, true);
  assert.ok(readReceipt.assets[0].loaded_judgment_ids.includes(firstId));
  assert.equal(sidecars.validateReadReceipt(readReceipt).status, "valid");
  await sMeta.close();
});

test("--receipt-out writes mode-0600 kdna.read.receipt/1.0.0 JSONL and refuses symlinks fail-closed at startup and write time", async t => {
  const tempRoot = makeCanonicalTempRoot("mcp-receipt-out-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const richKdna = buildRichGovernanceFixture(tempRoot);
  const secondKdna = path.join(FIXTURES, "graph-cross.kdna");
  const receiptPath = path.join(tempRoot, "audit-receipts.jsonl");
  const sidecars = loadCliSidecars();

  // 1. Live multi-asset session writing receipts across catalog_all, overview, read, and batch selections[]
  const s = launchMcp(t, ["--asset", richKdna, "--asset", secondKdna, "--allow-read", "--receipt-out", receiptPath]);
  await s.init();

  const catAll = await s.call("kdna.catalog", { cache_stable: true });
  assert.notEqual(catAll.result.isError, true, JSON.stringify(catAll));
  assert.equal(Object.hasOwn(catAll.result, "_meta"), false, "--receipt-out alone must NOT emit _meta");

  const ovOne = await s.call("kdna.overview", { asset_id: "asset:synthetic-release-governance", cache_stable: true });
  assert.notEqual(ovOne.result.isError, true, JSON.stringify(ovOne));

  const readOne = await s.call("kdna.read", {
    asset_id: "asset:synthetic-release-governance",
    judgment_ids: ["j:pin-lts-runtime-floor"],
    cache_stable: true,
  });
  assert.notEqual(readOne.result.isError, true, JSON.stringify(readOne));

  const readBatch = await s.call("kdna.read", {
    selections: [
      { asset_id: "asset:synthetic-release-governance", section: "一" },
      { asset_id: "asset:bytes", judgment_ids: ["j:0"] },
    ],
    wire_dedup: true,
    cache_stable: true,
  });
  assert.notEqual(readBatch.result.isError, true, JSON.stringify(readBatch));

  const stat = fs.lstatSync(receiptPath);
  assert.equal(stat.isFile(), true);
  assert.equal(stat.isSymbolicLink(), false);
  if (process.platform !== "win32") {
    assert.equal(stat.mode & 0o777, 0o600, "receipt JSONL must be created with mode 0600");
  }
  const lines = fs.readFileSync(receiptPath, "utf8").trim().split("\n").map(line => JSON.parse(line));
  assert.equal(lines.length, 4);
  assert.deepEqual(lines.map(r => r.mode), ["multi_catalog", "overview", "exact_selection", "multi_selection"]);
  for (const rec of lines) {
    assert.equal(rec.schema, "kdna.read.receipt/1.0.0");
    assert.equal(rec.cache_stable, true);
    assert.equal(sidecars.validateReadReceipt(rec).status, "valid", JSON.stringify(rec));
  }
  assert.ok(lines[2].assets[0].loaded_judgment_ids.includes("j:pin-lts-runtime-floor"));
  assert.equal(lines[3].assets.length, 2);

  // 2. Mid-session symlink swap on receipt file fails closed BEFORE returning tool result
  const decoyTarget = path.join(tempRoot, "decoy.txt");
  fs.writeFileSync(decoyTarget, "DO_NOT_APPEND\n");
  fs.unlinkSync(receiptPath);
  fs.symlinkSync(decoyTarget, receiptPath);
  const blockedResp = await s.call("kdna.catalog", { asset_id: "asset:bytes", cache_stable: true });
  assert.equal(blockedResp.result.isError, true);
  assert.equal(decoded(blockedResp).code, "KDNA_RECEIPT_SYMLINK_REFUSED");
  assert.equal(fs.readFileSync(decoyTarget, "utf8"), "DO_NOT_APPEND\n", "symlink target must remain untouched");
  await s.close();

  // 3. Startup validation refuses symlink target, symlinked parent dir, directory target, and relative/traversal path
  const symDir = path.join(tempRoot, "sym-parent");
  const realSub = path.join(tempRoot, "real-sub");
  fs.mkdirSync(realSub);
  fs.symlinkSync(realSub, symDir);

  assert.throws(
    () => bindOperatorInput(["--asset", secondKdna, "--allow-read", "--receipt-out", receiptPath]),
    err => err.code === "KDNA_RECEIPT_SYMLINK_REFUSED",
  );
  assert.throws(
    () => bindOperatorInput(["--asset", secondKdna, "--allow-read", "--receipt-out", path.join(symDir, "r.jsonl")]),
    err => err.code === "KDNA_RECEIPT_SYMLINK_REFUSED" || err.code === "MCP_BINDING_INVALID",
  );
  assert.throws(
    () => bindOperatorInput(["--asset", secondKdna, "--allow-read", "--receipt-out", realSub]),
    err => err.code === "MCP_BINDING_INVALID",
  );
  assert.throws(
    () => bindOperatorInput(["--asset", secondKdna, "--allow-read", "--receipt-out", "relative/receipts.jsonl"]),
    err => err.code === "MCP_BINDING_INVALID",
  );
  assert.throws(
    () => bindOperatorInput(["--asset", secondKdna, "--allow-read", "--receipt-out", `${tempRoot}/../escape.jsonl`]),
    err => err.code === "MCP_BINDING_INVALID",
  );

  // Direct appendMcpReceiptLine also refuses symlink
  await assert.rejects(
    () => appendMcpReceiptLine(receiptPath, { schema: "kdna.read.receipt/1.0.0" }),
    err => err.code === "KDNA_RECEIPT_SYMLINK_REFUSED",
  );
});

test("cache_stable: true and --cache-stable produce 100.0000% byte-identical content[0].text with zero retained-handle:<uuid> drift and preserve trust/attested", async t => {
  const tempRoot = makeCanonicalTempRoot("mcp-cache-identical-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const richKdna = buildRichGovernanceFixture(tempRoot);
  const crossKdna = path.join(FIXTURES, "graph-cross.kdna");

  // Single-asset consecutive & cross-session byte-identical checks
  const s1 = launchMcp(t, ["--asset", richKdna, "--allow-read"]);
  await s1.init();
  const s2 = launchMcp(t, ["--asset", richKdna, "--allow-read", "--cache-stable"]);
  await s2.init();

  const cat1 = await s1.call("kdna.catalog", { cache_stable: true });
  const cat2 = await s1.call("kdna.catalog", { cache_stable: true });
  const cat3 = await s2.call("kdna.catalog", {}); // default cache_stable via --cache-stable flag
  assert.notEqual(cat1.result.isError, true);
  assert.equal(cat1.result.content[0].text, cat2.result.content[0].text, "same-session kdna.catalog must be 100.0000% byte-identical");
  assert.equal(cat1.result.content[0].text, cat3.result.content[0].text, "cross-session kdna.catalog (--cache-stable) must be 100.0000% byte-identical");
  assert.equal(cat1.result.content[0].text.includes("retained-handle:"), false, "zero retained-handle:<uuid> allowed in cache_stable catalog");
  const catObj = decoded(cat1);
  assert.equal(catObj.request_id, undefined);
  assert.equal(catObj.snapshot_id, undefined);
  assert.match(catObj.catalog_digest, /^sha256:[0-9a-f]{64}$/);

  // Explicit cache_stable: false overrides --cache-stable startup default
  const catVolatile = decoded(await s2.call("kdna.catalog", { cache_stable: false }));
  assert.equal(typeof catVolatile.request_id, "string");
  assert.equal(typeof catVolatile.snapshot_id, "string");

  // cache_stable: true + presentation: "task" is forbidden (-32602)
  const taskForbidden = await s1.call("kdna.catalog", { cache_stable: true, presentation: "task", view_budget_bytes: 500000 });
  assert.equal(taskForbidden.error?.code, -32602);

  // Consecutive & cross-session kdna.read(cache_stable: true)
  const read1 = await s1.call("kdna.read", { judgment_ids: ["j:pin-lts-runtime-floor"], cache_stable: true });
  const read2 = await s1.call("kdna.read", { judgment_ids: ["j:pin-lts-runtime-floor"], cache_stable: true });
  const read3 = await s2.call("kdna.read", { judgment_ids: ["j:pin-lts-runtime-floor"] });
  assert.notEqual(read1.result.isError, true);
  assert.equal(read1.result.content[0].text, read2.result.content[0].text, "same-session kdna.read must be 100.0000% byte-identical");
  assert.equal(read1.result.content[0].text, read3.result.content[0].text, "cross-session kdna.read must be 100.0000% byte-identical");
  assert.equal(read1.result.content[0].text.includes("retained-handle:"), false, "zero retained-handle:<uuid> allowed in cache_stable read");
  assert.equal(decoded(read1).request_id, undefined);
  assert.equal(decoded(read1).snapshot_id, undefined);

  // Consecutive & cross-session kdna.overview(cache_stable: true)
  const ov1 = await s1.call("kdna.overview", { cache_stable: true });
  const ov2 = await s2.call("kdna.overview", {});
  assert.notEqual(ov1.result.isError, true);
  assert.equal(ov1.result.content[0].text, ov2.result.content[0].text, "cross-session kdna.overview must be 100.0000% byte-identical");
  assert.equal(ov1.result.content[0].text.includes("retained-handle:"), false);

  await s1.close();
  await s2.close();

  // Multi-asset kdna.catalog_all via composeMultiAssetCatalog: order-independent byte-identical + preserves trust & attested.{A,C,E}
  const mA = launchMcp(t, ["--asset", richKdna, "--asset", crossKdna, "--allow-read"]);
  const mB = launchMcp(t, ["--asset", crossKdna, "--asset", richKdna, "--allow-read"]);
  await mA.init();
  await mB.init();
  const catAllA = await mA.call("kdna.catalog", { cache_stable: true });
  const catAllB = await mB.call("kdna.catalog", { cache_stable: true });
  assert.notEqual(catAllA.result.isError, true);
  assert.equal(catAllA.result.content[0].text, catAllB.result.content[0].text, "multi-asset cache_stable catalog must be deterministic regardless of argv order");
  assert.equal(catAllA.result.content[0].text.includes("retained-handle:"), false);
  const allObj = decoded(catAllA);
  assert.equal(allObj.status, "catalog_all");
  assert.equal(allObj.multi_asset, "kdna.read.multi-catalog/1");
  assert.match(allObj.catalog_digest, /^sha256:[0-9a-f]{64}$/);
  assert.equal(allObj.request_id, undefined);
  assert.equal(allObj.snapshot_ids, undefined);
  for (const entry of allObj.assets) {
    assert.ok(entry.catalog?.trust, `missing trust on ${entry.asset_id}`);
    assert.match(entry.catalog?.attested?.A ?? "", /^sha256:[0-9a-f]{64}$/);
    assert.match(entry.catalog?.attested?.C ?? "", /^sha256:[0-9a-f]{64}$/);
    assert.match(entry.catalog?.attested?.E ?? "", /^sha256:[0-9a-f]{64}$/);
  }
  await mA.close();
  await mB.close();
});

test("kdna.read parity: section (Chinese & Arabic), KDNA_SECTION_EMPTY, max_brake_hops, wire_dedup, and multi-asset batch selections[]", async t => {
  const tempRoot = makeCanonicalTempRoot("mcp-read-parity-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const richKdna = buildRichGovernanceFixture(tempRoot, { includeEmptySection: true });
  const crossKdna = path.join(FIXTURES, "graph-cross.kdna");

  const s = launchMcp(t, ["--asset", richKdna, "--asset", crossKdna, "--allow-read"]);
  await s.init();

  // 1. Chinese "一" vs Arabic "1" section resolution produces identical judgments
  const secZh = await s.call("kdna.read", { asset_id: "asset:synthetic-release-governance", section: "一", cache_stable: true });
  const secAr = await s.call("kdna.read", { asset_id: "asset:synthetic-release-governance", section: "1", cache_stable: true });
  assert.notEqual(secZh.result.isError, true, JSON.stringify(secZh));
  assert.equal(secZh.result.content[0].text, secAr.result.content[0].text);
  const secObj = decoded(secZh);
  assert.deepEqual(
    secObj.judgments.map(j => j.id).sort(),
    ["j:incident-containment-hotfix", "j:never-waivable-ledger-auth-floor", "j:pin-lts-runtime-floor"],
  );

  // 2. KDNA_SECTION_EMPTY and KDNA_SECTION_UNKNOWN fail closed
  const emptySec = await s.call("kdna.read", { asset_id: "asset:synthetic-release-governance", section: "三" });
  assert.equal(emptySec.result.isError, true);
  assert.equal(decoded(emptySec).code, "KDNA_SECTION_EMPTY");

  const missingSec = await s.call("kdna.read", { asset_id: "asset:synthetic-release-governance", section: "nonexistent-section" });
  assert.equal(missingSec.result.isError, true);
  assert.equal(decoded(missingSec).code, "KDNA_SECTION_UNKNOWN");

  // 3. max_brake_hops: 1 folds 2-hop transitive brake peer while keeping direct 1-hop brake inline
  const fullHops = decoded(await s.call("kdna.read", {
    asset_id: "asset:synthetic-release-governance",
    judgment_ids: ["j:sanitize-public-surface-exports"],
    cache_stable: true,
  }));
  const oneHop = decoded(await s.call("kdna.read", {
    asset_id: "asset:synthetic-release-governance",
    judgment_ids: ["j:sanitize-public-surface-exports"],
    max_brake_hops: 1,
    cache_stable: true,
  }));
  const fullRelatedIds = (fullHops.related_judgments ?? []).map(j => j.id);
  assert.ok(fullRelatedIds.includes("j:preserve-verbatim-audit-evidence"), "direct 1-hop conflict must appear");
  assert.ok(fullRelatedIds.includes("j:confirm-destructive-cleanup"), "2-hop conflict must appear without hop limit");
  const oneHopRelatedIds = (oneHop.related_judgments ?? []).map(j => j.id);
  const foldedIds = (oneHop.folded_transitive_judgments ?? []).map(j => j.id);
  assert.ok(oneHopRelatedIds.includes("j:preserve-verbatim-audit-evidence"), "direct 1-hop conflict remains inline");
  assert.equal(oneHopRelatedIds.includes("j:confirm-destructive-cleanup"), false, "2-hop conflict must be folded");
  assert.ok(foldedIds.includes("j:confirm-destructive-cleanup"), "2-hop conflict appears in folded_transitive_judgments");

  // 4. Single-asset wire_dedup: true returns kdna.read.wire/2 and is byte-identical across calls
  const wire1 = await s.call("kdna.read", {
    asset_id: "asset:synthetic-release-governance",
    judgment_ids: ["j:pin-lts-runtime-floor"],
    wire_dedup: true,
    cache_stable: true,
  });
  const wire2 = await s.call("kdna.read", {
    asset_id: "asset:synthetic-release-governance",
    judgment_ids: ["j:pin-lts-runtime-floor"],
    wire_dedup: true,
    cache_stable: true,
  });
  assert.notEqual(wire1.result.isError, true, JSON.stringify(wire1));
  assert.equal(decoded(wire1).wire, "kdna.read.wire/2");
  assert.equal(wire1.result.content[0].text, wire2.result.content[0].text);

  // 5. Multi-asset batch selections[] with wire_dedup + cache_stable is deterministic regardless of entry order
  const batchA = await s.call("kdna.read", {
    selections: [
      { asset_id: "asset:synthetic-release-governance", section: "一" },
      { asset_id: "asset:bytes", judgment_ids: ["j:0"] },
    ],
    wire_dedup: true,
    cache_stable: true,
  });
  const batchB = await s.call("kdna.read", {
    selections: [
      { asset_id: "asset:bytes", judgment_ids: ["j:0"] },
      { asset_id: "asset:synthetic-release-governance", section: "1" },
    ],
    wire_dedup: true,
    cache_stable: true,
  });
  assert.notEqual(batchA.result.isError, true, JSON.stringify(batchA));
  assert.equal(batchA.result.content[0].text, batchB.result.content[0].text, "batch selections[] cache_stable must be order-independent byte-identical");
  const batchObj = decoded(batchA);
  assert.equal(batchObj.multi_asset, "kdna.read.multi-selection/1");
  assert.equal(batchObj.wire, "kdna.read.wire/2");
  assert.equal(batchObj.status, "ready");
  assert.equal(batchObj.asset_count, 2);
  assert.equal(batchObj.request_id, undefined);
  assert.equal(batchObj.snapshot_ids, undefined);

  await s.close();
});

test("has_calibration flows through subprocess IPC catalog sidecar and runtime version lock enforces 0.50.0 / 0.39.3 / 0.16.0 floor", async t => {
  assert.deepEqual(MIN_RUNTIME_VERSIONS, {
    cli: "0.50.0",
    core: "0.39.3",
    read: "0.16.0",
    container: "0.6.0",
    read_contract: "kdna.read/0.7.0-candidate",
  });
  assert.equal(isCompatibleSameMinor("0.50.0", "0.50.0"), true);
  assert.equal(isCompatibleSameMinor("0.51.0", "0.50.0"), true);
  assert.equal(isCompatibleSameMinor("0.17.2", "0.16.0"), true);
  assert.equal(isCompatibleSameMinor("0.49.2", "0.50.0"), false);
  assert.equal(isCompatibleSameMinor("1.0.0", "0.50.0"), false);

  const tempRoot = makeCanonicalTempRoot("mcp-has-calibration-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const richKdna = buildRichGovernanceFixture(tempRoot, { includeEmptySection: false });

  const s = launchMcp(t, ["--asset", richKdna, "--allow-read"]);
  await s.init();
  const cat = decoded(await s.call("kdna.catalog", { cache_stable: true }));
  const byId = new Map(cat.catalog.map(row => [row.judgment_id, row]));
  assert.equal(byId.get("j:pin-lts-runtime-floor")?.has_calibration, true, "calibration reason must surface has_calibration: true over subprocess IPC");
  assert.equal(byId.get("j:incident-containment-hotfix")?.has_calibration, undefined, "judgments without calibration reason must omit has_calibration");
  await s.close();
});

test("explicit wrong asset_version fails closed with MCP_ASSET_NOT_BOUND across single-asset and batch selections[] (section & judgment_ids)", async t => {
  const tempRoot = makeCanonicalTempRoot("mcp-version-mismatch-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const richKdna = buildRichGovernanceFixture(tempRoot, { includeEmptySection: false });
  const crossKdna = path.join(FIXTURES, "graph-cross.kdna");

  // 1. Single-asset binding: wrong asset_version on section and judgment_ids fails closed before reading
  const single = launchMcp(t, ["--asset", richKdna, "--allow-read"]);
  await single.init();
  const singleSecBad = await single.call("kdna.read", {
    asset_id: "asset:synthetic-release-governance",
    asset_version: "9.9.9",
    section: "一",
  });
  assert.equal(singleSecBad.result.isError, true);
  assert.equal(decoded(singleSecBad).code, "MCP_ASSET_NOT_BOUND");

  const singleIdsBad = await single.call("kdna.read", {
    asset_id: "asset:synthetic-release-governance",
    asset_version: "9.9.9",
    judgment_ids: ["j:pin-lts-runtime-floor"],
  });
  assert.equal(singleIdsBad.result.isError, true);
  assert.equal(decoded(singleIdsBad).code, "MCP_ASSET_NOT_BOUND");
  await single.close();

  // 2. Multi-asset binding: wrong asset_version in selections[].section or selections[].judgment_ids fails closed (no fall-through to idMatches)
  const multi = launchMcp(t, ["--asset", richKdna, "--asset", crossKdna, "--allow-read"]);
  await multi.init();
  const batchSecBad = await multi.call("kdna.read", {
    selections: [
      { asset_id: "asset:synthetic-release-governance", asset_version: "9.9.9", section: "一" },
      { asset_id: "asset:bytes", judgment_ids: ["j:0"] },
    ],
  });
  assert.equal(batchSecBad.result.isError, true);
  assert.equal(decoded(batchSecBad).code, "MCP_ASSET_NOT_BOUND");

  const batchIdsBad = await multi.call("kdna.read", {
    selections: [
      { asset_id: "asset:synthetic-release-governance", asset_version: "9.9.9", judgment_ids: ["j:pin-lts-runtime-floor"] },
    ],
  });
  assert.equal(batchIdsBad.result.isError, true);
  assert.equal(decoded(batchIdsBad).code, "MCP_ASSET_NOT_BOUND");

  const multiSingleSecBad = await multi.call("kdna.read", {
    asset_id: "asset:synthetic-release-governance",
    asset_version: "9.9.9",
    section: "一",
  });
  assert.equal(multiSingleSecBad.result.isError, true);
  assert.equal(decoded(multiSingleSecBad).code, "MCP_ASSET_NOT_BOUND");
  await multi.close();
});

test("cache_stable=true rejects full/raw/body presentations fail-closed with MCP_INVALID_ARGUMENT and writes zero dishonest receipts", async t => {
  const tempRoot = makeCanonicalTempRoot("mcp-cache-pres-guard-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const asset = path.join(FIXTURES, "graph-cross.kdna");
  const receiptPath = path.join(tempRoot, "no-lie-receipts.jsonl");

  // 1. Explicit cache_stable: true with presentation: full / raw / body fails closed across catalog, catalog_all, read, expand
  const s = launchMcp(t, ["--asset", asset, "--allow-read", "--receipt-out", receiptPath]);
  await s.init();
  for (const [tool, args] of [
    ["kdna.catalog", { cache_stable: true, presentation: "full" }],
    ["kdna.catalog", { cache_stable: true, presentation: "raw" }],
    ["kdna.catalog", { cache_stable: true, presentation: "body" }],
    ["kdna.read", { judgment_ids: ["j:0"], cache_stable: true, presentation: "full" }],
    ["kdna.read", { judgment_ids: ["j:0"], cache_stable: true, presentation: "raw" }],
    ["kdna.read", { judgment_ids: ["j:0"], cache_stable: true, presentation: "body" }],
    ["kdna.expand", { expand_target: "example:origins", budget_bytes: 100000, cache_stable: true, presentation: "full" }],
    ["kdna.expand", { expand_target: "example:origins", budget_bytes: 100000, cache_stable: true, presentation: "raw" }],
  ]) {
    const resp = await s.call(tool, args);
    assert.equal(resp.result.isError, true, `${tool} ${args.presentation} must reject`);
    assert.equal(decoded(resp).code, "MCP_INVALID_ARGUMENT", `${tool} ${args.presentation} code`);
  }
  assert.equal(fs.existsSync(receiptPath), false, "rejected cache_stable calls must never write dishonest receipts");
  await s.close();

  // 2. Startup --cache-stable flag also blocks full/raw unless caller explicitly passes cache_stable: false
  const sFlag = launchMcp(t, ["--asset", asset, "--allow-read", "--cache-stable", "--receipt-out", receiptPath]);
  await sFlag.init();
  const blockedFull = await sFlag.call("kdna.read", { judgment_ids: ["j:0"], presentation: "full" });
  assert.equal(blockedFull.result.isError, true);
  assert.equal(decoded(blockedFull).code, "MCP_INVALID_ARGUMENT");
  const blockedRaw = await sFlag.call("kdna.catalog", { presentation: "raw" });
  assert.equal(blockedRaw.result.isError, true);
  assert.equal(decoded(blockedRaw).code, "MCP_INVALID_ARGUMENT");
  assert.equal(fs.existsSync(receiptPath), false, "blocked --cache-stable full/raw calls must write zero receipts");

  const allowedFull = await sFlag.call("kdna.read", { judgment_ids: ["j:0"], presentation: "full", cache_stable: false });
  assert.notEqual(allowedFull.result.isError, true, JSON.stringify(allowedFull));
  const receiptLines = fs.readFileSync(receiptPath, "utf8").trim().split("\n").map(l => JSON.parse(l));
  assert.equal(receiptLines.length, 1);
  assert.equal(receiptLines[0].cache_stable, false, "explicit cache_stable: false receipt must accurately record cache_stable: false");
  await sFlag.close();
});

test("receipt-out tightens pre-existing 0644 files to 0600 and allows macOS /tmp system symlink while refusing user symlinks", async t => {
  const tempRoot = makeCanonicalTempRoot("mcp-receipt-perms-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const asset = path.join(FIXTURES, "graph-cross.kdna");
  const sidecars = loadCliSidecars();

  // 1. Pre-existing 0644 regular receipt file is tightened to 0600 on append
  const preExisting = path.join(tempRoot, "preexisting-0644.jsonl");
  fs.writeFileSync(preExisting, "", { mode: 0o644 });
  if (process.platform !== "win32") {
    fs.chmodSync(preExisting, 0o644);
    assert.equal(fs.lstatSync(preExisting).mode & 0o777, 0o644);
  }
  const sPerm = launchMcp(t, ["--asset", asset, "--allow-read", "--receipt-out", preExisting]);
  await sPerm.init();
  const catPerm = await sPerm.call("kdna.catalog", { cache_stable: true });
  assert.notEqual(catPerm.result.isError, true, JSON.stringify(catPerm));
  await sPerm.close();
  if (process.platform !== "win32") {
    assert.equal(fs.lstatSync(preExisting).mode & 0o777, 0o600, "pre-existing 0644 receipt file must be tightened to 0600");
  }
  const lines = fs.readFileSync(preExisting, "utf8").trim().split("\n").map(l => JSON.parse(l));
  assert.equal(lines.length, 1);
  assert.equal(sidecars.validateReadReceipt(lines[0]).status, "valid");

  // 2. macOS /tmp/<unique>.jsonl (via Darwin system symlink /tmp -> private/tmp) works, while user symlinks under /tmp stay refused
  if (process.platform === "darwin") {
    const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const darwinTmpReceipt = path.join("/tmp", `kdna-mcp-receipt-${suffix}.jsonl`);
    const userSymParent = path.join("/tmp", `kdna-mcp-symdir-${suffix}`);
    t.after(() => {
      try { fs.rmSync(darwinTmpReceipt, { force: true }); } catch { /* ignore */ }
      try { fs.rmSync(userSymParent, { force: true }); } catch { /* ignore */ }
    });
    const sTmp = launchMcp(t, ["--asset", asset, "--allow-read", "--receipt-out", darwinTmpReceipt]);
    await sTmp.init();
    const resTmp = await sTmp.call("kdna.catalog", { cache_stable: true });
    assert.notEqual(resTmp.result.isError, true, JSON.stringify(resTmp));
    await sTmp.close();
    assert.equal(fs.lstatSync(darwinTmpReceipt).mode & 0o777, 0o600);
    const tmpLines = fs.readFileSync(darwinTmpReceipt, "utf8").trim().split("\n").map(l => JSON.parse(l));
    assert.equal(tmpLines.length, 1);
    assert.equal(sidecars.validateReadReceipt(tmpLines[0]).status, "valid");

    fs.symlinkSync(tempRoot, userSymParent);
    assert.throws(
      () => bindOperatorInput(["--asset", asset, "--allow-read", "--receipt-out", path.join(userSymParent, "blocked.jsonl")]),
      err => err.code === "KDNA_RECEIPT_SYMLINK_REFUSED",
    );
  }
});

test("resources/read respects --cache-stable with 100% byte-identical overview and catalog outputs and zero UUID leakage", async t => {
  const tempRoot = makeCanonicalTempRoot("mcp-resources-cache-stable-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const richKdna = buildRichGovernanceFixture(tempRoot, { includeEmptySection: false });

  const s1 = launchMcp(t, ["--asset", richKdna, "--allow-read", "--cache-stable"]);
  const s2 = launchMcp(t, ["--asset", richKdna, "--allow-read", "--cache-stable"]);
  await s1.init();
  await s2.init();

  const ovUri = "kdna://asset/asset:synthetic-release-governance/overview";
  const catUri = "kdna://asset/asset:synthetic-release-governance/catalog";

  const ov1 = await s1.rpc("resources/read", { uri: ovUri });
  const ov2 = await s2.rpc("resources/read", { uri: ovUri });
  assert.equal(ov1.error, undefined, JSON.stringify(ov1));
  assert.equal(ov2.error, undefined, JSON.stringify(ov2));
  const ovText1 = ov1.result.contents[0].text;
  const ovText2 = ov2.result.contents[0].text;
  assert.equal(ovText1, ovText2, "resources/read overview must be 100% byte-identical across sessions under --cache-stable");
  assert.equal(ovText1.includes("retained-handle:"), false);
  const ovObj = JSON.parse(ovText1);
  assert.equal(ovObj.request_id, undefined);
  assert.equal(ovObj.snapshot_id, undefined);

  const cat1 = await s1.rpc("resources/read", { uri: catUri });
  const cat2 = await s2.rpc("resources/read", { uri: catUri });
  assert.equal(cat1.error, undefined, JSON.stringify(cat1));
  assert.equal(cat2.error, undefined, JSON.stringify(cat2));
  const catText1 = cat1.result.contents[0].text;
  const catText2 = cat2.result.contents[0].text;
  assert.equal(catText1, catText2, "resources/read catalog must be 100% byte-identical across sessions under --cache-stable");
  assert.equal(catText1.includes("retained-handle:"), false);
  const catObj = JSON.parse(catText1);
  assert.equal(catObj.request_id, undefined);
  assert.equal(catObj.snapshot_id, undefined);
  assert.match(catObj.catalog_digest, /^sha256:[0-9a-f]{64}$/);

  await s1.close();
  await s2.close();
});
