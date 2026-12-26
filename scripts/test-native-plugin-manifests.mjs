import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { findCurrentNameResiduals } from "./check-current-names.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MCP_PKG = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "mcp-server/package.json"), "utf8"));

const MANIFEST_PATHS = Object.freeze({
  claudeMarketplace: ".claude-plugin/marketplace.json",
  claudePlugin: ".claude-plugin/plugin.json",
  codexMarketplace: ".agents/plugins/marketplace.json",
  codexPlugin: ".codex-plugin/plugin.json",
  antigravityPlugin: "plugin.json",
});

const PUBLIC_REPO_ALLOWLIST = new Set([
  "aikdna/kdna",
  "aikdna/kdna-assets",
  "aikdna/kdna-cli",
  "aikdna/kdna-skills",
  "aikdna/kdna-reader-releases",
  "aikdna/kdna-work",
  "aikdna/homebrew-tap",
  "aikdna/kdna-hub",
]);

const FORBIDDEN_AUTO_SCAN_FLAGS = new Set([
  "--scan",
  "--scan-dir",
  "--dir",
  "--workspace",
  "--auto-discover",
  "--all-assets",
  "--allow-write",
]);

function readJson(relPath) {
  const full = path.join(REPO_ROOT, relPath);
  const raw = fs.readFileSync(full, "utf8");
  return { raw, data: JSON.parse(raw) };
}

function resolveInsideRepo(relPath, root = REPO_ROOT) {
  assert.equal(typeof relPath, "string", "relative path must be a string");
  assert.ok(relPath.startsWith("./"), `relative path must start with "./": ${relPath}`);
  assert.ok(!relPath.includes(".."), `relative path must not traverse upward: ${relPath}`);
  const resolved = path.resolve(root, relPath);
  assert.ok(
    resolved === root || resolved.startsWith(root + path.sep),
    `path escapes repository root: ${relPath}`,
  );
  return resolved;
}

function assertPublicGitHubUrlsOnly(rawText, label) {
  const githubRe = /https?:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/gu;
  for (const match of rawText.matchAll(githubRe)) {
    const slug = match[1].replace(/\.git$/u, "");
    assert.ok(
      PUBLIC_REPO_ALLOWLIST.has(slug),
      `${label}: non-allowlisted GitHub repository URL "${slug}"`,
    );
  }
}

export function validatePluginManifestObject(manifest, { relPath, root = REPO_ROOT, expectedVersion = MCP_PKG.version } = {}) {
  const errors = [];
  const rawText = JSON.stringify(manifest);

  // 1. Naming & public hygiene checks (zero private repos, zero retired labels, zero V<int>)
  const residuals = findCurrentNameResiduals([{ path: relPath, text: rawText }]);
  if (residuals.length > 0) {
    errors.push(`current-name/hygiene residuals: ${JSON.stringify(residuals)}`);
  }

  // 2. Public GitHub allowlist check
  const githubRe = /https?:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/gu;
  for (const match of rawText.matchAll(githubRe)) {
    const slug = match[1].replace(/\.git$/u, "");
    if (!PUBLIC_REPO_ALLOWLIST.has(slug)) {
      errors.push(`non-allowlisted GitHub repo URL: ${slug}`);
    }
  }

  // 3. Required metadata fields
  for (const field of ["name", "version", "description", "license", "homepage", "repository"]) {
    if (typeof manifest[field] !== "string" || manifest[field].trim().length === 0) {
      errors.push(`missing required non-empty string field "${field}"`);
    }
  }
  if (manifest.version !== expectedVersion) {
    errors.push(`version "${manifest.version}" must match mcp-server version "${expectedVersion}"`);
  }
  if (manifest.license !== "Apache-2.0") {
    errors.push(`license must be "Apache-2.0"`);
  }
  if (!manifest.author || typeof manifest.author.name !== "string" || !manifest.author.name.trim()) {
    errors.push("author.name is required");
  }

  // 4. Skills paths must exist and point strictly to canonical root skills (zero duplicated SKILL.md)
  if (!Array.isArray(manifest.skills) || manifest.skills.length < 2) {
    errors.push("skills must be an array referencing kdna-loader and kdna-creator");
  } else {
    for (const skillRel of manifest.skills) {
      try {
        const dir = resolveInsideRepo(skillRel, root);
        const skillMd = path.join(dir, "SKILL.md");
        if (!fs.existsSync(skillMd)) {
          errors.push(`referenced skill missing SKILL.md: ${skillRel}`);
        }
      } catch (err) {
        errors.push(`invalid skill path "${skillRel}": ${err.message}`);
      }
    }
  }

  // 5. Optional relative file references (hooks, guide, hookRunner) must exist inside repo
  for (const refKey of ["hooks", "guide", "hookRunner"]) {
    if (manifest[refKey] !== undefined) {
      try {
        const full = resolveInsideRepo(manifest[refKey], root);
        if (!fs.existsSync(full)) {
          errors.push(`referenced ${refKey} path does not exist: ${manifest[refKey]}`);
        }
      } catch (err) {
        errors.push(`invalid ${refKey} path: ${err.message}`);
      }
    }
  }

  // 6. Hard G1 Security Invariant: zero live auto-bound mcpServers with fake/scanned paths;
  //    explicit mcpTemplate MUST require --asset <path> and --allow-read, with zero auto-scan flags.
  if (manifest.mcpServers !== undefined) {
    errors.push("plugin manifest must use operator-configured mcpTemplate rather than auto-starting live mcpServers with placeholder or scanned paths");
  }
  const serverCfg = manifest.mcpTemplate?.mcpServers?.kdna;
  if (!serverCfg || !Array.isArray(serverCfg.args)) {
    errors.push("mcpTemplate.mcpServers.kdna with explicit args[] is required");
  } else {
    const args = serverCfg.args;
    const assetIdx = args.indexOf("--asset");
    const allowReadIdx = args.indexOf("--allow-read");
    if (assetIdx < 0 || !args[assetIdx + 1] || !String(args[assetIdx + 1]).endsWith(".kdna")) {
      errors.push("mcpTemplate.mcpServers.kdna.args must include explicit --asset <path.kdna>");
    }
    if (allowReadIdx < 0) {
      errors.push("mcpTemplate.mcpServers.kdna.args must include explicit --allow-read");
    }
    for (const arg of args) {
      const token = String(arg);
      if (FORBIDDEN_AUTO_SCAN_FLAGS.has(token) || token.includes("*")) {
        errors.push(`forbidden auto-scan/write flag or glob in mcpTemplate args: "${token}"`);
      }
    }
  }

  // 7. Hard G1 Security Invariant: referenced hooks must remain warn-only by default (no --strict)
  if (typeof manifest.hooks === "string") {
    try {
      const hookPath = resolveInsideRepo(manifest.hooks, root);
      if (fs.existsSync(hookPath)) {
        const hookRaw = fs.readFileSync(hookPath, "utf8");
        const hookJson = JSON.parse(hookRaw);
        if (hookJson.hooks) {
          for (const eventEntries of Object.values(hookJson.hooks)) {
            for (const group of eventEntries ?? []) {
              for (const h of group.hooks ?? []) {
                if (typeof h?.command === "string" && /\B--strict\b/u.test(h.command)) {
                  errors.push(`default hook command in ${manifest.hooks} must stay warn-only (found --strict)`);
                }
              }
            }
          }
        } else if (hookJson.events) {
          if (hookJson.action_authorized !== false) {
            errors.push(`hook recipe ${manifest.hooks} must set action_authorized: false`);
          }
          for (const ev of Object.values(hookJson.events)) {
            if (Array.isArray(ev?.command) && ev.command.includes("--strict")) {
              errors.push(`default hook recipe command in ${manifest.hooks} must stay warn-only (found --strict)`);
            }
          }
        }
      }
    } catch (err) {
      errors.push(`failed to validate hooks file ${manifest.hooks}: ${err.message}`);
    }
  }

  return { valid: errors.length === 0, errors };
}

test("all 5 native plugin & marketplace manifests parse cleanly, satisfy naming/hygiene gates, and resolve existing repo paths", () => {
  for (const [key, relPath] of Object.entries(MANIFEST_PATHS)) {
    const { raw, data } = readJson(relPath);
    assert.ok(data && typeof data === "object", `${key} (${relPath}) must be a JSON object`);
    assert.deepEqual(
      findCurrentNameResiduals([{ path: relPath, text: raw }]),
      [],
      `${relPath} failed current-name/hygiene scan`,
    );
    assertPublicGitHubUrlsOnly(raw, relPath);
  }

  // Validate both marketplaces
  for (const relPath of [MANIFEST_PATHS.claudeMarketplace, MANIFEST_PATHS.codexMarketplace]) {
    const { data } = readJson(relPath);
    assert.equal(data.name, "aikdna-kdna-skills", relPath);
    assert.equal(data.owner?.name, "AIKDNA", relPath);
    assert.ok(Array.isArray(data.plugins) && data.plugins.length === 1, relPath);
    const entry = data.plugins[0];
    assert.equal(entry.name, "kdna", relPath);
    assert.equal(entry.version, MCP_PKG.version, relPath);
    const sourceDir = resolveInsideRepo(entry.source);
    assert.ok(fs.existsSync(sourceDir), `${relPath} source missing: ${entry.source}`);
    if (entry.manifest) {
      const manifestFile = resolveInsideRepo(entry.manifest);
      assert.ok(fs.existsSync(manifestFile), `${relPath} manifest missing: ${entry.manifest}`);
    }
  }

  // Validate all 3 host plugin manifests
  for (const relPath of [
    MANIFEST_PATHS.claudePlugin,
    MANIFEST_PATHS.codexPlugin,
    MANIFEST_PATHS.antigravityPlugin,
  ]) {
    const { data } = readJson(relPath);
    const res = validatePluginManifestObject(data, { relPath });
    assert.equal(res.valid, true, `${relPath} validation errors: ${JSON.stringify(res.errors)}`);
  }

  // Codex OpenAI interface shortDescription <= 30 chars
  const codex = readJson(MANIFEST_PATHS.codexPlugin).data;
  const shortDesc = codex.extensions?.["com.openai"]?.interface?.shortDescription;
  assert.equal(typeof shortDesc, "string");
  assert.ok(shortDesc.length > 0 && shortDesc.length <= 30, `shortDescription exceeds 30 chars: "${shortDesc}"`);

  // Antigravity root plugin.json has displayName and suggestedPrompts
  const agy = readJson(MANIFEST_PATHS.antigravityPlugin).data;
  assert.equal(agy.displayName, "KDNA");
  assert.ok(Array.isArray(agy.suggestedPrompts) && agy.suggestedPrompts.length >= 2);
});

test("zero duplicated SKILL.md files exist inside plugin manifest directories", () => {
  for (const dir of [".claude-plugin", ".agents", ".codex-plugin"]) {
    const fullDir = path.join(REPO_ROOT, dir);
    const found = [];
    function walk(d) {
      for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, entry.name);
        if (entry.isDirectory()) walk(p);
        else if (entry.name === "SKILL.md") found.push(p);
      }
    }
    walk(fullDir);
    assert.deepEqual(found, [], `${dir} must reuse root skills without duplicating SKILL.md`);
  }
});

test("negative controls: validator rejects missing --allow-read, auto-scan flags, dead paths, private repo URLs, and auto-starting mcpServers", () => {
  const base = readJson(MANIFEST_PATHS.claudePlugin).data;

  // 1. Missing --allow-read
  const noAllowRead = structuredClone(base);
  noAllowRead.mcpTemplate.mcpServers.kdna.args = [
    "-y",
    "@aikdna/kdna-mcp-server@0.10.0",
    "--asset",
    "/abs/work.kdna",
  ];
  assert.equal(validatePluginManifestObject(noAllowRead, { relPath: "test.json" }).valid, false);

  // 2. Directory auto-scanning flag
  const autoScan = structuredClone(base);
  autoScan.mcpTemplate.mcpServers.kdna.args.push("--scan");
  assert.equal(validatePluginManifestObject(autoScan, { relPath: "test.json" }).valid, false);

  // 3. Glob wildcard in --asset
  const globAsset = structuredClone(base);
  globAsset.mcpTemplate.mcpServers.kdna.args = [
    "-y",
    "@aikdna/kdna-mcp-server@0.10.0",
    "--asset",
    "/abs/*.kdna",
    "--allow-read",
  ];
  assert.equal(validatePluginManifestObject(globAsset, { relPath: "test.json" }).valid, false);

  // 4. Dead skill path
  const deadSkill = structuredClone(base);
  deadSkill.skills = ["./kdna-loader", "./missing-skill"];
  assert.equal(validatePluginManifestObject(deadSkill, { relPath: "test.json" }).valid, false);

  // 5. Auto-starting live mcpServers on plugin enable
  const liveMcp = structuredClone(base);
  liveMcp.mcpServers = { kdna: { command: "npx", args: ["-y", "@aikdna/kdna-mcp-server@0.10.0"] } };
  assert.equal(validatePluginManifestObject(liveMcp, { relPath: "test.json" }).valid, false);

  // 6. Private repository URL leak
  const privateRepo = structuredClone(base);
  privateRepo.repository = "https://github.com/aikdna/" + ["kdna", "-library"].join("");
  assert.equal(validatePluginManifestObject(privateRepo, { relPath: "test.json" }).valid, false);
});
