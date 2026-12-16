import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  bindOperatorInput,
  hasTraversalSegment,
  normalizeOperatorPath,
  resolvePinnedDirectory,
} from "../bin/operator-binding.mjs";
import { buildChildEnv } from "../bin/read-session.mjs";
import { makeCanonicalTempRoot } from "./support/canonical-temp-root.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixtures =
  process.env.KDNA_PUBLIC_FIXTURES ||
  path.join(root, "test/fixtures/public-read-native");
const cli = path.join(root, "node_modules/@aikdna/kdna-cli/src/cli.js");

test("the fixture root handed to the operator binding is already canonical", (t) => {
  const fixtureRoot = makeCanonicalTempRoot("kdna-canonical-fixture-");
  t.after(() => fs.rmSync(fixtureRoot, { recursive: true, force: true }));

  assert.equal(path.resolve(fixtureRoot), fixtureRoot);
  assert.equal(fs.realpathSync(fixtureRoot), fixtureRoot);

  const selected = path.join(fixtureRoot, "selected.kdna");
  fs.copyFileSync(path.join(fixtures, "graph-cross.kdna"), selected);
  assert.equal(fs.realpathSync(selected), selected);

  const binding = bindOperatorInput(["--asset", selected, "--allow-read"]);
  assert.equal(binding.state, "bound");
  binding.close();
});

test("directory symlinks (macOS /var/folders & Windows Junction equivalents), valid .kdna symlinks, and symlinked password files resolve safely via realpathSync + O_NOFOLLOW", (t) => {
  const fixtureRoot = makeCanonicalTempRoot("kdna-symlink-safe-");
  t.after(() => fs.rmSync(fixtureRoot, { recursive: true, force: true }));

  const target = path.join(fixtureRoot, "data.kdna");
  fs.copyFileSync(path.join(fixtures, "graph-cross.kdna"), target);

  // 1. Directory symlink / Junction equivalent
  const aliasDir = path.join(fixtureRoot, "aliased");
  fs.symlinkSync(fixtureRoot, aliasDir, "dir");
  const aliased = path.join(aliasDir, "data.kdna");
  const dirBinding = bindOperatorInput(["--asset", aliased, "--allow-read"]);
  assert.equal(dirBinding.state, "bound");
  assert.equal(dirBinding.name, "data.kdna");
  dirBinding.close();

  // 2. Direct symlink to a valid .kdna file
  const directLink = path.join(fixtureRoot, "direct-link.kdna");
  fs.symlinkSync(target, directLink);
  const linkBinding = bindOperatorInput(["--asset", directLink, "--allow-read"]);
  assert.equal(linkBinding.state, "bound");
  assert.equal(linkBinding.digest, dirBinding.digest);
  linkBinding.close();

  // 3. Duplicate alias pointing to the exact same underlying file fails closed
  assert.throws(
    () => bindOperatorInput(["--asset", target, "--asset", aliased, "--allow-read"]),
    (error) => error.code === "MCP_ARGUMENT_INVALID",
  );

  // 4. Symlinked --password-file resolves safely via realpathSync + O_NOFOLLOW
  const realPass = path.join(fixtureRoot, "real-pass.txt");
  const linkPass = path.join(fixtureRoot, "link-pass.txt");
  const locked = path.join(fixtureRoot, "locked.kdna");
  fs.writeFileSync(realPass, "cross-platform-secret\n", { mode: 0o600 });
  fs.symlinkSync(realPass, linkPass);
  const protectRes = spawnSync(
    process.execPath,
    [cli, "protect", target, "--output", locked, "--password-file", realPass],
    { encoding: "utf8" },
  );
  assert.equal(protectRes.status, 0, protectRes.stderr || protectRes.stdout);

  const lockedBinding = bindOperatorInput([
    "--asset",
    path.join(aliasDir, "locked.kdna"),
    "--allow-read",
    "--password-file",
    linkPass,
  ]);
  assert.equal(lockedBinding.state, "bound");
  assert.equal(lockedBinding.passwordFile, null, "passphrase must stay in memory only with zero temp password copy");
  assert.deepEqual(
    fs.readdirSync(path.dirname(lockedBinding.file)),
    ["selected.kdna"],
    "private snapshot dir must not contain any plaintext password copy",
  );
  assert.equal(lockedBinding.getPassphrase().toString("utf8"), "cross-platform-secret");
  lockedBinding.close();
  assert.equal(lockedBinding.getPassphrase(), null);
});

test("path traversal segments, non-kdna symlink targets, and Windows drive-letter casing are handled safely", (t) => {
  const fixtureRoot = makeCanonicalTempRoot("kdna-traversal-guard-");
  t.after(() => fs.rmSync(fixtureRoot, { recursive: true, force: true }));

  const target = path.join(fixtureRoot, "data.kdna");
  const nonKdna = path.join(fixtureRoot, "notes.txt");
  fs.copyFileSync(path.join(fixtures, "graph-cross.kdna"), target);
  fs.writeFileSync(nonKdna, "not kdna\n", "utf8");

  const sneakyLink = path.join(fixtureRoot, "sneaky.kdna");
  fs.symlinkSync(nonKdna, sneakyLink);

  assert.throws(
    () => bindOperatorInput(["--asset", `${fixtureRoot}${path.sep}sub${path.sep}..${path.sep}data.kdna`, "--allow-read"]),
    (error) => error.code === "MCP_BINDING_INVALID",
  );
  assert.throws(
    () => bindOperatorInput(["--asset", sneakyLink, "--allow-read"]),
    (error) => error.code === "MCP_BINDING_INVALID",
  );

  assert.equal(hasTraversalSegment("C:\\Data\\Author\\..\\secret.kdna"), true);
  assert.equal(hasTraversalSegment("/tmp/../etc/passwd"), true);
  assert.equal(hasTraversalSegment("C:\\Data\\Author\\Documents\\work.kdna"), false);

  assert.equal(
    normalizeOperatorPath("C:/Data/Author/Documents/work.kdna", "win32"),
    normalizeOperatorPath("c:\\Data\\Author\\Documents\\work.kdna", "win32"),
  );
});

test("read-session buildChildEnv preserves Windows mixed-case runtime vars while stripping secrets", () => {
  const sanitized = buildChildEnv({
    Path: "C:\\Program Files\\nodejs;C:\\Windows\\System32",
    SystemRoot: "C:\\Windows",
    ComSpec: "C:\\Windows\\System32\\cmd.exe",
    USERPROFILE: "C:\\Users\\author",
    TEMP: "C:\\Users\\author\\AppData\\Local\\Temp",
    TMP: "C:\\Users\\author\\AppData\\Local\\Temp",
    HOME: ["/Users", "/author"].join(""),
    NPM_TOKEN: "secret-should-be-stripped",
    OPENAI_API_KEY: "sk-secret",
  });
  assert.equal(sanitized.Path, "C:\\Program Files\\nodejs;C:\\Windows\\System32");
  assert.equal(sanitized.SystemRoot, "C:\\Windows");
  assert.equal(sanitized.ComSpec, "C:\\Windows\\System32\\cmd.exe");
  assert.equal(sanitized.USERPROFILE, "C:\\Users\\author");
  assert.equal(sanitized.TEMP, "C:\\Users\\author\\AppData\\Local\\Temp");
  assert.equal(sanitized.TMP, "C:\\Users\\author\\AppData\\Local\\Temp");
  assert.equal(sanitized.HOME, ["/Users", "/author"].join(""));
  assert.equal(sanitized.NPM_TOKEN, undefined);
  assert.equal(sanitized.OPENAI_API_KEY, undefined);
});

test("resolvePinnedDirectory rejects symlinked leaf directories while allowing canonical paths, and hot-reload refuses regular-to-symlink swap", (t) => {
  const fixtureRoot = makeCanonicalTempRoot("kdna-pin-symlink-");
  t.after(() => fs.rmSync(fixtureRoot, { recursive: true, force: true }));

  const realDir = path.join(fixtureRoot, "out");
  const symDir = path.join(fixtureRoot, "sym-out");
  fs.mkdirSync(realDir, { mode: 0o700 });
  fs.symlinkSync(realDir, symDir, "dir");

  assert.equal(resolvePinnedDirectory(realDir), fs.realpathSync(realDir));
  assert.throws(() => resolvePinnedDirectory(symDir), (err) => err.code === "MCP_BINDING_INVALID");
  assert.throws(() => resolvePinnedDirectory(symDir + path.sep), (err) => err.code === "MCP_BINDING_INVALID");

  // Regular bound file replaced on disk by a symlink pointing to another .kdna file must fail closed on checkDiskChange
  const liveFile = path.join(fixtureRoot, "live.kdna");
  const otherDir = path.join(fixtureRoot, "elsewhere");
  fs.mkdirSync(otherDir, { mode: 0o700 });
  const otherFile = path.join(otherDir, "other.kdna");
  fs.copyFileSync(path.join(fixtures, "graph-cross.kdna"), liveFile);
  fs.copyFileSync(path.join(fixtures, "graph-asset.kdna"), otherFile);

  const binding = bindOperatorInput(["--asset", liveFile, "--allow-read"]);
  try {
    assert.equal(binding.assets[0].checkDiskChange().status, "unchanged");
    fs.rmSync(liveFile);
    fs.symlinkSync(otherFile, liveFile);
    assert.equal(binding.assets[0].checkDiskChange({ force: true }).status, "unavailable");
  } finally {
    binding.close();
  }
});
