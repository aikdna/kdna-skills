[CmdletBinding()]
param(
  [switch]$Claude,
  [switch]$Codex,
  [switch]$Cursor,
  [switch]$OpenCode,
  [switch]$Copilot,
  [switch]$Antigravity,
  [switch]$WorkBuddy,
  [string]$Dir = "",
  [ValidateSet("both", "loader", "creator")]
  [string]$Only = "both",
  [switch]$Check,
  [switch]$Upgrade,
  [switch]$Force,
  [switch]$McpConfig,
  [switch]$Help
)

$ErrorActionPreference = "Stop"

function Write-KdnaLog([string]$Message) {
  Write-Host "[kdna] $Message" -ForegroundColor Green
}

function Write-KdnaWarn([string]$Message) {
  Write-Host "[kdna] $Message" -ForegroundColor Yellow
}

function Write-KdnaErr([string]$Message) {
  [Console]::Error.WriteLine("[kdna] $Message")
}

function Show-Usage {
  @"
Usage: .\install.ps1 TARGET [-Only both|loader|creator] [-Check | -Upgrade | -Force] [-McpConfig]
       powershell -ExecutionPolicy Bypass -File .\install.ps1 TARGET [options]
       (use -ExecutionPolicy Bypass on default Windows Restricted execution policy setups)

Install, check, or upgrade kdna-loader and kdna-creator (with references/,
scripts/, and agents/) in one explicitly selected Host skills directory on Windows:
  -Claude             Claude Code (%USERPROFILE%\.claude\skills)
  -Codex              Codex (%USERPROFILE%\.codex\skills)
  -Cursor             Cursor (%USERPROFILE%\.cursor\skills)
  -OpenCode           OpenCode (%USERPROFILE%\.agents\skills)
  -Copilot            GitHub Copilot-compatible agents (%USERPROFILE%\.agents\skills)
  -Antigravity        Antigravity (%USERPROFILE%\.gemini\config\skills)
  -WorkBuddy          WorkBuddy (%USERPROFILE%\.workbuddy\skills)
  -Dir <skills-root>  Explicit target skills directory

Options:
  -Only loader|creator  Operate only on kdna-loader or only on kdna-creator
  -Check                Detect version/content drift and orphaned legacy files (read-only)
  -Upgrade              Replace outdated/modified Skill files and prune known orphaned legacy files
  -Force                Update existing Skill files when local copies differ (without pruning)
  -McpConfig            Print a Windows-ready MCP config snippet (uses npx.cmd / node.exe)
  -Help                 Show this message

Exit codes:
  0  Installed/upgraded cleanly, or -Check confirmed installation is up to date
  1  Invalid arguments or missing source checkout files
  2  Existing destination file differs (without -Force/-Upgrade) or -Check found drift/orphans/symlinks

This installer never detects Hosts automatically, never installs into multiple
Hosts at once, and never grants permission to read or create KDNA assets.
"@
}

if ($Help) {
  Show-Usage
  exit 0
}

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$UserHome = $env:USERPROFILE
if ([string]::IsNullOrWhiteSpace($UserHome)) {
  $UserHome = [Environment]::GetFolderPath("UserProfile")
}

$Targets = @()
if ($Claude) { $Targets += @{ Name = "Claude Code"; Id = "claude"; Base = (Join-Path $UserHome ".claude\skills") } }
if ($Codex) { $Targets += @{ Name = "Codex"; Id = "codex"; Base = (Join-Path $UserHome ".codex\skills") } }
if ($Cursor) { $Targets += @{ Name = "Cursor"; Id = "cursor"; Base = (Join-Path $UserHome ".cursor\skills") } }
if ($OpenCode) { $Targets += @{ Name = "OpenCode"; Id = "opencode"; Base = (Join-Path $UserHome ".agents\skills") } }
if ($Copilot) { $Targets += @{ Name = "GitHub Copilot-compatible agents"; Id = "copilot"; Base = (Join-Path $UserHome ".agents\skills") } }
if ($Antigravity) { $Targets += @{ Name = "Antigravity"; Id = "antigravity"; Base = (Join-Path $UserHome ".gemini\config\skills") } }
if ($WorkBuddy) { $Targets += @{ Name = "WorkBuddy"; Id = "workbuddy"; Base = (Join-Path $UserHome ".workbuddy\skills") } }
if (-not [string]::IsNullOrWhiteSpace($Dir)) {
  $Targets += @{ Name = "custom directory ($Dir)"; Id = "custom"; Base = $Dir }
}

if ($Targets.Count -ne 1) {
  Write-KdnaErr "Choose exactly one Host switch or -Dir <skills-root>."
  Show-Usage
  exit 1
}

if ($Check -and ($Force -or $Upgrade)) {
  Write-KdnaErr "-Check cannot be combined with -Force or -Upgrade."
  exit 1
}

$HostName = $Targets[0].Name
$HostId = $Targets[0].Id
$SkillBase = $Targets[0].Base

$LoaderFiles = @(
  "kdna-loader/SKILL.md",
  "kdna-loader/references/cli-and-mcp-workflows.md",
  "kdna-loader/references/multi-asset-and-epistemic-rules.md"
)
$LoaderLegacy = @(
  "kdna-loader/scripts/verify-cli-installation.mjs",
  "kdna-loader/references/current-cli-binding.json"
)
$CreatorFiles = @(
  "kdna-creator/SKILL.md",
  "kdna-creator/agents/openai.yaml",
  "kdna-creator/references/authoring-and-protection.md",
  "kdna-creator/references/co-creation-craft.md",
  "kdna-creator/references/draft-schema-and-methods.md",
  "kdna-creator/references/native-asset-authoring.md",
  "kdna-creator/references/taste-and-design-md.md",
  "kdna-creator/scripts/native-asset-review.mjs"
)
$CreatorLegacy = @(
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
  "kdna-creator/scripts/native-asset-review.test.mjs"
)

$SelectedSkills = @()
$RelFiles = @()
$LegacyFiles = @()
if ($Only -eq "loader" -or $Only -eq "both") {
  $SelectedSkills += "kdna-loader"
  $RelFiles += $LoaderFiles
  $LegacyFiles += $LoaderLegacy
}
if ($Only -eq "creator" -or $Only -eq "both") {
  $SelectedSkills += "kdna-creator"
  $RelFiles += $CreatorFiles
  $LegacyFiles += $CreatorLegacy
}

foreach ($rel in $RelFiles) {
  $srcPath = Join-Path $ScriptDir ($rel -replace "/", "\")
  if (-not (Test-Path -LiteralPath $srcPath -PathType Leaf)) {
    Write-KdnaErr "Missing source file: $rel"
    Write-KdnaErr "Run this installer from a complete kdna-skills checkout."
    exit 1
  }
}

function Assert-NotReparsePoint([string]$BaseDir, [string]$RelPath) {
  $baseItem = Get-Item -LiteralPath $BaseDir -Force -ErrorAction SilentlyContinue
  if ($null -ne $baseItem) {
    if ($baseItem.Attributes -band [IO.FileAttributes]::ReparsePoint) {
      Write-KdnaErr "Destination skills root is a symlink/junction (refused): $BaseDir"
      exit 2
    }
  }
  $cur = $BaseDir
  foreach ($part in ($RelPath -split "/")) {
    if ([string]::IsNullOrEmpty($part)) { continue }
    $cur = Join-Path $cur $part
    $item = Get-Item -LiteralPath $cur -Force -ErrorAction SilentlyContinue
    if ($null -ne $item) {
      if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        Write-KdnaErr "Destination path is a symlink/junction (refused): $cur"
        exit 2
      }
    }
  }
}

function Files-Equal([string]$A, [string]$B) {
  $bytesA = [IO.File]::ReadAllBytes($A)
  $bytesB = [IO.File]::ReadAllBytes($B)
  if ($bytesA.Length -ne $bytesB.Length) { return $false }
  for ($i = 0; $i -lt $bytesA.Length; $i++) {
    if ($bytesA[$i] -ne $bytesB[$i]) { return $false }
  }
  return $true
}

function Get-FrontmatterField([string]$FilePath, [string]$Key) {
  if (-not (Test-Path -LiteralPath $FilePath -PathType Leaf)) { return "" }
  $lines = [IO.File]::ReadAllLines($FilePath)
  if ($lines.Length -eq 0 -or $lines[0] -ne "---") { return "" }
  $prefix = "${Key}:"
  for ($i = 1; $i -lt $lines.Length; $i++) {
    $line = $lines[$i]
    if ($line -eq "---") { break }
    if ($line.StartsWith($prefix)) {
      $val = $line.Substring($prefix.Length).Trim()
      if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
        $val = $val.Substring(1, $val.Length - 2)
      }
      return $val
    }
  }
  return ""
}

$OrphanedFiles = @()
foreach ($rel in $LegacyFiles) {
  $dst = Join-Path $SkillBase ($rel -replace "/", "\")
  $orphanItem = Get-Item -LiteralPath $dst -Force -ErrorAction SilentlyContinue
  if ($null -ne $orphanItem) {
    $OrphanedFiles += $rel
  }
}

if ($Check) {
  $Missing = @()
  $Drifted = @()
  $VersionDrift = $false

  foreach ($skill in $SelectedSkills) {
    Assert-NotReparsePoint $SkillBase "$skill/SKILL.md"
    $srcSkill = Join-Path $ScriptDir "$skill\SKILL.md"
    $dstSkill = Join-Path $SkillBase "$skill\SKILL.md"
    $srcVer = Get-FrontmatterField $srcSkill "version"
    $srcCli = Get-FrontmatterField $srcSkill "cli_target"
    $dstVer = Get-FrontmatterField $dstSkill "version"
    $dstCli = Get-FrontmatterField $dstSkill "cli_target"
    if (-not (Test-Path -LiteralPath $dstSkill -PathType Leaf)) {
      Write-KdnaLog "$skill: not installed (expected version=$srcVer cli_target=$srcCli)"
    } elseif ($dstVer -ne $srcVer -or $dstCli -ne $srcCli) {
      $VersionDrift = $true
      Write-KdnaErr "$skill: version drift detected (installed version=$dstVer cli_target=$dstCli; expected version=$srcVer cli_target=$srcCli)"
    } else {
      Write-KdnaLog "$skill: metadata matches (version=$dstVer cli_target=$dstCli)"
    }
  }

  foreach ($rel in $RelFiles) {
    Assert-NotReparsePoint $SkillBase $rel
    $src = Join-Path $ScriptDir ($rel -replace "/", "\")
    $dst = Join-Path $SkillBase ($rel -replace "/", "\")
    if (-not (Test-Path -LiteralPath $dst)) {
      $Missing += $rel
    } elseif (-not (Test-Path -LiteralPath $dst -PathType Leaf) -or -not (Files-Equal $src $dst)) {
      $Drifted += $rel
    }
  }

  if ($Missing.Count -eq 0 -and $Drifted.Count -eq 0 -and $OrphanedFiles.Count -eq 0 -and -not $VersionDrift) {
    Write-KdnaLog "$HostName KDNA Skill installation in $SkillBase is up to date (0 missing, 0 drifted, 0 orphaned legacy files)."
    exit 0
  }

  if ($Missing.Count -gt 0) {
    Write-KdnaErr "Missing active Skill file(s) under $SkillBase:"
    foreach ($rel in $Missing) { Write-KdnaErr "  - $rel" }
  }
  if ($Drifted.Count -gt 0) {
    Write-KdnaErr "Drifted/modified Skill file(s) under $SkillBase:"
    foreach ($rel in $Drifted) { Write-KdnaErr "  - $rel" }
  }
  if ($OrphanedFiles.Count -gt 0) {
    Write-KdnaErr "Orphaned legacy file(s) detected under $SkillBase:"
    foreach ($rel in $OrphanedFiles) { Write-KdnaErr "  - $rel" }
  }
  Write-KdnaErr "Re-run with -Upgrade to update Skill files and prune orphaned legacy files."
  exit 2
}

$Conflicts = @()
$NeedWrite = $false

foreach ($rel in $RelFiles) {
  Assert-NotReparsePoint $SkillBase $rel
  $src = Join-Path $ScriptDir ($rel -replace "/", "\")
  $dst = Join-Path $SkillBase ($rel -replace "/", "\")
  if (Test-Path -LiteralPath $dst) {
    if (-not (Test-Path -LiteralPath $dst -PathType Leaf)) {
      Write-KdnaErr "Destination path exists and is not a regular file: $dst"
      exit 2
    }
    if (-not (Files-Equal $src $dst)) {
      if ($Force -or $Upgrade) { $NeedWrite = $true } else { $Conflicts += $rel }
    }
  } else {
    $NeedWrite = $true
  }
}

if ($Conflicts.Count -gt 0) {
  Write-KdnaErr "$HostName already has modified Skill file(s) under $SkillBase:"
  foreach ($rel in $Conflicts) {
    Write-KdnaErr ("  - " + (Join-Path $SkillBase ($rel -replace "/", "\")))
  }
  Write-KdnaErr "Re-run with -Upgrade (replaces files and prunes legacy files) or -Force (replaces files only)."
  exit 2
}

if (-not $NeedWrite -and ((-not $Upgrade) -or $OrphanedFiles.Count -eq 0)) {
  Write-KdnaLog "$HostName already has the exact selected KDNA Skill files in $SkillBase."
  if ($OrphanedFiles.Count -gt 0) {
    Write-KdnaWarn "Detected $($OrphanedFiles.Count) orphaned legacy file(s); re-run with -Upgrade to prune them."
  }
} else {
  $InstalledCount = 0
  $UpdatedCount = 0
  $PrunedCount = 0

  foreach ($rel in $RelFiles) {
    Assert-NotReparsePoint $SkillBase $rel
    $src = Join-Path $ScriptDir ($rel -replace "/", "\")
    $dst = Join-Path $SkillBase ($rel -replace "/", "\")
    $dstDir = Split-Path -Parent $dst
    if (-not (Test-Path -LiteralPath $dstDir)) {
      New-Item -ItemType Directory -Path $dstDir -Force | Out-Null
    }
    if (Test-Path -LiteralPath $dst) {
      if (Files-Equal $src $dst) { continue }
      Copy-Item -LiteralPath $src -Destination $dst -Force
      $UpdatedCount += 1
    } else {
      Copy-Item -LiteralPath $src -Destination $dst -Force
      $InstalledCount += 1
    }
  }

  if ($Upgrade -and $OrphanedFiles.Count -gt 0) {
    foreach ($rel in $OrphanedFiles) {
      Assert-NotReparsePoint $SkillBase $rel
      $dst = Join-Path $SkillBase ($rel -replace "/", "\")
      Remove-Item -LiteralPath $dst -Force
      Write-KdnaLog "Pruned orphaned legacy file: $rel"
      $PrunedCount += 1
    }
    foreach ($dirRel in @("kdna-loader/scripts", "kdna-creator/scripts/fixtures")) {
      $d = Join-Path $SkillBase ($dirRel -replace "/", "\")
      $dItem = Get-Item -LiteralPath $d -Force -ErrorAction SilentlyContinue
      if ($null -ne $dItem -and -not ($dItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $dItem.PSIsContainer -and ((Get-ChildItem -LiteralPath $d -Force).Count -eq 0)) {
        Remove-Item -LiteralPath $d -Force
      }
    }
  }

  if ($Upgrade) {
    Write-KdnaLog "Completed KDNA Skill upgrade for $HostName in $SkillBase (installed $InstalledCount new, updated $UpdatedCount, pruned $PrunedCount legacy file(s))."
  } else {
    Write-KdnaLog "Completed KDNA Skill setup for $HostName in $SkillBase (installed $InstalledCount new, updated $UpdatedCount)."
  }
}

if ($McpConfig) {
  $localCliPkg = Join-Path $ScriptDir "mcp-server\node_modules\@aikdna\kdna-cli\package.json"
  $localServer = Join-Path $ScriptDir "mcp-server\bin\kdna-mcp.mjs"
  $sampleAsset = "C:\Users\<you>\Documents\selected.kdna"
  if (Test-Path -LiteralPath $localCliPkg) {
    $nodeCmd = (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1)
    if (-not $nodeCmd) { $nodeCmd = "C:\Program Files\nodejs\node.exe" }
    $cmd = $nodeCmd
    $argsList = @($localServer, "--asset", $sampleAsset, "--allow-read")
  } else {
    $cmd = "npx.cmd"
    $argsList = @("-y", "@aikdna/kdna-mcp-server@0.12.0", "--asset", $sampleAsset, "--allow-read")
  }

  Write-Host ""
  Write-Host "# Sample Windows MCP configuration for $HostName (replace <you> and selected.kdna):"
  if ($HostId -eq "codex") {
    $tomlArgs = ($argsList | ForEach-Object { $_ | ConvertTo-Json }) -join ", "
    Write-Host "[mcp_servers.kdna]"
    Write-Host ("command = " + ($cmd | ConvertTo-Json))
    Write-Host "args = [$tomlArgs]"
  } elseif ($HostId -eq "opencode") {
    $payload = @{ mcp = @{ servers = @{ kdna = @{ type = "local"; command = @($cmd) + $argsList; enabled = $true } } } }
    Write-Host ($payload | ConvertTo-Json -Depth 6)
  } elseif ($HostId -eq "copilot") {
    $payload = @{ servers = @{ kdna = @{ type = "stdio"; command = $cmd; args = $argsList } } }
    Write-Host ($payload | ConvertTo-Json -Depth 6)
  } else {
    $payload = @{ mcpServers = @{ kdna = @{ command = $cmd; args = $argsList } } }
    Write-Host ($payload | ConvertTo-Json -Depth 6)
  }
}

Write-Host ""
Write-Host "Skill placement does not activate the Host or grant permission to read or create"
Write-Host 'an asset. Use `@aikdna/kdna-cli@0.50.0` as the primary direct CLI route (or run'
Write-Host "npm --prefix mcp-server ci --offline --ignore-scripts --omit=optional --no-audit --no-fund)."
