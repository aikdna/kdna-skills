#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "..");

export const HOST_TARGETS = Object.freeze({
  claude: { id: "claude", name: "Claude Code", segments: [".claude", "skills"], mcpKind: "mcpServers", defaultMcpFile: ".mcp.json" },
  codex: { id: "codex", name: "Codex", segments: [".codex", "skills"], mcpKind: "toml", defaultMcpFile: "config.toml" },
  cursor: { id: "cursor", name: "Cursor", segments: [".cursor", "skills"], mcpKind: "mcpServers", defaultMcpFile: "mcp.json" },
  opencode: { id: "opencode", name: "OpenCode", segments: [".agents", "skills"], mcpKind: "opencode", defaultMcpFile: "opencode.json" },
  copilot: { id: "copilot", name: "GitHub Copilot-compatible agents", segments: [".agents", "skills"], mcpKind: "servers", defaultMcpFile: "mcp.json" },
  antigravity: { id: "antigravity", name: "Antigravity", segments: [".gemini", "config", "skills"], mcpKind: "mcpServers", defaultMcpFile: "mcp_config.json" },
  workbuddy: { id: "workbuddy", name: "WorkBuddy", segments: [".workbuddy", "skills"], mcpKind: "mcpServers", defaultMcpFile: "mcp.json" },
});

export const SKILL_FILES = Object.freeze({
  loader: [
    "kdna-loader/SKILL.md",
    "kdna-loader/references/cli-and-mcp-workflows.md",
    "kdna-loader/references/multi-asset-and-epistemic-rules.md",
  ],
  creator: [
    "kdna-creator/SKILL.md",
    "kdna-creator/agents/openai.yaml",
    "kdna-creator/references/authoring-and-protection.md",
    "kdna-creator/references/co-creation-craft.md",
    "kdna-creator/references/draft-schema-and-methods.md",
    "kdna-creator/references/native-asset-authoring.md",
    "kdna-creator/references/taste-and-design-md.md",
    "kdna-creator/scripts/native-asset-review.mjs",
  ],
});

export const LEGACY_FILES = Object.freeze({
  loader: [
    "kdna-loader/scripts/verify-cli-installation.mjs",
    "kdna-loader/references/current-cli-binding.json",
  ],
  creator: [
    "kdna-creator/references/component-creation-draft.md",
    "kdna-creator/references/current-studio-binding.json",
    "kdna-creator/references/guide-source-binding.json",
    "kdna-creator/references/local-password-and-review.md",
    "kdna-creator/references/studio-protected-host.md",
    "kdna-creator/references/terminal-api.md",
    "kdna-creator/references/terminal-session.md",
    "kdna-creator/scripts/check-studio-cli-binding.mjs",
    "kdna-creator/scripts/verify-studio-installation.mjs",
    "kdna-creator/scripts/studio-local-launcher.cjs",
    "kdna-creator/scripts/studio-local-launcher.test.cjs",
    "kdna-creator/scripts/studio-protected-host.cjs",
    "kdna-creator/scripts/studio-protected-host.test.cjs",
    "kdna-creator/scripts/fixtures/partial-write-preload.cjs",
    "kdna-creator/scripts/native-asset-review.test.mjs",
  ],
});

const EMPTY_LEGACY_DIRS = Object.freeze({
  loader: ["kdna-loader/scripts"],
  creator: ["kdna-creator/scripts/fixtures"],
});

export class InstallerError extends Error {
  constructor(code, message, exitCode = 1) {
    super(message);
    this.code = code;
    this.exitCode = exitCode;
  }
}

export function extractFrontmatterField(filePath, key) {
  if (!fs.existsSync(filePath)) return "";
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  if (lines[0] !== "---") return "";
  const prefix = `${key}:`;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line === "---") break;
    if (line.startsWith(prefix)) {
      let val = line.slice(prefix.length).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      return val;
    }
  }
  return "";
}

export function resolveHomeDir(platform = process.platform, env = process.env, explicitHome = null) {
  if (explicitHome) return explicitHome;
  if (platform === "win32") {
    return env.USERPROFILE || (env.HOMEDRIVE && env.HOMEPATH ? `${env.HOMEDRIVE}${env.HOMEPATH}` : os.homedir());
  }
  return env.HOME || os.homedir();
}

export function resolveHostTarget(hostKey, { homeDir, platform = process.platform } = {}) {
  const spec = HOST_TARGETS[hostKey];
  if (!spec) throw new InstallerError("INSTALL_INVALID_HOST", `Unknown Host: ${hostKey}`, 1);
  const pathImpl = platform === "win32" ? path.win32 : path.posix;
  const baseHome = homeDir ?? resolveHomeDir(platform);
  return {
    ...spec,
    skillBase: pathImpl.join(baseHome, ...spec.segments),
  };
}

function rejectSymlinkPath(skillBase, targetRel, fsImpl = fs) {
  try {
    const rootStat = fsImpl.lstatSync(skillBase);
    if (rootStat.isSymbolicLink()) {
      throw new InstallerError("INSTALL_SYMLINK_REFUSED", `Destination skills root is a symlink (refused): ${skillBase}`, 2);
    }
  } catch (err) {
    if (err instanceof InstallerError) throw err;
    if (err?.code !== "ENOENT") throw err;
  }

  let cur = skillBase;
  for (const part of targetRel.split("/")) {
    if (!part) continue;
    cur = path.join(cur, part);
    try {
      const stat = fsImpl.lstatSync(cur);
      if (stat.isSymbolicLink()) {
        throw new InstallerError("INSTALL_SYMLINK_REFUSED", `Destination path is a symlink (refused): ${cur}`, 2);
      }
    } catch (err) {
      if (err instanceof InstallerError) throw err;
      if (err?.code === "ENOENT") break;
      throw err;
    }
  }
}

function removeEmptyDir(dirPath) {
  try {
    const stat = fs.lstatSync(dirPath);
    if (!stat.isSymbolicLink() && stat.isDirectory()) {
      const entries = fs.readdirSync(dirPath);
      if (entries.length === 0) fs.rmdirSync(dirPath);
    }
  } catch {
    // Ignore best-effort cleanup errors on non-empty, missing, or protected dirs
  }
}

export function buildMcpConfigSnippet({
  hostId = "claude",
  platform = process.platform,
  repoRoot = REPO_ROOT,
  assets = [],
  allowRead = false,
  useNpx = false,
} = {}) {
  const spec = HOST_TARGETS[hostId] ?? { id: "custom", name: "Custom Host", mcpKind: "mcpServers" };
  const pathImpl = platform === "win32" ? path.win32 : path.posix;
  const sampleAsset = platform === "win32" ? "C:\\Users\\author\\Documents\\selected.kdna" : "/absolute/selected.kdna";
  const selectedAssets = assets.length > 0 ? assets : [sampleAsset];

  let command;
  let baseArgs;
  const localServer = path.join(repoRoot, "mcp-server", "bin", "kdna-mcp.mjs");
  const localCliReady = fs.existsSync(path.join(repoRoot, "mcp-server", "node_modules", "@aikdna", "kdna-cli", "package.json"));
  const crossGenerating = platform !== process.platform;

  if (!useNpx && localCliReady && !crossGenerating) {
    command = platform === "win32" ? (process.execPath || "C:\\Program Files\\nodejs\\node.exe") : process.execPath;
    baseArgs = [platform === "win32" ? pathImpl.normalize(localServer) : localServer];
  } else {
    command = platform === "win32" ? "npx.cmd" : "npx";
    baseArgs = ["-y", "@aikdna/kdna-mcp-server@0.12.0"];
  }

  const args = [...baseArgs];
  for (const assetPath of selectedAssets) {
    args.push("--asset", assetPath);
  }
  if (allowRead || assets.length === 0) {
    args.push("--allow-read");
  }

  if (spec.mcpKind === "toml") {
    const tomlEscape = (value) => JSON.stringify(value);
    const toml = [
      "[mcp_servers.kdna]",
      `command = ${tomlEscape(command)}`,
      `args = [${args.map(tomlEscape).join(", ")}]`,
    ].join("\n");
    return { format: "toml", content: toml, entry: { command, args } };
  }

  if (spec.mcpKind === "opencode") {
    const obj = {
      mcp: {
        servers: {
          kdna: {
            type: "local",
            command: [command, ...args],
            enabled: true,
          },
        },
      },
    };
    return {
      format: "json",
      content: JSON.stringify(obj, null, 2),
      entry: obj.mcp.servers.kdna,
      containerKey: "mcp",
      containerPath: ["mcp", "servers"],
    };
  }

  if (spec.mcpKind === "servers") {
    const obj = {
      servers: {
        kdna: {
          type: "stdio",
          command,
          args,
        },
      },
    };
    return { format: "json", content: JSON.stringify(obj, null, 2), entry: obj.servers.kdna, containerKey: "servers" };
  }

  const obj = {
    mcpServers: {
      kdna: {
        command,
        args,
      },
    },
  };
  return { format: "json", content: JSON.stringify(obj, null, 2), entry: obj.mcpServers.kdna, containerKey: "mcpServers" };
}

const DARWIN_SYSTEM_SYMLINKS = new Map([
  ["/var", "private/var"],
  ["/tmp", "private/tmp"],
  ["/etc", "private/etc"],
]);

function assertSafeConfigParent(configPath) {
  const parentDir = path.dirname(path.resolve(configPath));
  const parsed = path.parse(parentDir);
  const rel = parentDir.slice(parsed.root.length);
  const segments = rel.split(path.sep).filter(Boolean);
  let cursor = parsed.root;
  for (const seg of segments) {
    cursor = path.join(cursor, seg);
    let st;
    try {
      st = fs.lstatSync(cursor);
    } catch (err) {
      if (err?.code === "ENOENT") return;
      throw err;
    }
    if (st.isSymbolicLink()) {
      if (process.platform === "darwin" && DARWIN_SYSTEM_SYMLINKS.has(cursor)) {
        try {
          if (fs.readlinkSync(cursor) === DARWIN_SYSTEM_SYMLINKS.get(cursor)) continue;
        } catch { /* fall through to refuse */ }
      }
      throw new InstallerError("INSTALL_SYMLINK_REFUSED", `Destination MCP config parent directory is a symlink (refused): ${cursor}`, 2);
    }
    if (!st.isDirectory()) {
      throw new InstallerError("INSTALL_NOT_DIRECTORY", `Destination MCP config parent is not a directory: ${cursor}`, 2);
    }
  }
}

export function mergeMcpConfigFile(configPath, snippet) {
  if (snippet.format !== "json") {
    throw new InstallerError("INSTALL_UNSUPPORTED_MCP_WRITE", "Automatic config merge supports JSON configs only; paste the TOML snippet into Codex config.toml manually.", 1);
  }
  assertSafeConfigParent(configPath);
  let existingStat = null;
  try {
    existingStat = fs.lstatSync(configPath);
    if (existingStat.isSymbolicLink()) {
      throw new InstallerError("INSTALL_SYMLINK_REFUSED", `Destination MCP config is a symlink (refused): ${configPath}`, 2);
    }
    if (!existingStat.isFile()) {
      throw new InstallerError("INSTALL_NOT_FILE", `Destination MCP config exists and is not a regular file: ${configPath}`, 2);
    }
  } catch (err) {
    if (err instanceof InstallerError) throw err;
    if (err?.code !== "ENOENT") throw err;
  }

  let existing = {};
  if (existingStat) {
    const raw = fs.readFileSync(configPath, "utf8").trim();
    if (raw.length > 0) {
      try {
        existing = JSON.parse(raw);
      } catch {
        throw new InstallerError("INSTALL_INVALID_JSON", `Existing MCP config is not valid JSON (refused without modifying): ${configPath}`, 2);
      }
      if (!existing || typeof existing !== "object" || Array.isArray(existing)) {
        throw new InstallerError("INSTALL_INVALID_JSON", `Existing MCP config must be a JSON object: ${configPath}`, 2);
      }
    }
  }

  const containerPath = Array.isArray(snippet.containerPath) && snippet.containerPath.length > 0
    ? snippet.containerPath
    : [snippet.containerKey];

  function mergeNestedEntry(target, keys, depth = 0) {
    const key = keys[depth];
    const current = target[key];
    if (current !== undefined && (!current || typeof current !== "object" || Array.isArray(current))) {
      const dotted = keys.slice(0, depth + 1).join(".");
      throw new InstallerError("INSTALL_INVALID_JSON", `Existing "${dotted}" field is not a JSON object in ${configPath}`, 2);
    }
    const base = current || {};
    if (depth === keys.length - 1) {
      return {
        ...target,
        [key]: {
          ...base,
          kdna: snippet.entry,
        },
      };
    }
    return {
      ...target,
      [key]: mergeNestedEntry(base, keys, depth + 1),
    };
  }

  const merged = mergeNestedEntry(existing, containerPath);
  const parentDir = path.dirname(configPath);
  fs.mkdirSync(parentDir, { recursive: true });
  assertSafeConfigParent(configPath);

  if (existingStat) {
    const bakPath = `${configPath}.bak`;
    try {
      if (fs.lstatSync(bakPath).isSymbolicLink()) {
        throw new InstallerError("INSTALL_SYMLINK_REFUSED", `Destination MCP backup path is a symlink (refused): ${bakPath}`, 2);
      }
    } catch (err) {
      if (err instanceof InstallerError) throw err;
      if (err?.code !== "ENOENT") throw err;
    }
    fs.copyFileSync(configPath, bakPath);
  }

  const tmpPath = path.join(parentDir, `.${path.basename(configPath)}.tmp.${process.pid}.${randomUUID().slice(0, 8)}`);
  const mode = existingStat ? (existingStat.mode & 0o777) : 0o600;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(merged, null, 2) + "\n", { encoding: "utf8", flag: "wx", mode });
    fs.renameSync(tmpPath, configPath);
  } catch (err) {
    try { fs.rmSync(tmpPath, { force: true }); } catch { /* ignore */ }
    throw err;
  }
  return merged;
}

export function runInstall({
  hostName,
  hostId = null,
  skillBase,
  only = "both",
  check = false,
  upgrade = false,
  force = false,
  repoRoot = REPO_ROOT,
} = {}) {
  if (!skillBase) throw new InstallerError("INSTALL_MISSING_TARGET", "Choose exactly one Host or --dir target.", 1);
  if (check && (force || upgrade)) {
    throw new InstallerError("INSTALL_CONFLICT_FLAGS", "--check cannot be combined with --force or --upgrade.", 1);
  }
  if (!["loader", "creator", "both"].includes(only)) {
    throw new InstallerError("INSTALL_INVALID_ONLY", `Invalid --only value: ${only} (expected loader, creator, or both).`, 1);
  }

  const selectedSkills = only === "both" ? ["loader", "creator"] : [only];
  const relFiles = selectedSkills.flatMap((key) => SKILL_FILES[key]);
  const legacyFiles = selectedSkills.flatMap((key) => LEGACY_FILES[key]);

  for (const rel of relFiles) {
    const src = path.join(repoRoot, ...rel.split("/"));
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) {
      throw new InstallerError("INSTALL_MISSING_SOURCE", `Missing source file: ${rel}`, 1);
    }
  }

  const orphanedFiles = [];
  for (const rel of legacyFiles) {
    const dst = path.join(skillBase, ...rel.split("/"));
    try {
      fs.lstatSync(dst);
      orphanedFiles.push(rel);
    } catch (err) {
      if (err?.code !== "ENOENT") throw err;
    }
  }

  const logs = [];
  const warnings = [];
  const errors = [];

  if (check) {
    const missingFiles = [];
    const driftedFiles = [];
    let versionDrift = false;

    for (const key of selectedSkills) {
      const skillName = key === "loader" ? "kdna-loader" : "kdna-creator";
      const srcSkill = path.join(repoRoot, skillName, "SKILL.md");
      const dstSkill = path.join(skillBase, skillName, "SKILL.md");
      rejectSymlinkPath(skillBase, `${skillName}/SKILL.md`);
      const srcVer = extractFrontmatterField(srcSkill, "version");
      const srcCli = extractFrontmatterField(srcSkill, "cli_target");
      const dstVer = extractFrontmatterField(dstSkill, "version");
      const dstCli = extractFrontmatterField(dstSkill, "cli_target");
      if (!fs.existsSync(dstSkill)) {
        logs.push(`${skillName}: not installed (expected version=${srcVer || "unknown"} cli_target=${srcCli || "unknown"})`);
      } else if (dstVer !== srcVer || dstCli !== srcCli) {
        versionDrift = true;
        errors.push(`${skillName}: version drift detected (installed version=${dstVer || "<missing>"} cli_target=${dstCli || "<missing>"}; expected version=${srcVer || "unknown"} cli_target=${srcCli || "unknown"})`);
      } else {
        logs.push(`${skillName}: metadata matches (version=${dstVer} cli_target=${dstCli})`);
      }
    }

    for (const rel of relFiles) {
      const src = path.join(repoRoot, ...rel.split("/"));
      const dst = path.join(skillBase, ...rel.split("/"));
      rejectSymlinkPath(skillBase, rel);
      if (!fs.existsSync(dst)) {
        missingFiles.push(rel);
      } else {
        const dstStat = fs.lstatSync(dst);
        if (!dstStat.isFile() || !fs.readFileSync(src).equals(fs.readFileSync(dst))) {
          driftedFiles.push(rel);
        }
      }
    }

    if (missingFiles.length === 0 && driftedFiles.length === 0 && orphanedFiles.length === 0 && !versionDrift) {
      logs.push(`${hostName} KDNA Skill installation in ${skillBase} is up to date (0 missing, 0 drifted, 0 orphaned legacy files).`);
      return { exitCode: 0, installed: 0, updated: 0, pruned: 0, logs, warnings, errors, hostId };
    }

    if (missingFiles.length > 0) {
      errors.push(`Missing active Skill file(s) under ${skillBase}:`);
      for (const rel of missingFiles) errors.push(`  - ${rel}`);
    }
    if (driftedFiles.length > 0) {
      errors.push(`Drifted/modified Skill file(s) under ${skillBase}:`);
      for (const rel of driftedFiles) errors.push(`  - ${rel}`);
    }
    if (orphanedFiles.length > 0) {
      errors.push(`Orphaned legacy file(s) detected under ${skillBase}:`);
      for (const rel of orphanedFiles) errors.push(`  - ${rel}`);
    }
    errors.push("Re-run with --upgrade to update Skill files and prune orphaned legacy files.");
    return { exitCode: 2, installed: 0, updated: 0, pruned: 0, logs, warnings, errors, hostId };
  }

  const conflicts = [];
  let needWrite = false;

  for (const rel of relFiles) {
    const src = path.join(repoRoot, ...rel.split("/"));
    const dst = path.join(skillBase, ...rel.split("/"));
    rejectSymlinkPath(skillBase, rel);
    if (fs.existsSync(dst)) {
      const dstStat = fs.lstatSync(dst);
      if (!dstStat.isFile()) {
        throw new InstallerError("INSTALL_NOT_FILE", `Destination path exists and is not a regular file: ${dst}`, 2);
      }
      if (!fs.readFileSync(src).equals(fs.readFileSync(dst))) {
        if (force || upgrade) needWrite = true;
        else conflicts.push(rel);
      }
    } else {
      needWrite = true;
    }
  }

  if (conflicts.length > 0) {
    errors.push(`${hostName} already has modified Skill file(s) under ${skillBase}:`);
    for (const rel of conflicts) {
      errors.push(`  - ${path.join(skillBase, ...rel.split("/"))}`);
    }
    errors.push("Re-run with --upgrade (replaces files and prunes legacy files) or --force (replaces files only).");
    return { exitCode: 2, installed: 0, updated: 0, pruned: 0, logs, warnings, errors, hostId };
  }

  if (!needWrite && (!upgrade || orphanedFiles.length === 0)) {
    logs.push(`${hostName} already has the exact selected KDNA Skill files in ${skillBase}.`);
    if (orphanedFiles.length > 0) {
      warnings.push(`Detected ${orphanedFiles.length} orphaned legacy file(s); re-run with --upgrade to prune them.`);
    }
    return { exitCode: 0, installed: 0, updated: 0, pruned: 0, logs, warnings, errors, hostId };
  }

  let installedCount = 0;
  let updatedCount = 0;
  let prunedCount = 0;

  for (const rel of relFiles) {
    const src = path.join(repoRoot, ...rel.split("/"));
    const dst = path.join(skillBase, ...rel.split("/"));
    rejectSymlinkPath(skillBase, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    if (fs.existsSync(dst)) {
      const srcBytes = fs.readFileSync(src);
      if (srcBytes.equals(fs.readFileSync(dst))) continue;
      fs.writeFileSync(dst, srcBytes);
      updatedCount += 1;
    } else {
      fs.copyFileSync(src, dst);
      installedCount += 1;
    }
  }

  if (upgrade && orphanedFiles.length > 0) {
    for (const rel of orphanedFiles) {
      rejectSymlinkPath(skillBase, rel);
      const dst = path.join(skillBase, ...rel.split("/"));
      fs.rmSync(dst, { force: true });
      logs.push(`Pruned orphaned legacy file: ${rel}`);
      prunedCount += 1;
    }
    for (const key of selectedSkills) {
      for (const dirRel of EMPTY_LEGACY_DIRS[key]) {
        removeEmptyDir(path.join(skillBase, ...dirRel.split("/")));
      }
    }
  }

  if (upgrade) {
    logs.push(`Completed KDNA Skill upgrade for ${hostName} in ${skillBase} (installed ${installedCount} new, updated ${updatedCount}, pruned ${prunedCount} legacy file(s)).`);
  } else {
    logs.push(`Completed KDNA Skill setup for ${hostName} in ${skillBase} (installed ${installedCount} new, updated ${updatedCount}).`);
  }

  return { exitCode: 0, installed: installedCount, updated: updatedCount, pruned: prunedCount, logs, warnings, errors, hostId };
}

function printUsage() {
  process.stdout.write(`Usage: node scripts/install-cross-platform.mjs TARGET [OPTIONS]

Cross-platform zero-bash KDNA Skill installer (Windows 10/11, Linux, macOS).
Requires Node.js >= 22. Uses plain file copies (zero symlinks required).

Targets (choose exactly one):
  --claude             Claude Code (~/.claude/skills)
  --codex              Codex (~/.codex/skills)
  --cursor             Cursor (~/.cursor/skills)
  --opencode           OpenCode (~/.agents/skills)
  --copilot            GitHub Copilot-compatible agents (~/.agents/skills)
  --antigravity        Antigravity (~/.gemini/config/skills)
  --workbuddy          WorkBuddy (~/.workbuddy/skills)
  --dir <skills-root>  Explicit target skills directory

Options:
  --only loader|creator       Operate only on kdna-loader or only on kdna-creator
  --check                     Detect version/content drift and orphaned legacy files (read-only)
  --upgrade                   Replace outdated/modified Skill files and prune legacy orphans
  --force                     Update existing Skill files when local copies differ
  --mcp-config                Print an OS-native MCP config snippet for the selected Host
  --write-mcp-config <file>   Safely merge only the "kdna" entry into an existing/new JSON config
                              (requires explicit --asset <file> and --allow-read; never scans dirs)
  --asset <file>              Explicit .kdna file path for --mcp-config / --write-mcp-config (<= 16)
  --allow-read                Explicit read permission flag paired with --asset
  --platform win32|linux|darwin  Override OS formatting when printing MCP snippets
  --home <dir>                Override home directory for target resolution
  --help, -h                  Show this message
`);
}

export function parseArgs(argv) {
  const opts = {
    targets: [],
    only: "both",
    check: false,
    upgrade: false,
    force: false,
    mcpConfig: false,
    writeMcpConfig: null,
    assets: [],
    allowRead: false,
    platform: process.platform,
    home: null,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (["--claude", "--codex", "--cursor", "--opencode", "--copilot", "--antigravity", "--workbuddy"].includes(arg)) {
      opts.targets.push({ kind: "host", hostId: arg.slice(2) });
    } else if (arg === "--dir") {
      const val = argv[++i];
      if (!val || val.startsWith("-")) throw new InstallerError("INSTALL_INVALID_ARGS", "--dir requires a non-empty target path.", 1);
      opts.targets.push({ kind: "dir", dir: val });
    } else if (arg === "--only") {
      const val = argv[++i];
      if (val !== "loader" && val !== "creator") throw new InstallerError("INSTALL_INVALID_ARGS", "--only requires 'loader' or 'creator'.", 1);
      opts.only = val;
    } else if (arg === "--check") {
      opts.check = true;
    } else if (arg === "--upgrade") {
      opts.upgrade = true;
    } else if (arg === "--force") {
      opts.force = true;
    } else if (arg === "--mcp-config") {
      opts.mcpConfig = true;
    } else if (arg === "--write-mcp-config") {
      const val = argv[++i];
      if (!val || val.startsWith("-")) throw new InstallerError("INSTALL_INVALID_ARGS", "--write-mcp-config requires a file path.", 1);
      opts.writeMcpConfig = val;
    } else if (arg === "--asset") {
      const val = argv[++i];
      if (!val || val.startsWith("-")) throw new InstallerError("INSTALL_INVALID_ARGS", "--asset requires a file path.", 1);
      if (opts.assets.length >= 16) throw new InstallerError("INSTALL_INVALID_ARGS", "At most 16 --asset paths may be specified.", 1);
      opts.assets.push(val);
    } else if (arg === "--allow-read") {
      opts.allowRead = true;
    } else if (arg === "--platform") {
      const val = argv[++i];
      if (!["win32", "linux", "darwin"].includes(val)) throw new InstallerError("INSTALL_INVALID_ARGS", "--platform must be win32, linux, or darwin.", 1);
      opts.platform = val;
    } else if (arg === "--home") {
      const val = argv[++i];
      if (!val || val.startsWith("-")) throw new InstallerError("INSTALL_INVALID_ARGS", "--home requires a directory path.", 1);
      opts.home = val;
    } else {
      throw new InstallerError("INSTALL_INVALID_ARGS", `Unknown option or Host: ${arg}`, 1);
    }
  }
  return opts;
}

export function main(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseArgs(argv);
    if (opts.help) {
      printUsage();
      return 0;
    }
    if (opts.targets.length !== 1) {
      throw new InstallerError("INSTALL_INVALID_ARGS", "Choose exactly one Host or --dir target.", 1);
    }
    const targetSpec = opts.targets[0];
    let hostName;
    let hostId = null;
    let skillBase;
    if (targetSpec.kind === "host") {
      const homeDir = resolveHomeDir(process.platform, process.env, opts.home);
      const resolved = resolveHostTarget(targetSpec.hostId, { homeDir, platform: process.platform });
      hostName = resolved.name;
      hostId = resolved.id;
      skillBase = resolved.skillBase;
    } else {
      hostName = `custom directory (${targetSpec.dir})`;
      skillBase = targetSpec.dir;
    }

    const res = runInstall({
      hostName,
      hostId,
      skillBase,
      only: opts.only,
      check: opts.check,
      upgrade: opts.upgrade,
      force: opts.force,
    });

    for (const msg of res.logs) process.stdout.write(`[kdna] ${msg}\n`);
    for (const msg of res.warnings) process.stdout.write(`[kdna][warn] ${msg}\n`);
    for (const msg of res.errors) process.stderr.write(`[kdna] ${msg}\n`);

    if (res.exitCode !== 0) return res.exitCode;

    if (opts.writeMcpConfig) {
      if (opts.assets.length === 0 || !opts.allowRead) {
        throw new InstallerError(
          "INSTALL_MCP_BINDING_REQUIRED",
          "--write-mcp-config requires explicit --asset <path> and --allow-read (never auto-discovers .kdna files).",
          1,
        );
      }
      const snippet = buildMcpConfigSnippet({
        hostId: hostId || "claude",
        platform: opts.platform,
        assets: opts.assets,
        allowRead: opts.allowRead,
      });
      mergeMcpConfigFile(opts.writeMcpConfig, snippet);
      process.stdout.write(`[kdna] Safely merged "kdna" MCP entry into ${opts.writeMcpConfig} (existing servers preserved).\n`);
    } else if (opts.mcpConfig) {
      const snippet = buildMcpConfigSnippet({
        hostId: hostId || "claude",
        platform: opts.platform,
        assets: opts.assets,
        allowRead: opts.allowRead,
      });
      process.stdout.write(`\n# Sample ${hostName} MCP configuration (${snippet.format.toUpperCase()}):\n${snippet.content}\n`);
    }

    if (!opts.check) {
      process.stdout.write(
        "\nSkill placement does not activate the Host or grant permission to read or create an asset.\n" +
        "Use `@aikdna/kdna-cli@0.50.0` as the primary direct CLI route.\n",
      );
    }
    return 0;
  } catch (err) {
    if (err instanceof InstallerError) {
      process.stderr.write(`[kdna] ${err.message}\n`);
      return err.exitCode;
    }
    process.stderr.write(`[kdna] ${err?.message || String(err)}\n`);
    return 1;
  }
}

function entryGuardOutcome() {
  if (!process.argv[1]) return "import";
  const selfPath = fileURLToPath(import.meta.url);
  let invoked = null;
  let self = null;
  try { invoked = fs.realpathSync(process.argv[1]); } catch { invoked = null; }
  try { self = fs.realpathSync(selfPath); } catch { self = null; }
  if (invoked && self && invoked === self) return "entry";
  if (path.resolve(process.argv[1]) === path.resolve(selfPath)) return "unresolved-entry";
  return "import";
}

const entryGuard = entryGuardOutcome();
if (entryGuard === "unresolved-entry") {
  process.stderr.write("KDNA_INSTALLER_ENTRY_GUARD_FAILED: refusing to run under an unresolved entry path\n");
  process.exit(2);
}
if (entryGuard === "entry") {
  process.exit(main());
}
