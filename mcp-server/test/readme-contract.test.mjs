import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { MAX_BOUND_ASSETS } from "../bin/operator-binding.mjs";

const README_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "README.md",
);

test("mcp-server/README.md stays consistent with repeatable --asset allowlists and never reverts to single-asset wording", () => {
  const readme = fs.readFileSync(README_PATH, "utf8");

  assert.doesNotMatch(
    readme,
    /One process,\s*one asset/i,
    "mcp-server/README.md must not claim 'One process, one asset' now that repeatable --asset allowlists are supported",
  );
  assert.doesNotMatch(
    readme,
    /single\s+`?--asset`?/i,
    "mcp-server/README.md must not claim a launch binds only a single --asset",
  );
  assert.doesNotMatch(
    readme,
    /serves one selected artifact for its whole lifetime/i,
    "mcp-server/README.md must describe the fixed launch-time allowlist rather than a single-artifact lifetime",
  );

  assert.match(
    readme,
    new RegExp(`\\b${MAX_BOUND_ASSETS}\\b`),
    `mcp-server/README.md must state the MAX_BOUND_ASSETS (${MAX_BOUND_ASSETS}) allowlist limit`,
  );
  assert.match(
    readme,
    /kdna\.catalog_all/,
    "mcp-server/README.md must document kdna.catalog_all",
  );
  assert.match(
    readme,
    /kdna\.overview_all/,
    "mcp-server/README.md must document kdna.overview_all",
  );
  assert.match(
    readme,
    /expand_target/,
    "mcp-server/README.md must document expand_target on kdna.expand",
  );
  assert.match(
    readme,
    /budget_strategy/,
    "mcp-server/README.md must document budget_strategy",
  );
  assert.match(
    readme,
    /zero directory scanning/i,
    "mcp-server/README.md must preserve the zero directory scanning guarantee",
  );
  assert.match(
    readme,
    /No tool call can bind,\s*widen,\s*reopen or switch paths\s+mid-process/i,
    "mcp-server/README.md must preserve the no mid-process rebinding guarantee",
  );
});
