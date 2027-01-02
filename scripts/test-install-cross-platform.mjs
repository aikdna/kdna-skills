import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  buildMcpConfigSnippet,
  mergeMcpConfigFile,
  resolveHostTarget,
} from "./install-cross-platform.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "..");
const INSTALLER = path.join(REPO_ROOT, "scripts", "install-cross-platform.mjs");

function runNodeInstaller(args, envOverrides = {}) {
  return spawnSync(process.execPath, [INSTALLER, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env: { ...process.env, ...envOverrides },
  });
}

test("install-cross-platform.mjs supports all 7 Hosts across simulated Windows, Linux, and macOS paths", () => {
  // 1. Path resolution parity across win32, linux, and darwin
  const winCases = [
    ["claude", "C:\\Users\\Alice\\.claude\\skills"],
    ["codex", "C:\\Users\\Alice\\.codex\\skills"],
    ["cursor", "C:\\Users\\Alice\\.cursor\\skills"],
    ["opencode", "C:\\Users\\Alice\\.agents\\skills"],
    ["copilot", "C:\\Users\\Alice\\.agents\\skills"],
    ["antigravity", "C:\\Users\\Alice\\.gemini\\config\\skills"],
    ["workbuddy", "C:\\Users\\Alice\\.workbuddy\\skills"],
  ];
  for (const [hostId, expected] of winCases) {
    const resolved = resolveHostTarget(hostId, { homeDir: "C:\\Users\\Alice", platform: "win32" });
    assert.equal(resolved.skillBase, expected, `win32 ${hostId}`);
  }

  for (const platform of ["linux", "darwin"]) {
    const home = platform === "linux" ? "/home/alice" : "/var/empty/alice";
    assert.equal(
      resolveHostTarget("workbuddy", { homeDir: home, platform }).skillBase,
      `${home}/.workbuddy/skills`,
      `${platform} workbuddy`,
    );
    assert.equal(
      resolveHostTarget("antigravity", { homeDir: home, platform }).skillBase,
      `${home}/.gemini/config/skills`,
      `${platform} antigravity`,
    );
  }

  // 2. End-to-end file placement under isolated simulated home directories
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "kdna-xplat-hosts-"));
  try {
    const hosts = [
      ["--claude", [".claude", "skills"]],
      ["--codex", [".codex", "skills"]],
      ["--cursor", [".cursor", "skills"]],
      ["--opencode", [".agents", "skills"]],
      ["--copilot", [".agents", "skills"]],
      ["--antigravity", [".gemini", "config", "skills"]],
      ["--workbuddy", [".workbuddy", "skills"]],
    ];
    for (const [flag, segments] of hosts) {
      const simHome = path.join(tmpRoot, `home-${flag.slice(2)}`);
      fs.mkdirSync(simHome, { recursive: true });
      const res = runNodeInstaller([flag, "--home", simHome]);
      assert.equal(res.status, 0, `${flag}: ${res.stdout}${res.stderr}`);
      const base = path.join(simHome, ...segments);
      assert.equal(fs.existsSync(path.join(base, "kdna-loader", "SKILL.md")), true);
      assert.equal(fs.existsSync(path.join(base, "kdna-loader", "references", "cli-and-mcp-workflows.md")), true);
      assert.equal(fs.existsSync(path.join(base, "kdna-loader", "references", "multi-asset-and-epistemic-rules.md")), true);
      assert.equal(fs.existsSync(path.join(base, "kdna-creator", "SKILL.md")), true);
      assert.equal(fs.existsSync(path.join(base, "kdna-creator", "agents", "openai.yaml")), true);
      assert.equal(fs.existsSync(path.join(base, "kdna-creator", "references", "taste-and-design-md.md")), true);
      assert.equal(fs.existsSync(path.join(base, "kdna-creator", "scripts", "native-asset-review.mjs")), true);

      // Re-run exits 0 cleanly without overwriting
      const rerun = runNodeInstaller([flag, "--home", simHome]);
      assert.equal(rerun.status, 0, rerun.stdout + rerun.stderr);
      assert.match(rerun.stdout, /already has the exact selected KDNA Skill files/);
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("install-cross-platform.mjs handles --only, --check, --upgrade, --force, and symlink refusal", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "kdna-xplat-upgrade-"));
  const targetDir = path.join(tmpRoot, "win-style-dir", ".workbuddy", "skills");
  try {
    // Seed legacy files + modified SKILL.md
    const seed = (rel, text) => {
      const full = path.join(targetDir, ...rel.split("/"));
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, text, "utf8");
    };
    seed("kdna-loader/SKILL.md", "---\nname: kdna-loader\nversion: 0.42.0\n---\n# old\n");
    seed("kdna-loader/scripts/verify-cli-installation.mjs", "// legacy\n");
    seed("kdna-loader/references/current-cli-binding.json", "{}\n");

    // --check reports drift/orphans without mutating
    const check = runNodeInstaller(["--dir", targetDir, "--only", "loader", "--check"]);
    assert.equal(check.status, 2);
    assert.match(check.stderr, /version drift detected/);
    assert.match(check.stderr, /current-cli-binding\.json/);
    assert.equal(fs.existsSync(path.join(targetDir, "kdna-loader", "scripts", "verify-cli-installation.mjs")), true);

    // Default install refuses overwriting modified file (exit 2)
    const refused = runNodeInstaller(["--dir", targetDir, "--only", "loader"]);
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /already has modified Skill file/);

    // --upgrade replaces loader files and prunes legacy orphans while keeping new references
    const upgraded = runNodeInstaller(["--dir", targetDir, "--only", "loader", "--upgrade"]);
    assert.equal(upgraded.status, 0, upgraded.stdout + upgraded.stderr);
    assert.equal(fs.existsSync(path.join(targetDir, "kdna-loader", "scripts")), false);
    assert.equal(fs.existsSync(path.join(targetDir, "kdna-loader", "references", "current-cli-binding.json")), false);
    assert.equal(fs.existsSync(path.join(targetDir, "kdna-loader", "references", "cli-and-mcp-workflows.md")), true);
    assert.equal(fs.existsSync(path.join(targetDir, "kdna-creator", "SKILL.md")), false);

    // Post-upgrade --check passes cleanly
    const checkAfter = runNodeInstaller(["--dir", targetDir, "--only", "loader", "--check"]);
    assert.equal(checkAfter.status, 0, checkAfter.stdout + checkAfter.stderr);

    // Symlink at destination is refused with exit 2
    const outside = path.join(tmpRoot, "outside.txt");
    fs.writeFileSync(outside, "KEEP_ME\n", "utf8");
    const symDir = path.join(tmpRoot, "sym-skills");
    fs.mkdirSync(path.join(symDir, "kdna-loader"), { recursive: true });
    fs.symlinkSync(outside, path.join(symDir, "kdna-loader", "SKILL.md"));
    const symRes = runNodeInstaller(["--dir", symDir, "--only", "loader", "--force"]);
    assert.equal(symRes.status, 2);
    assert.match(symRes.stderr, /symlink \(refused\)/);
    assert.equal(fs.readFileSync(outside, "utf8"), "KEEP_ME\n");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("install-cross-platform.mjs generates OS-specific MCP snippets and merges JSON configs safely without clobbering", () => {
  // Windows npx.cmd & JSON-escaped C:\\ paths
  const winWorkBuddy = buildMcpConfigSnippet({
    hostId: "workbuddy",
    platform: "win32",
    assets: ["C:\\Users\\author\\Documents\\work.kdna"],
    allowRead: true,
    useNpx: true,
  });
  assert.equal(winWorkBuddy.format, "json");
  assert.equal(winWorkBuddy.entry.command, "npx.cmd");
  assert.deepEqual(winWorkBuddy.entry.args, [
    "-y",
    "@aikdna/kdna-mcp-server@0.12.0",
    "--asset",
    "C:\\Users\\author\\Documents\\work.kdna",
    "--allow-read",
  ]);
  const parsedWin = JSON.parse(winWorkBuddy.content);
  assert.ok(winWorkBuddy.content.includes("C:\\\\Users\\\\author\\\\Documents\\\\work.kdna"));
  assert.equal(parsedWin.mcpServers.kdna.command, "npx.cmd");

  // POSIX (Linux/macOS) OpenCode 2.5.1 format (mcp.servers.kdna)
  const posixOpencode = buildMcpConfigSnippet({
    hostId: "opencode",
    platform: "linux",
    assets: ["/opt/assets/work.kdna"],
    allowRead: true,
    useNpx: true,
  });
  assert.equal(posixOpencode.format, "json");
  assert.deepEqual(posixOpencode.containerPath, ["mcp", "servers"]);
  assert.deepEqual(JSON.parse(posixOpencode.content), {
    mcp: {
      servers: {
        kdna: {
          type: "local",
          command: ["npx", "-y", "@aikdna/kdna-mcp-server@0.12.0", "--asset", "/opt/assets/work.kdna", "--allow-read"],
          enabled: true,
        },
      },
    },
  });

  // Codex TOML snippet on Windows
  const winCodex = buildMcpConfigSnippet({
    hostId: "codex",
    platform: "win32",
    assets: ["D:\\kdna\\a.kdna"],
    allowRead: true,
    useNpx: true,
  });
  assert.equal(winCodex.format, "toml");
  assert.match(winCodex.content, /^\[mcp_servers\.kdna\]/m);
  assert.match(winCodex.content, /command = "npx\.cmd"/);

  // Safe merge preserves sibling servers & custom keys; refuses invalid JSON and missing --asset/--allow-read
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "kdna-xplat-mcp-"));
  try {
    const wbConfig = path.join(tmpRoot, ".workbuddy", "mcp.json");
    fs.mkdirSync(path.dirname(wbConfig), { recursive: true });
    fs.writeFileSync(
      wbConfig,
      JSON.stringify({
        mcpServers: {
          existingTool: { command: "uvx", args: ["some-tool"] },
        },
        disabledMcpServers: ["legacy"],
      }, null, 2),
      "utf8",
    );

    const skillDir = path.join(tmpRoot, ".workbuddy", "skills");
    // Missing --asset / --allow-read must fail closed without touching config
    const noAsset = runNodeInstaller(["--workbuddy", "--home", tmpRoot, "--write-mcp-config", wbConfig]);
    assert.equal(noAsset.status, 1);
    assert.equal(JSON.parse(fs.readFileSync(wbConfig, "utf8")).mcpServers.kdna, undefined);

    // Explicit --asset + --allow-read merges cleanly and preserves existingTool & disabledMcpServers
    const mergedRes = runNodeInstaller([
      "--workbuddy",
      "--home",
      tmpRoot,
      "--platform",
      "win32",
      "--write-mcp-config",
      wbConfig,
      "--asset",
      "C:\\Users\\author\\work.kdna",
      "--allow-read",
    ]);
    assert.equal(mergedRes.status, 0, mergedRes.stdout + mergedRes.stderr);
    const updated = JSON.parse(fs.readFileSync(wbConfig, "utf8"));
    assert.deepEqual(updated.mcpServers.existingTool, { command: "uvx", args: ["some-tool"] });
    assert.deepEqual(updated.disabledMcpServers, ["legacy"]);
    assert.ok(updated.mcpServers.kdna.args.includes("C:\\Users\\author\\work.kdna"));

    // Malformed JSON config is refused without clobbering
    const badJsonPath = path.join(tmpRoot, "broken.json");
    fs.writeFileSync(badJsonPath, "{ not valid json", "utf8");
    assert.throws(() => mergeMcpConfigFile(badJsonPath, winWorkBuddy), (err) => err.code === "INSTALL_INVALID_JSON");
    assert.equal(fs.readFileSync(badJsonPath, "utf8"), "{ not valid json");
    assert.equal(fs.existsSync(path.join(skillDir, "kdna-loader", "SKILL.md")), true);

    // Cross-generating win32 on POSIX must emit portable npx.cmd without local POSIX->UNC path leakage
    if (process.platform !== "win32") {
      assert.equal(updated.mcpServers.kdna.command, "npx.cmd");
      assert.ok(!updated.mcpServers.kdna.args.some(arg => arg.startsWith("\\\\")));
      const crossWin = buildMcpConfigSnippet({
        hostId: "claude",
        platform: "win32",
        assets: ["C:\\Users\\author\\work.kdna"],
        allowRead: true,
      });
      assert.equal(crossWin.entry.command, "npx.cmd");
      assert.ok(!crossWin.entry.args.some(arg => arg.startsWith("\\\\")));
    }

    // mergeMcpConfigFile writes a .bak backup of the pre-existing file and refuses symlinked parent dirs
    assert.equal(fs.existsSync(`${wbConfig}.bak`), true);
    assert.deepEqual(JSON.parse(fs.readFileSync(`${wbConfig}.bak`, "utf8")).mcpServers.kdna, undefined);

    const realParent = path.join(tmpRoot, "real-parent");
    const realExistingSub = path.join(realParent, "existing-sub");
    const symParent = path.join(tmpRoot, "sym-parent");
    fs.mkdirSync(realExistingSub, { recursive: true });
    fs.symlinkSync(realParent, symParent, "dir");
    assert.throws(
      () => mergeMcpConfigFile(path.join(symParent, "mcp.json"), winWorkBuddy),
      (err) => err.code === "INSTALL_SYMLINK_REFUSED",
    );
    assert.throws(
      () => mergeMcpConfigFile(path.join(symParent, "nested", "mcp.json"), winWorkBuddy),
      (err) => err.code === "INSTALL_SYMLINK_REFUSED",
    );
    assert.throws(
      () => mergeMcpConfigFile(path.join(symParent, "existing-sub", "mcp.json"), winWorkBuddy),
      (err) => err.code === "INSTALL_SYMLINK_REFUSED",
    );
    assert.equal(fs.existsSync(path.join(realExistingSub, "mcp.json")), false);

    // Legacy orphan pruning must refuse symlinks before fs.rmSync
    const orphanTarget = path.join(tmpRoot, "precious.txt");
    fs.writeFileSync(orphanTarget, "DO_NOT_DELETE\n", "utf8");
    const orphanSymBase = path.join(tmpRoot, "orphan-sym-skills");
    fs.mkdirSync(path.join(orphanSymBase, "kdna-loader", "references"), { recursive: true });
    fs.symlinkSync(orphanTarget, path.join(orphanSymBase, "kdna-loader", "references", "current-cli-binding.json"));
    const orphanSymRes = runNodeInstaller(["--dir", orphanSymBase, "--only", "loader", "--upgrade"]);
    assert.equal(orphanSymRes.status, 2);
    assert.match(orphanSymRes.stderr, /symlink \(refused\)/);
    assert.equal(fs.readFileSync(orphanTarget, "utf8"), "DO_NOT_DELETE\n");

    // Static checks on install.ps1 hardening (dangling symlink detection, pre-prune reparse check, backticks, ExecutionPolicy, Antigravity & OpenCode 2.5.1 parity)
    const ps1 = fs.readFileSync(path.join(REPO_ROOT, "install.ps1"), "utf8");
    assert.match(ps1, /Get-Item -LiteralPath \$cur -Force -ErrorAction SilentlyContinue/);
    assert.match(ps1, /Assert-NotReparsePoint \$SkillBase \$rel\r?\n\s*\$dst = Join-Path \$SkillBase \(\$rel -replace "\/", "\\"\)\r?\n\s*Remove-Item/);
    assert.match(ps1, /Write-Host 'an asset\. Use `@aikdna\/kdna-cli@0\.50\.0`/);
    assert.match(ps1, /-ExecutionPolicy Bypass/);
    assert.match(ps1, /\.gemini\\config\\skills/);
    assert.doesNotMatch(ps1, /\.gemini\\antigravity\\skills/);
    assert.match(ps1, /\$payload = @\{ mcp = @\{ servers = @\{ kdna =/);
    assert.ok(!winCodex.content.includes("required = true"));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("install-cross-platform.mjs merges OpenCode 2.5.1 mcp.servers.kdna without clobbering and keeps Antigravity symlink refusal intact", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "kdna-xplat-agy-oc-"));
  try {
    // 1. OpenCode 2.5.1 nested merge preserves top-level keys, sibling mcp keys, and sibling mcp.servers entries
    const ocConfig = path.join(tmpRoot, "opencode.json");
    fs.writeFileSync(
      ocConfig,
      JSON.stringify({
        theme: "dark",
        mcp: {
          timeout: 30,
          servers: {
            existingServer: { type: "local", command: ["uvx", "other-tool"], enabled: true },
          },
        },
      }, null, 2),
      "utf8",
    );
    const ocHome = path.join(tmpRoot, "oc-home");
    fs.mkdirSync(ocHome, { recursive: true });
    const ocRes = runNodeInstaller([
      "--opencode",
      "--home",
      ocHome,
      "--write-mcp-config",
      ocConfig,
      "--asset",
      "/opt/assets/work.kdna",
      "--allow-read",
    ]);
    assert.equal(ocRes.status, 0, ocRes.stdout + ocRes.stderr);
    const mergedOc = JSON.parse(fs.readFileSync(ocConfig, "utf8"));
    assert.equal(mergedOc.theme, "dark");
    assert.equal(mergedOc.mcp.timeout, 30);
    assert.deepEqual(mergedOc.mcp.servers.existingServer, {
      type: "local",
      command: ["uvx", "other-tool"],
      enabled: true,
    });
    assert.equal(mergedOc.mcp.servers.kdna.type, "local");
    assert.equal(mergedOc.mcp.servers.kdna.enabled, true);
    assert.ok(mergedOc.mcp.servers.kdna.command.includes("/opt/assets/work.kdna"));
    assert.equal(mergedOc.mcp.kdna, undefined);
    assert.equal(fs.existsSync(`${ocConfig}.bak`), true);

    // Malformed nested mcp or mcp.servers must fail closed without modifying file
    const ocSnippet = buildMcpConfigSnippet({
      hostId: "opencode",
      platform: "linux",
      assets: ["/opt/assets/work.kdna"],
      allowRead: true,
      useNpx: true,
    });
    for (const badPayload of ['{"mcp": []}', '{"mcp": {"servers": "invalid"}}']) {
      const badPath = path.join(tmpRoot, `bad-oc-${Math.random().toString(16).slice(2)}.json`);
      fs.writeFileSync(badPath, badPayload, "utf8");
      assert.throws(() => mergeMcpConfigFile(badPath, ocSnippet), (err) => err.code === "INSTALL_INVALID_JSON");
      assert.equal(fs.readFileSync(badPath, "utf8"), badPayload);
    }

    // 2. Real Antigravity symlink layout succeeds while canonical destination symlink is still refused
    const agyHome = path.join(tmpRoot, "agy-home");
    const canonicalSkills = path.join(agyHome, ".gemini", "config", "skills");
    const legacyDir = path.join(agyHome, ".gemini", "antigravity");
    fs.mkdirSync(canonicalSkills, { recursive: true });
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.symlinkSync(canonicalSkills, path.join(legacyDir, "skills"));

    const agyInstall = runNodeInstaller(["--antigravity", "--home", agyHome]);
    assert.equal(agyInstall.status, 0, agyInstall.stdout + agyInstall.stderr);
    const agyCheck = runNodeInstaller(["--antigravity", "--home", agyHome, "--check"]);
    assert.equal(agyCheck.status, 0, agyCheck.stdout + agyCheck.stderr);
    assert.match(agyCheck.stdout, /is up to date/);

    const evilHome = path.join(tmpRoot, "evil-agy-home");
    const outsideVictim = path.join(tmpRoot, "outside-victim");
    fs.mkdirSync(outsideVictim, { recursive: true });
    fs.mkdirSync(path.join(evilHome, ".gemini", "config"), { recursive: true });
    fs.symlinkSync(outsideVictim, path.join(evilHome, ".gemini", "config", "skills"));

    for (const extraArgs of [[], ["--check"], ["--force"], ["--upgrade"]]) {
      const res = runNodeInstaller(["--antigravity", "--home", evilHome, ...extraArgs]);
      assert.equal(res.status, 2, `antigravity root symlink (${extraArgs.join(" ")}): ${res.stdout}${res.stderr}`);
      assert.match(res.stderr, /Destination skills root is a symlink \(refused\)/);
      assert.deepEqual(fs.readdirSync(outsideVictim), []);
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
