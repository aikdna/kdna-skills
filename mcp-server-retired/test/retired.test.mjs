import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");

// The approved retirement text, pinned independently here so this test is a
// witness of the two carriers instead of an echo of either one. Any edit to
// the notice, in either carrier, must change this constant (and re-approval).
const RETIREMENT = "This legacy directory (mcp-server-retired/) is retired and preserved only for historical 0.5.1 retirement-notice provenance. The active KDNA MCP server (@aikdna/kdna-mcp-server) is published to npm from the mcp-server/ directory of aikdna/kdna-skills. Do not install or publish from mcp-server-retired/; use @aikdna/kdna-mcp-server from npm or the mcp-server/ directory instead.";

test("the README carries exactly the approved retirement text", () => {
  assert.equal(fs.readFileSync(path.join(root, "README.md"), "utf8"), RETIREMENT + "\n");
});

test("the kdna-mcp bin prints the retirement text and exits non-zero", () => {
  const run = spawnSync(process.execPath, [path.join(root, "bin", "kdna-mcp.mjs")], { encoding: "utf8" });
  assert.equal(run.error, undefined);
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
  assert.equal(run.stderr, RETIREMENT + "\n");
});

test("the package identity is the retirement coordinate", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.name, "@aikdna/kdna-mcp-server");
  assert.equal(pkg.version, "0.5.1");
  assert.equal(pkg.private, false);
  assert.deepEqual(pkg.bin, { "kdna-mcp": "bin/kdna-mcp.mjs" });
  // The npm page description is exactly the first two sentences of the approved
  // text, so no sentence outside the approved notice reaches the registry page.
  const firstTwo = "This legacy directory (mcp-server-retired/) is retired and preserved only for historical 0.5.1 retirement-notice provenance. The active KDNA MCP server (@aikdna/kdna-mcp-server) is published to npm from the mcp-server/ directory of aikdna/kdna-skills.";
  assert.equal(pkg.description, firstTwo);
  assert.ok(RETIREMENT.startsWith(firstTwo + " "));
});

test("the bin keeps the retirement text source in the package", () => {
  const bin = fs.readFileSync(path.join(root, "bin", "kdna-mcp.mjs"), "utf8");
  const occurrences = bin.split(RETIREMENT).length - 1;
  assert.equal(occurrences, 1);
});

test("LICENSE and NOTICE stay byte-identical to the server package copies", () => {
  for (const name of ["LICENSE", "NOTICE"]) {
    assert.ok(
      fs.readFileSync(path.join(root, name)).equals(fs.readFileSync(path.join(root, "..", "mcp-server", name))),
      `${name} drifted from the mcp-server copy`,
    );
  }
});
