#!/usr/bin/env bash
set -euo pipefail

# Installs, checks, or upgrades kdna-loader and kdna-creator (including agents/,
# references/, and scripts/) for exactly one explicitly selected Host or target
# skills directory. Never auto-detects Hosts, installs into multiple Hosts,
# scans directories for .kdna assets, or grants read/action permission.

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
NC='\033[0m'

log() { printf '%b[kdna]%b %s\n' "$GREEN" "$NC" "$1"; }
warn() { printf '%b[kdna]%b %s\n' "$YELLOW" "$NC" "$1"; }
err() { printf '%b[kdna]%b %s\n' "$RED" "$NC" "$1" >&2; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"

print_usage() {
  cat <<'EOF'
Usage: install.sh TARGET [--only loader|creator] [--check | --upgrade | --force]

Install, check, or upgrade kdna-loader and kdna-creator (with references/,
scripts/, and agents/) in one explicitly selected Host skills directory:
  --claude             Claude Code (~/.claude/skills)
  --codex              Codex (~/.codex/skills)
  --cursor             Cursor (~/.cursor/skills)
  --opencode           OpenCode (~/.agents/skills)
  --copilot            GitHub Copilot-compatible agents (~/.agents/skills)
  --antigravity        Antigravity (~/.gemini/config/skills)
  --workbuddy          WorkBuddy (~/.workbuddy/skills)
  --dir <skills-root>  Explicit target skills directory

Options:
  --only loader|creator  Operate only on kdna-loader or only on kdna-creator
  --check                Detect version/content drift and orphaned legacy files (read-only)
  --upgrade              Replace outdated/modified Skill files and prune known orphaned legacy files
  --force                Update existing Skill files when local copies differ (without pruning)
  --help, -h             Show this message

Exit codes:
  0  Installed/upgraded cleanly, or --check confirmed installation is up to date
  1  Invalid arguments or missing source checkout files
  2  Existing destination file differs (without --force/--upgrade) or --check found drift/orphans

This installer never detects Hosts automatically, never installs into multiple
Hosts at once, and never grants permission to read or create KDNA assets.
EOF
}

HOST_NAME=""
SKILL_BASE=""
ONLY_WHICH="both"
FORCE=0
CHECK=0
UPGRADE=0
TARGET_COUNT=0

set_target() {
  HOST_NAME="$1"
  SKILL_BASE="$2"
  TARGET_COUNT=$((TARGET_COUNT + 1))
}

extract_frontmatter_field() {
  local file="$1"
  local key="$2"
  if [ ! -f "$file" ]; then
    return 0
  fi
  awk -v key="$key" '
    NR == 1 && $0 == "---" { in_fm = 1; next }
    in_fm && $0 == "---" { exit }
    in_fm && $0 ~ ("^" key ":[[:space:]]*") {
      val = $0
      sub("^" key ":[[:space:]]*", "", val)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", val)
      if ((substr(val, 1, 1) == "\"" && substr(val, length(val), 1) == "\"") ||
          (substr(val, 1, 1) == "'"'"'" && substr(val, length(val), 1) == "'"'"'")) {
        val = substr(val, 2, length(val) - 2)
      }
      print val
      exit
    }
  ' "$file"
}

if [ "$#" -eq 0 ]; then
  err "Choose exactly one Host or --dir <skills-root>."
  print_usage
  exit 1
fi

while [ "$#" -gt 0 ]; do
  case "$1" in
    --claude) set_target "Claude Code" "$HOME/.claude/skills"; shift ;;
    --codex) set_target "Codex" "$HOME/.codex/skills"; shift ;;
    --cursor) set_target "Cursor" "$HOME/.cursor/skills"; shift ;;
    --opencode) set_target "OpenCode" "$HOME/.agents/skills"; shift ;;
    --copilot) set_target "GitHub Copilot-compatible agents" "$HOME/.agents/skills"; shift ;;
    --antigravity) set_target "Antigravity" "$HOME/.gemini/config/skills"; shift ;;
    --workbuddy) set_target "WorkBuddy" "$HOME/.workbuddy/skills"; shift ;;
    --dir)
      if [ "$#" -lt 2 ] || [ -z "${2:-}" ] || [[ "${2:-}" == -* ]]; then
        err "--dir requires a non-empty target path."
        exit 1
      fi
      set_target "custom directory ($2)" "$2"
      shift 2
      ;;
    --only)
      if [ "$#" -lt 2 ]; then
        err "--only requires 'loader' or 'creator'."
        exit 1
      fi
      case "$2" in
        loader|creator) ONLY_WHICH="$2" ;;
        *) err "Invalid --only value: $2 (expected loader or creator)."; exit 1 ;;
      esac
      shift 2
      ;;
    --check) CHECK=1; shift ;;
    --upgrade) UPGRADE=1; shift ;;
    --force) FORCE=1; shift ;;
    --help|-h) print_usage; exit 0 ;;
    *) err "Unknown option or Host: $1"; print_usage; exit 1 ;;
  esac
done

if [ "$TARGET_COUNT" -ne 1 ]; then
  err "Choose exactly one Host or --dir target."
  print_usage
  exit 1
fi

if [ "$CHECK" -eq 1 ] && [ $((FORCE + UPGRADE)) -gt 0 ]; then
  err "--check cannot be combined with --force or --upgrade."
  exit 1
fi

REL_FILES=()
LEGACY_FILES=()
SELECTED_SKILLS=()

collect_loader_files() {
  local rel
  SELECTED_SKILLS+=("kdna-loader")
  for rel in \
    "kdna-loader/SKILL.md" \
    "kdna-loader/references/cli-and-mcp-workflows.md" \
    "kdna-loader/references/multi-asset-and-epistemic-rules.md"; do
    if [ ! -f "$SCRIPT_DIR/$rel" ]; then
      err "Missing source file: $rel"
      err "Run this installer from a complete kdna-skills checkout."
      exit 1
    fi
    REL_FILES+=("$rel")
  done
  LEGACY_FILES+=(
    "kdna-loader/scripts/verify-cli-installation.mjs"
    "kdna-loader/references/current-cli-binding.json"
  )
}

collect_creator_files() {
  local rel
  SELECTED_SKILLS+=("kdna-creator")
  for rel in \
    "kdna-creator/SKILL.md" \
    "kdna-creator/agents/openai.yaml" \
    "kdna-creator/references/authoring-and-protection.md" \
    "kdna-creator/references/co-creation-craft.md" \
    "kdna-creator/references/draft-schema-and-methods.md" \
    "kdna-creator/references/native-asset-authoring.md" \
    "kdna-creator/references/taste-and-design-md.md" \
    "kdna-creator/scripts/native-asset-review.mjs"; do
    if [ ! -f "$SCRIPT_DIR/$rel" ]; then
      err "Missing source file: $rel"
      err "Run this installer from a complete kdna-skills checkout."
      exit 1
    fi
    REL_FILES+=("$rel")
  done
  LEGACY_FILES+=(
    "kdna-creator/references/component-creation-draft.md"
    "kdna-creator/references/current-studio-binding.json"
    "kdna-creator/references/guide-source-binding.json"
    "kdna-creator/references/local-password-and-review.md"
    "kdna-creator/references/studio-protected-host.md"
    "kdna-creator/references/terminal-api.md"
    "kdna-creator/references/terminal-session.md"
    "kdna-creator/scripts/check-studio-cli-binding.mjs"
    "kdna-creator/scripts/verify-studio-installation.mjs"
    "kdna-creator/scripts/studio-local-launcher.cjs"
    "kdna-creator/scripts/studio-local-launcher.test.cjs"
    "kdna-creator/scripts/studio-protected-host.cjs"
    "kdna-creator/scripts/studio-protected-host.test.cjs"
    "kdna-creator/scripts/fixtures/partial-write-preload.cjs"
    "kdna-creator/scripts/native-asset-review.test.mjs"
  )
}

case "$ONLY_WHICH" in
  loader) collect_loader_files ;;
  creator) collect_creator_files ;;
  both) collect_loader_files; collect_creator_files ;;
esac

reject_symlink_path() {
  local target_rel="$1"
  local cur="$SKILL_BASE"
  local part
  local -a parts

  if [ -L "$cur" ]; then
    err "Destination skills root is a symlink (refused): $cur"
    exit 2
  fi

  IFS='/' read -r -a parts <<< "$target_rel"
  for part in "${parts[@]}"; do
    [ -z "$part" ] && continue
    cur="$cur/$part"
    if [ -L "$cur" ]; then
      err "Destination path is a symlink (refused): $cur"
      exit 2
    fi
  done
}

ORPHANED_FILES=()
if [ "${#LEGACY_FILES[@]}" -gt 0 ]; then
  for rel in "${LEGACY_FILES[@]}"; do
    dst="$SKILL_BASE/$rel"
    if [ -e "$dst" ] || [ -L "$dst" ]; then
      ORPHANED_FILES+=("$rel")
    fi
  done
fi

if [ "$CHECK" -eq 1 ]; then
  MISSING_FILES=()
  DRIFTED_FILES=()
  VERSION_DRIFT=0

  for skill in "${SELECTED_SKILLS[@]}"; do
    src_skill="$SCRIPT_DIR/$skill/SKILL.md"
    dst_skill="$SKILL_BASE/$skill/SKILL.md"
    reject_symlink_path "$skill/SKILL.md"
    src_ver="$(extract_frontmatter_field "$src_skill" "version")"
    src_cli="$(extract_frontmatter_field "$src_skill" "cli_target")"
    dst_ver="$(extract_frontmatter_field "$dst_skill" "version")"
    dst_cli="$(extract_frontmatter_field "$dst_skill" "cli_target")"
    if [ ! -f "$dst_skill" ]; then
      log "$skill: not installed (expected version=${src_ver:-unknown} cli_target=${src_cli:-unknown})"
    elif [ "$dst_ver" != "$src_ver" ] || [ "$dst_cli" != "$src_cli" ]; then
      VERSION_DRIFT=1
      err "$skill: version drift detected (installed version=${dst_ver:-<missing>} cli_target=${dst_cli:-<missing>}; expected version=${src_ver:-unknown} cli_target=${src_cli:-unknown})"
    else
      log "$skill: metadata matches (version=${dst_ver} cli_target=${dst_cli})"
    fi
  done

  for rel in "${REL_FILES[@]}"; do
    src="$SCRIPT_DIR/$rel"
    dst="$SKILL_BASE/$rel"
    reject_symlink_path "$rel"
    if [ -L "$dst" ]; then
      err "Destination path is a symlink (refused): $dst"
      exit 2
    elif [ ! -e "$dst" ]; then
      MISSING_FILES+=("$rel")
    elif [ ! -f "$dst" ] || ! cmp -s "$src" "$dst"; then
      DRIFTED_FILES+=("$rel")
    fi
  done

  if [ "${#MISSING_FILES[@]}" -eq 0 ] && [ "${#DRIFTED_FILES[@]}" -eq 0 ] && [ "${#ORPHANED_FILES[@]}" -eq 0 ] && [ "$VERSION_DRIFT" -eq 0 ]; then
    log "$HOST_NAME KDNA Skill installation in $SKILL_BASE is up to date (0 missing, 0 drifted, 0 orphaned legacy files)."
    exit 0
  fi

  if [ "${#MISSING_FILES[@]}" -gt 0 ]; then
    err "Missing active Skill file(s) under $SKILL_BASE:"
    for rel in "${MISSING_FILES[@]}"; do
      err "  - $rel"
    done
  fi
  if [ "${#DRIFTED_FILES[@]}" -gt 0 ]; then
    err "Drifted/modified Skill file(s) under $SKILL_BASE:"
    for rel in "${DRIFTED_FILES[@]}"; do
      err "  - $rel"
    done
  fi
  if [ "${#ORPHANED_FILES[@]}" -gt 0 ]; then
    err "Orphaned legacy file(s) detected under $SKILL_BASE:"
    for rel in "${ORPHANED_FILES[@]}"; do
      err "  - $rel"
    done
  fi
  err "Re-run with --upgrade to update Skill files and prune orphaned legacy files."
  exit 2
fi

CONFLICTS=()
NEED_WRITE=0

for rel in "${REL_FILES[@]}"; do
  src="$SCRIPT_DIR/$rel"
  dst="$SKILL_BASE/$rel"
  reject_symlink_path "$rel"
  if [ -L "$dst" ]; then
    err "Destination path is a symlink (refused): $dst"
    exit 2
  fi
  if [ -e "$dst" ]; then
    if [ ! -f "$dst" ]; then
      err "Destination path exists and is not a regular file: $dst"
      exit 2
    fi
    if ! cmp -s "$src" "$dst"; then
      if [ "$FORCE" -eq 1 ] || [ "$UPGRADE" -eq 1 ]; then
        NEED_WRITE=1
      else
        CONFLICTS+=("$rel")
      fi
    fi
  else
    NEED_WRITE=1
  fi
done

if [ "${#CONFLICTS[@]}" -gt 0 ]; then
  err "$HOST_NAME already has modified Skill file(s) under $SKILL_BASE:"
  for rel in "${CONFLICTS[@]}"; do
    err "  - $SKILL_BASE/$rel"
    err "    Inspect diff: diff -u \"$SKILL_BASE/$rel\" \"$SCRIPT_DIR/$rel\""
  done
  err "Re-run with --upgrade (replaces files and prunes legacy files) or --force (replaces files only)."
  exit 2
fi

if [ "$NEED_WRITE" -eq 0 ] && { [ "$UPGRADE" -eq 0 ] || [ "${#ORPHANED_FILES[@]}" -eq 0 ]; }; then
  log "$HOST_NAME already has the exact selected KDNA Skill files in $SKILL_BASE."
  if [ "${#ORPHANED_FILES[@]}" -gt 0 ]; then
    warn "Detected ${#ORPHANED_FILES[@]} orphaned legacy file(s); re-run with --upgrade to prune them."
  fi
  exit 0
fi

INSTALLED_COUNT=0
UPDATED_COUNT=0
PRUNED_COUNT=0

for rel in "${REL_FILES[@]}"; do
  src="$SCRIPT_DIR/$rel"
  dst="$SKILL_BASE/$rel"
  reject_symlink_path "$rel"
  mkdir -p "$(dirname "$dst")"
  if [ -L "$dst" ]; then
    err "Destination path is a symlink (refused): $dst"
    exit 2
  fi
  if [ -f "$dst" ]; then
    if cmp -s "$src" "$dst"; then
      continue
    fi
    cp -p "$src" "$dst"
    UPDATED_COUNT=$((UPDATED_COUNT + 1))
  else
    cp -p "$src" "$dst"
    INSTALLED_COUNT=$((INSTALLED_COUNT + 1))
  fi
done

if [ "$UPGRADE" -eq 1 ] && [ "${#ORPHANED_FILES[@]}" -gt 0 ]; then
  for rel in "${ORPHANED_FILES[@]}"; do
    dst="$SKILL_BASE/$rel"
    rm -f "$dst"
    log "Pruned orphaned legacy file: $rel"
    PRUNED_COUNT=$((PRUNED_COUNT + 1))
  done
  if [ "$ONLY_WHICH" = "loader" ] || [ "$ONLY_WHICH" = "both" ]; then
    if [ -d "$SKILL_BASE/kdna-loader/scripts" ]; then
      rmdir "$SKILL_BASE/kdna-loader/scripts" 2>/dev/null || true
    fi
  fi
  if [ "$ONLY_WHICH" = "creator" ] || [ "$ONLY_WHICH" = "both" ]; then
    if [ -d "$SKILL_BASE/kdna-creator/scripts/fixtures" ]; then
      rmdir "$SKILL_BASE/kdna-creator/scripts/fixtures" 2>/dev/null || true
    fi
  fi
fi

if [ "$UPGRADE" -eq 1 ]; then
  log "Completed KDNA Skill upgrade for $HOST_NAME in $SKILL_BASE (installed $INSTALLED_COUNT new, updated $UPDATED_COUNT, pruned $PRUNED_COUNT legacy file(s))."
else
  log "Completed KDNA Skill setup for $HOST_NAME in $SKILL_BASE (installed $INSTALLED_COUNT new, updated $UPDATED_COUNT)."
fi

cat <<'EOF'

Skill placement does not activate the Host or grant permission to read or create
an asset. Use `@aikdna/kdna-cli@0.50.0` as the primary direct CLI route (or run
`bash install-cli.sh` in this checkout for the offline local MCP read-only graph).
EOF
