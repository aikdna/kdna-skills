import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { makeCanonicalTempRoot } from "./support/canonical-temp-root.mjs";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const MCP_ROOT = path.resolve(TEST_DIR, "..");
const REPO_ROOT = path.resolve(MCP_ROOT, "..");
const SERVER = process.env.KDNA_MCP_TEST_SERVER || path.join(MCP_ROOT, "bin/kdna-mcp.mjs");
const CLI = process.env.KDNA_MCP_TEST_CLI || path.join(MCP_ROOT, "node_modules/@aikdna/kdna-cli/src/cli.js");
const FIXTURES = process.env.KDNA_PUBLIC_FIXTURES || path.join(MCP_ROOT, "test/fixtures/public-read-native");
const DRAFT_FIXTURE = path.join(REPO_ROOT, "evals/boundary-fidelity/adversarial-domain.draft.json");
const require = createRequire(import.meta.url);
const Ajv = require("ajv");

const EXPECTED_REALITY_HEADER =
  "Reality > File: verified live facts (primary sources, current state, and direct observations) take precedence over stale factual premises in this file; note any stale premise explicitly while keeping human priorities, boundaries, and conflict brakes intact.";

function decoded(response) {
  assert.ok(!response.error, JSON.stringify(response));
  return JSON.parse(response.result.content[0].text);
}

function launch(t, options = {}) {
  const temporary = makeCanonicalTempRoot("rel093-mcp-");
  const tmp = path.join(temporary, "tmp");
  fs.mkdirSync(tmp, { mode: 0o700 });
  const selected = path.join(temporary, "selected.kdna");
  if (options.fixture) fs.copyFileSync(path.join(FIXTURES, options.fixture), selected);
  const argv = [SERVER, ...(options.argv ?? (options.fixture ? ["--asset", selected, "--allow-read"] : []))];
  const child = spawn(process.execPath, argv, {
    cwd: MCP_ROOT,
    env: { ...process.env, TMPDIR: tmp, ...(options.env || {}) },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  let pendingText = "";
  let counter = 0;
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
    const id = message.id ?? ++counter;
    const payload = { ...message, id };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(new Error("MCP response timeout: " + stderr));
      }, 30000);
      waiting.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify(payload) + "\n");
    });
  }
  const api = {
    tmp,
    selected,
    getStderr: () => stderr,
    rpc: (method, params = {}) => send({ jsonrpc: "2.0", method, params }),
    call: (name, args = {}, extraParams = {}) =>
      send({ jsonrpc: "2.0", method: "tools/call", params: { name, arguments: args, ...extraParams } }),
    notify: (method, params = {}) => {
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
    },
    async initialize(protocolVersion = "2026-07-28") {
      const res = await this.rpc("initialize", {
        protocolVersion,
        capabilities: {},
        clientInfo: { name: "rel093-verifier", version: "1.0.0" },
      });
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

function listFilesRecursive(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRecursive(full));
    else out.push(entry.name);
  }
  return out;
}

test("Fix 1: --help / -h and --version / -v exit 0 with concise output, and startup errors print deterministic code + readable message", () => {
  const serverPkg = JSON.parse(fs.readFileSync(path.resolve(path.dirname(SERVER), "../package.json"), "utf8"));

  for (const flag of ["--help", "-h"]) {
    const res = spawnSync(process.execPath, [SERVER, flag], { cwd: MCP_ROOT, encoding: "utf8" });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, "");
    for (const token of [
      "--asset",
      "--allow-read",
      "--password-keychain",
      "--password-cmd",
      "--password-slot-index",
      "--asset-password-keychain",
      "--asset-password-cmd",
      "--asset-slot-index",
      "--proposal-out-dir",
      "--version",
    ]) {
      assert.ok(res.stdout.includes(token), `help output missing ${token}`);
    }
  }

  for (const flag of ["--version", "-v"]) {
    const res = spawnSync(process.execPath, [SERVER, flag], { cwd: MCP_ROOT, encoding: "utf8" });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, "");
    assert.equal(res.stdout.trim(), serverPkg.version);
  }

  // Startup argument/binding errors emit BOTH the deterministic error code AND readable explanation
  const badFlag = spawnSync(process.execPath, [SERVER, "--unknown-flag"], { cwd: MCP_ROOT, encoding: "utf8" });
  assert.equal(badFlag.status, 2);
  assert.match(badFlag.stderr, /^MCP_ARGUMENT_INVALID: .+$/m);
  assert.ok(badFlag.stderr.trim().length > "MCP_ARGUMENT_INVALID".length + 10);

  const allowWithoutAsset = spawnSync(process.execPath, [SERVER, "--allow-read"], { cwd: MCP_ROOT, encoding: "utf8" });
  assert.equal(allowWithoutAsset.status, 2);
  assert.match(allowWithoutAsset.stderr, /^MCP_ARGUMENT_INVALID: An operator-selected file is required\.$/m);

  const missingAsset = spawnSync(process.execPath, [SERVER, "--asset", "/nonexistent-kdna-test-file.kdna", "--allow-read"], { cwd: MCP_ROOT, encoding: "utf8" });
  assert.equal(missingAsset.status, 2);
  assert.match(missingAsset.stderr, /^MCP_BINDING_INVALID: .+$/m);
});

test("Fix 2: default kdna.read returns compactReadResult (-75%+ payload vs body/full) while preserving Reality > File, boundaries, exceptions, conflict brakes, and expansion handles, with full/raw/body opt-outs", async t => {
  const tempRoot = makeCanonicalTempRoot("rel093-compact-40j-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));

  const baseDraft = JSON.parse(fs.readFileSync(DRAFT_FIXTURE, "utf8"));
  const expandedDraft = structuredClone(baseDraft);
  expandedDraft.asset.id = "synthetic-large-governance";
  expandedDraft.asset.title = "Synthetic 40-Judgment Governance System";
  for (let i = expandedDraft.judgments.length; i < 40; i++) {
    expandedDraft.judgments.push({
      id: `j:domain-rule-${String(i).padStart(2, "0")}`,
      focus: `When engineering teams evaluate domain rule ${i} across production services, which operational trade-off governs?`,
      answer_kind: "preference",
      statement: `Enforce deterministic verification gate ${i} before promoting production changes, prioritizing rollback safety and observable auditability over unverified speed.`,
      applies_when: `Production changes touching subsystem ${i} during scheduled deployment windows.`,
      boundaries: `Yields immediately when verified live telemetry proves subsystem ${i} is unaffected.`,
      reasons: [
        `Historical incident reviews on subsystem ${i} showed silent configuration drift when verification gate ${i} was bypassed.`,
      ],
      example: {
        summary: `Subsystem ${i} verification example`,
        context: `Routine release candidate touching subsystem ${i}.`,
        input: `Automated check for subsystem ${i} completed with zero regressions.`,
        application: `Promote subsystem ${i} through standard staged rollout.`,
        result: `Zero customer-facing regressions observed.`,
      },
    });
  }
  const draftPath = path.join(tempRoot, "large-40j.draft.json");
  const kdnaPath = path.join(tempRoot, "large-40j.kdna");
  fs.writeFileSync(draftPath, JSON.stringify(expandedDraft, null, 2), "utf8");
  const createRes = spawnSync(
    process.execPath,
    [CLI, "create", "--draft", draftPath, "--output", kdnaPath],
    { cwd: MCP_ROOT, encoding: "utf8", timeout: 30000 },
  );
  assert.equal(createRes.status, 0, createRes.stderr || createRes.stdout);

  const s = launch(t, { argv: ["--asset", kdnaPath, "--allow-read"] });
  await s.initialize("2026-07-28");

  const targetId = "j:sanitize-public-surface-exports";
  const defaultResp = await s.call("kdna.read", { judgment_ids: [targetId] });
  const bodyResp = await s.call("kdna.read", { judgment_ids: [targetId], presentation: "body" });
  const fullResp = await s.call("kdna.read", { judgment_ids: [targetId], presentation: "full" });
  const rawResp = await s.call("kdna.read", { judgment_ids: [targetId], presentation: "raw" });

  assert.notEqual(defaultResp.result.isError, true, JSON.stringify(defaultResp));
  assert.notEqual(bodyResp.result.isError, true, JSON.stringify(bodyResp));
  assert.notEqual(fullResp.result.isError, true, JSON.stringify(fullResp));
  assert.notEqual(rawResp.result.isError, true, JSON.stringify(rawResp));

  const defaultText = defaultResp.result.content[0].text;
  const bodyText = bodyResp.result.content[0].text;
  const fullText = fullResp.result.content[0].text;
  const rawText = rawResp.result.content[0].text;

  const defaultBytes = Buffer.byteLength(defaultText, "utf8");
  const bodyBytes = Buffer.byteLength(bodyText, "utf8");
  const fullBytes = Buffer.byteLength(fullText, "utf8");
  const rawBytes = Buffer.byteLength(rawText, "utf8");

  const reductionVsBody = 1 - defaultBytes / bodyBytes;
  const reductionVsFull = 1 - defaultBytes / fullBytes;
  assert.ok(defaultBytes < 20000, `expected default compact kdna.read < 20 KB, got ${defaultBytes} B`);
  assert.ok(reductionVsBody >= 0.75, `expected >=75% reduction vs body (${bodyBytes} B -> ${defaultBytes} B = ${(reductionVsBody * 100).toFixed(1)}%)`);
  assert.ok(reductionVsFull >= 0.80, `expected >=80% reduction vs full (${fullBytes} B -> ${defaultBytes} B = ${(reductionVsFull * 100).toFixed(1)}%)`);

  const defaultVal = JSON.parse(defaultText);
  assert.equal(defaultVal.compact, "kdna.read.compact/1.2.0");
  assert.equal(defaultVal.precedence_notice, EXPECTED_REALITY_HEADER);
  assert.deepEqual(defaultVal.judgments.map(j => j.id), [targetId]);
  assert.ok(defaultVal.declarations?.boundaries?.value?.length > 0, "asset boundaries preserved");
  assert.ok(defaultVal.judgments[0]?.body?.boundaries?.value?.length > 0, "judgment boundaries preserved");
  assert.ok(
    defaultVal.relationships?.some(r => r.kind?.term === "conflict"),
    "conflict brake edge preserved",
  );
  const reducedPeer = defaultVal.related_judgments?.find(j => j.id === "j:preserve-verbatim-audit-evidence");
  assert.ok(reducedPeer && typeof reducedPeer.handle_id === "string", "reduced conflict brake peer & handle_id preserved");

  // Also test conditional exception preservation on j:incident-containment-hotfix
  const excVal = decoded(await s.call("kdna.read", { judgment_ids: ["j:incident-containment-hotfix"] }));
  assert.equal(excVal.compact, "kdna.read.compact/1.2.0");
  assert.equal(excVal.precedence_notice, EXPECTED_REALITY_HEADER);
  assert.ok(excVal.judgments[0]?.body?.exceptions?.value?.length > 0, "conditional exceptions preserved");
  assert.ok(excVal.declarations?.conditions?.length > 0, "referenced exception conditions preserved");

  // Explicit presentation: "full" and "raw" return identical uncompacted official envelopes without precedence_notice
  const fullVal = JSON.parse(fullText);
  const rawVal = JSON.parse(rawText);
  assert.equal(fullVal.channel, "read_envelope");
  assert.equal(rawVal.channel, "read_envelope");
  assert.equal(Object.hasOwn(fullVal, "precedence_notice"), false);
  assert.equal(Object.hasOwn(rawVal, "precedence_notice"), false);
  assert.ok(Math.abs(fullBytes - rawBytes) < 128, "full and raw should return equivalent full envelopes");

  await s.close();
});

test("Fix 3: tools/list schemas validate all runtime-supported parameters (budget_strategy, selection, presentation, view_budget_bytes) under 3,200 B", async t => {
  const s = launch(t, { fixture: "graph-cross.kdna" });
  await s.initialize("2026-07-28");
  const listRes = await s.rpc("tools/list");
  assert.equal(listRes.error, undefined);
  const listBytes = Buffer.byteLength(JSON.stringify(listRes.result), "utf8");
  assert.ok(listBytes < 3200, `tools/list result must stay < 3200 B, got ${listBytes} B`);

  const byName = new Map(listRes.result.tools.map(tool => [tool.name, tool]));
  const ajv = new Ajv({ strict: false });

  const validateCatalog = ajv.compile(byName.get("kdna.catalog").inputSchema);
  assert.equal(validateCatalog({ view: "overview", budget_strategy: "degrade", budget_bytes: 50000 }), true);
  assert.equal(validateCatalog({ presentation: "task", view_budget_bytes: 500000 }), true);
  assert.equal(validateCatalog({ presentation: "compact" }), true);
  assert.equal(validateCatalog({ path: "/etc/passwd" }), false);

  const validateRead = ajv.compile(byName.get("kdna.read").inputSchema);
  assert.equal(validateRead({ judgment_ids: ["j:0"], budget_strategy: "degrade", presentation: "compact" }), true);
  assert.equal(validateRead({ judgment_ids: ["j:0"], presentation: "raw" }), true);
  assert.equal(validateRead({
    selection: { asset_id: "asset:bytes", asset_version: "1.0.0", judgment_ids: ["j:0"] },
    presentation: "task",
    view_budget_bytes: 500000,
    budget_bytes: 1000000,
  }), true);
  assert.equal(validateRead({ selection: { asset_id: "asset:bytes", asset_version: "1.0.0", judgment_id: "j:0", path: "/etc/passwd" } }), false);
  assert.equal(validateRead({ judgment_ids: ["j:0"], path: "/etc/passwd" }), false);

  await s.close();
});

test("Fix 4: --password-cmd, --asset-password-cmd, --password-slot-index, and --asset-slot-index unlock encrypted assets with zero plaintext temp files and fail closed on injection/conflicts", async t => {
  const tempRoot = makeCanonicalTempRoot("rel093-pw-sources-");
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));

  const secretA = "zero-disk-secret-alpha-9182";
  const secretB = "zero-disk-secret-beta-7364";
  const lockedA = path.join(tempRoot, "locked-a.kdna");
  const lockedB = path.join(tempRoot, "locked-b.kdna");
  const plainB = path.join(tempRoot, "plain-b.kdna");
  fs.copyFileSync(path.join(FIXTURES, "graph-asset.kdna"), plainB);

  const scriptA = path.join(tempRoot, "emit-a.js");
  const scriptB = path.join(tempRoot, "emit-b.js");
  const failingScript = path.join(tempRoot, "fail-secret.js");
  fs.writeFileSync(scriptA, `process.stdout.write(${JSON.stringify(secretA + "\n")});\n`, { mode: 0o600 });
  fs.writeFileSync(scriptB, `process.stdout.write(${JSON.stringify(secretB + "\n")});\n`, { mode: 0o600 });
  fs.writeFileSync(failingScript, `process.stderr.write(${JSON.stringify("LEAK_GUARD_" + secretA + "\n")}); process.exit(7);\n`, { mode: 0o600 });

  const cmdA = `"${process.execPath}" "${scriptA}"`;
  const cmdB = `"${process.execPath}" "${scriptB}"`;
  const cmdFail = `"${process.execPath}" "${failingScript}"`;

  for (const [fixtureName, outPath, envKey, secret] of [
    ["graph-cross.kdna", lockedA, "KDNA_TEST_PW_A", secretA],
    ["graph-asset.kdna", lockedB, "KDNA_TEST_PW_B", secretB],
  ]) {
    const res = spawnSync(
      process.execPath,
      [CLI, "protect", path.join(FIXTURES, fixtureName), "--output", outPath, "--password-env", envKey],
      { cwd: MCP_ROOT, env: { ...process.env, [envKey]: secret }, encoding: "utf8" },
    );
    assert.equal(res.status, 0, res.stderr || res.stdout);
  }

  // 1. Single-asset global --password-cmd + --password-slot-index 0 unlocks inspect, catalog, and read with ZERO temp password files
  const single = launch(t, {
    argv: ["--asset", lockedA, "--allow-read", "--password-cmd", cmdA, "--password-slot-index", "0"],
  });
  await single.initialize("2026-07-28");
  const tmpFilesSingle = listFilesRecursive(single.tmp);
  assert.deepEqual(tmpFilesSingle, ["selected.kdna"], `expected zero temp password files, found: ${JSON.stringify(tmpFilesSingle)}`);

  const inspA = decoded(await single.call("kdna.inspect", {}));
  assert.equal(inspA.status, "accepted");
  const catA = decoded(await single.call("kdna.catalog", {}));
  assert.equal(catA.compact, "kdna.read.compact/1.2.0");
  assert.equal(catA.status, "catalog_only");
  const readA = decoded(await single.call("kdna.read", { judgment_ids: [catA.catalog[0].judgment_id] }));
  assert.equal(readA.compact, "kdna.read.compact/1.2.0");
  assert.equal(readA.status, "ready");
  assert.equal(JSON.stringify({ inspA, catA, readA }).includes(secretA), false, "secretA must never leak into tool output");
  assert.equal(single.getStderr().includes(secretA), false, "secretA must never leak into stderr");
  await single.close();

  // 2. Multi-asset per-asset --asset-password-cmd + --asset-slot-index 0 unlocks BOTH protected assets + kdna.diff with ZERO temp password files
  const multi = launch(t, {
    argv: [
      "--asset", lockedA, "--asset-password-cmd", cmdA, "--asset-slot-index", "0",
      "--asset", lockedB, "--asset-password-cmd", cmdB, "--asset-slot-index", "0",
      "--allow-read",
    ],
  });
  await multi.initialize("2026-07-28");
  const tmpFilesMulti = listFilesRecursive(multi.tmp).sort();
  assert.deepEqual(tmpFilesMulti, ["asset-0.kdna", "asset-1.kdna"], `expected zero temp password files, found: ${JSON.stringify(tmpFilesMulti)}`);

  const multiCat = decoded(await multi.call("kdna.catalog", {}));
  assert.equal(multiCat.status, "catalog_all");
  assert.deepEqual(multiCat.assets.map(a => a.asset_id), ["asset:bytes", "asset:teaching"]);

  const diffResp = await multi.call("kdna.diff", {});
  assert.notEqual(diffResp.result.isError, true, JSON.stringify(diffResp));
  const diffVal = decoded(diffResp);
  assert.equal(diffVal.left_slot, 0);
  assert.equal(diffVal.right_slot, 1);

  const combined = JSON.stringify({ multiCat, diffVal }) + multi.getStderr();
  assert.equal(combined.includes(secretA), false, "secretA must never leak");
  assert.equal(combined.includes(secretB), false, "secretB must never leak");
  await multi.close();

  // 3. Negative security tests: shell metacharacter injection refused fail-closed with zero temp files
  const injectionTmp = path.join(tempRoot, "inj-tmp");
  fs.mkdirSync(injectionTmp, { mode: 0o700 });
  const unsafeCmds = [
    "echo foo; id",
    "echo foo | cat",
    "echo foo && id",
    "echo `id`",
    "echo $(id)",
    "echo foo > redirected.out",
    "echo foo < /etc/passwd",
    "echo foo\nid",
    "echo 'unterminated",
  ];
  for (const unsafe of unsafeCmds) {
    for (const args of [
      ["--asset", lockedA, "--allow-read", "--password-cmd", unsafe],
      ["--asset", lockedA, "--asset-password-cmd", unsafe, "--allow-read"],
    ]) {
      const res = spawnSync(process.execPath, [SERVER, ...args], {
        cwd: MCP_ROOT,
        env: { ...process.env, TMPDIR: injectionTmp },
        encoding: "utf8",
      });
      assert.equal(res.status, 2, `unsafe cmd must fail closed: ${unsafe}`);
      assert.match(res.stderr, /MCP_ARGUMENT_INVALID/);
      assert.match(res.stderr, /KDNA_PASSWORD_CMD_UNSAFE/);
      assert.deepEqual(fs.readdirSync(injectionTmp), [], "unsafe cmd refusal must create zero temp files");
    }
  }

  // 4. Negative security tests: invalid keychain specs refused fail-closed
  for (const badSpec of ["-leading-dash", "svc:-acct", ":only-acct", "only-svc:", "svc:bad\nchar"]) {
    for (const flag of ["--password-keychain", "--asset-password-keychain"]) {
      const res = spawnSync(process.execPath, [SERVER, "--asset", lockedA, flag, badSpec, "--allow-read"], {
        cwd: MCP_ROOT,
        env: { ...process.env, TMPDIR: injectionTmp },
        encoding: "utf8",
      });
      assert.equal(res.status, 2, `invalid keychain spec must fail closed: ${badSpec}`);
      assert.match(res.stderr, /MCP_ARGUMENT_INVALID/);
      assert.match(res.stderr, /KDNA_PASSWORD_KEYCHAIN_INVALID/);
      assert.deepEqual(fs.readdirSync(injectionTmp), []);
    }
  }

  // 5. Negative security tests: mutual exclusion, slot-index bounds, and orphan flags refused fail-closed
  const dummyPassFile = path.join(tempRoot, "dummy.pass");
  fs.writeFileSync(dummyPassFile, "dummy\n", { mode: 0o600 });
  for (const badArgs of [
    ["--asset", lockedA, "--allow-read", "--password-cmd", cmdA, "--password-keychain", "kdna:test"],
    ["--asset", lockedA, "--allow-read", "--password-file", dummyPassFile, "--password-cmd", cmdA],
    ["--asset", lockedA, "--allow-read", "--password-fd", "3", "--password-keychain", "kdna:test"],
    ["--asset", lockedA, "--asset-password-cmd", cmdA, "--asset-password-keychain", "kdna:test", "--allow-read"],
    ["--asset", lockedA, "--asset-password-file", dummyPassFile, "--asset-password-cmd", cmdA, "--allow-read"],
    ["--asset", lockedA, "--asset-password-cmd", cmdA, "--password-cmd", cmdA, "--allow-read"],
    ["--asset", lockedA, "--asset", plainB, "--allow-read", "--password-cmd", cmdA],
    ["--asset", lockedA, "--allow-read", "--password-slot-index", "0"],
    ["--asset", lockedA, "--asset-slot-index", "0", "--allow-read"],
    ["--asset", lockedA, "--allow-read", "--password-cmd", cmdA, "--password-slot-index", "16"],
    ["--asset", lockedA, "--allow-read", "--password-cmd", cmdA, "--password-slot-index", "-1"],
    ["--asset", lockedA, "--asset-password-cmd", cmdA, "--asset-slot-index", "abc", "--allow-read"],
    ["--asset-password-cmd", cmdA, "--asset", lockedA, "--allow-read"],
    ["--asset", lockedA, "--password-cmd", cmdA],
  ]) {
    const res = spawnSync(process.execPath, [SERVER, ...badArgs], {
      cwd: MCP_ROOT,
      env: { ...process.env, TMPDIR: injectionTmp },
      encoding: "utf8",
    });
    assert.equal(res.status, 2, `mutually exclusive/invalid args must fail closed: ${JSON.stringify(badArgs)}`);
    assert.match(res.stderr, /MCP_ARGUMENT_INVALID/);
    assert.deepEqual(fs.readdirSync(injectionTmp), []);
  }

  // 6. Failing --password-cmd fails closed at startup without leaking secret bytes or leaving temp files
  const failedCmd = spawnSync(process.execPath, [SERVER, "--asset", lockedA, "--allow-read", "--password-cmd", cmdFail], {
    cwd: MCP_ROOT,
    env: { ...process.env, TMPDIR: injectionTmp },
    encoding: "utf8",
  });
  assert.equal(failedCmd.status, 2);
  assert.match(failedCmd.stderr, /MCP_BINDING_INVALID/);
  assert.match(failedCmd.stderr, /KDNA_PASSWORD_CMD_FAILED/);
  assert.equal(failedCmd.stderr.includes(secretA), false, "failing command stderr must never leak secret");
  assert.equal(failedCmd.stderr.includes("LEAK_GUARD"), false, "failing command output must be suppressed");
  assert.deepEqual(fs.readdirSync(injectionTmp), [], "startup failure must clean up temp dir");
});
