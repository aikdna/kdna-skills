# Authoring, Revision, Diffing & Local Protection (`@aikdna/kdna-cli@0.48.0`)

Use this reference for exact CLI `0.48.0` commands (including `doctor`, `explain`, `--section`, `--mode overview`, `--budget-strategy degrade`, `--expand-target`, `lint --trace-check`, and `extract-trace`), atomic single-source revision & rollback discipline, multi-password `diff`, and permanently account-free offline protection.

> **Registry note**: Run `npx -y @aikdna/kdna-cli@0.48.0` against the official npm registry by default. Only if npm times out in Mainland China, add `--registry=https://registry.npmmirror.com`. Never use `@latest` when exact reproducibility is needed.

---

## 1. CLI Surface Matrix (`0.48.0` Direct CLI & Vendored MCP `0.10.0` vs. `0.45.2` vs. `0.43.2`)

Always inspect `kdna --help` on the Host-selected CLI entry (`0.48.0` extensions and `0.45.2` commands are not in 0.43.2):

| Capability | `@aikdna/kdna-cli@0.48.0` (Direct CLI Primary & Vendored MCP `0.10.0`) | `@aikdna/kdna-cli@0.45.2` (Older MCP `0.8.4` Graph) | `@aikdna/kdna-cli@0.43.2` (Older Checkout) |
| --- | --- | --- | --- |
| Scaffold a draft | `init [--mode minimal\|interview\|works\|research] [--lang en\|zh] [--example] [--output draft.json]` (cross-domain examples) | Same flags (software-leaning examples) | Author full `{manifest, payload, members}` JSON directly |
| Extended `kdna.draft/1` | Supports `creator`, `worldview`, `value_order`, `sources`, `source_refs`, `sections`, `relationships`, `exceptions`, `misuse`, `form: "rule"`, `answer_other` | Core draft fields only (`unknown_field` on extensions) | Not present |
| Pre-flight input & craft check | `validate-input <draft-or-authored.json> [--format json\|human]` (blocking errors + non-blocking advisories + typo hints) | `validate-input` (core checks) | Validate via `create` diagnostics |
| Build a `0.6.0` asset | `create --draft draft.json --output first.kdna --allow-create` or `compile` + `create` | `create --draft` or `compile` + `create` | `create authored.json --output first.kdna --allow-create` |
| Inspect / validate / craft lint | `inspect [--metadata] [--format json\|human]`, `validate [--system] [--format json\|human]` (`FORMAT_VALID` only), `lint --allow-read --closure [--trace-check] [--format-only]` (`CRAFT_CHECKED`, default exit `1` on errors) | `inspect` (requires unlock on locked files), `validate --system` | `inspect --json`, `validate --system --json` |
| Whole-asset overview & target expand | `read --mode overview [--budget-strategy strict\|degrade] --allow-read [--format human\|json]` (`kdna.read.overview/1.0.0`); `read --expand-target <kind>:<id> --allow-read` (~1.1–2.6 KB target-scoped expand) | Not present (`review` or `--session` only) | Not present |
| Read selected judgments | `read --mode catalog\|exact_selection --judgment-id id1,id2 [--section <id>] [--budget-strategy strict\|degrade] --allow-read --format human\|--compact` (default `--budget` `1000000` on `catalog`/`exact_selection`/`overview`, `4000000` on `whole_asset`) or `--session` | `catalog`/`exact_selection` without `--section` or `degrade` | `read --session --allow-read` with `selection.judgment_ids` and explicit `budget_bytes` |
| Diagnostics & error lookup | `doctor [--format human\|json]`, `explain [<code> \| --list] [--format human\|json]` | Not present | Not present |
| One-page author review sheet | `review <file.kdna> --allow-read [--format markdown\|human\|json] [--output review.md]` | `review` (older exception formatting) | Inspect unpacked payload manually |
| Compare two revisions | `diff <old.kdna> <new.kdna> [--format json\|human] [--verbose]` + `--left-password-*` / `--right-password-*` | `diff` (single shared password only) | Compare `source-open` JSON payloads |
| Local password protection | `protect` / `unprotect` + `--password-prompt`, `--password-env <VAR>`, `--password-file <0600-path>`, `--password-fd <n>` (with explicit plaintext-manifest notice) | `--password-file` / `--password-fd` only | Not present in 0.43.2 |
| Reopen external `.kdna` | `source-open` / `source-pack` (`source-pack` safely preserves omitted `representation_metadata`) | `source-open` / `source-pack` (must preserve full `representation_metadata`) | `source-open` / `source-pack` |

---

## 2. Standard Creation Workflow (`@aikdna/kdna-cli@0.48.0`)

Follow [co-creation-craft.md](co-creation-craft.md) for discovery and Stage A -> Stage B layered review, and [draft-schema-and-methods.md](draft-schema-and-methods.md) for extended `kdna.draft/1` fields:

```sh
npx -y @aikdna/kdna-cli@0.48.0 init --mode interview --output draft.json
npx -y @aikdna/kdna-cli@0.48.0 validate-input draft.json --format human
npx -y @aikdna/kdna-cli@0.48.0 create --draft draft.json --output first.kdna --allow-create
```

Cold-reopen and verify in a fresh invocation before delivering to the author (keeping `FORMAT_VALID`, `CRAFT_CHECKED`, and `HUMAN_APPROVED` strictly distinct; never use `--format-only` to sneak a failing file past `CRAFT_CHECKED`, and remember `kdna extract-trace` outputs raw unmutilated draft labels requiring human rewrite before `kdna lint`):

```sh
npx -y @aikdna/kdna-cli@0.48.0 inspect first.kdna --format human
npx -y @aikdna/kdna-cli@0.48.0 validate first.kdna --system --format human
npx -y @aikdna/kdna-cli@0.48.0 lint first.kdna --allow-read --closure
npx -y @aikdna/kdna-cli@0.48.0 read first.kdna --mode overview --budget-strategy degrade --allow-read --format human
npx -y @aikdna/kdna-cli@0.48.0 review first.kdna --allow-read --output first-review.md
```

Check `catalog` routing cues (`focus`, `when`, `section`, sparse `has_conflict`/`has_qualify`/`has_exception` flags, and `catalog_routing_summary`) alongside Tier 1 Closure & Brake Smoke Check on real user cases:

```sh
npx -y @aikdna/kdna-cli@0.48.0 read first.kdna \
  --mode exact_selection --judgment-id <primary-id> --allow-read --format human
```

---

## 3. Atomic Single-Source Revision, Verification & Rollback Recipe

### Primary Path: Revise `draft.json` with Atomic Switch & Read-Only Archive
For every draft-born asset, **always** treat `draft.json` as the sole canonical source (never fork edits through `source-open` while keeping a stale `draft.json`), and **never overwrite an active `.kdna` file in place before verification and human `diff` approval**:

1. **Acquire an exclusive workspace lock & record pre-revision SHA-256**:
   Prevent concurrent Agent turns from racing on the same asset directory, and record the active file's live SHA-256 so external edits are never clobbered silently:
   ```sh
   mkdir .kdna-revise.lock
   trap 'rmdir .kdna-revise.lock 2>/dev/null || true' EXIT
   PRE_SHA="$(shasum -a 256 active.kdna | awk '{print $1}')"
   ```
2. **Edit `draft.json`, bump `asset.version` (e.g. `1.0.0` -> `1.1.0`), and compile to a sibling candidate**:
   ```sh
   npx -y @aikdna/kdna-cli@0.48.0 validate-input draft.json --format human
   npx -y @aikdna/kdna-cli@0.48.0 create --draft draft.json --output active.candidate.kdna --allow-create
   ```
3. **Cold-validate candidate (`FORMAT_VALID`), craft-lint (`CRAFT_CHECKED`), check closure smoke health, and present `kdna diff` for human approval (`HUMAN_APPROVED`)**:
   ```sh
   npx -y @aikdna/kdna-cli@0.48.0 validate active.candidate.kdna --system --format human
   npx -y @aikdna/kdna-cli@0.48.0 lint active.candidate.kdna --allow-read --closure
   npx -y @aikdna/kdna-cli@0.48.0 diff active.kdna active.candidate.kdna --format human
   ```
   Wait for explicit human sign-off on the `diff` output (if rejected, `rm -f active.candidate.kdna` and revert `draft.json`).
4. **Re-verify live SHA-256, archive the prior version read-only (`0400`), and switch atomically**:
   - **First-class CLI atomic activation & rollback (`@aikdna/kdna-cli@0.48.0`)**: `kdna activate` acquires an exclusive `<target>.lock`, verifies `--expect-a` (`KDNA_ACTIVATE_EXPECT_MISMATCH` on concurrent edits), checks `asset_uid` lineage and semver monotonicity, runs `validate --system` + `diff`, writes an immutable `0400` backup under `--archive-dir` (default `.kdna-archive/`), and performs a same-filesystem atomic `rename` swap:
     ```sh
     kdna activate active.candidate.kdna --target active.kdna \
       --expect-a "sha256:${PRE_SHA}" --archive-dir .kdna-archive --format human

     # Instant rollback to an immutable archived revision:
     kdna activate --restore ".kdna-archive/active-1.0.0-${PRE_SHA:0:12}.kdna" \
       --target active.kdna --format human
     ```
   - **Portable POSIX shell recipe (`@aikdna/kdna-cli@0.48.0` / `0.47.6`)**:
     ```sh
     NOW_SHA="$(shasum -a 256 active.kdna | awk '{print $1}')"
     [ "$NOW_SHA" = "$PRE_SHA" ] || { echo "ABORT: active.kdna changed concurrently" >&2; exit 1; }
     mkdir -p .kdna-archive
     cp -p active.kdna ".kdna-archive/active-1.0.0-${PRE_SHA:0:12}.kdna"
     chmod 0400 ".kdna-archive/active-1.0.0-${PRE_SHA:0:12}.kdna"
     mv -f active.candidate.kdna active.kdna
     ```
5. **Running MCP server notice**: Any running MCP stdio process fixes startup bytes and must be restarted by the operator after switching or rolling back `active.kdna`.

### 3A. Reviewing & Adopting External `kdna.proposal/1.0.0` Envelopes (`RFC-0023` Track A, `CLI 0.48.0`)
When a downstream Host or `kdna proposal-pack --from-attribution` submits a read-only `kdna.proposal/1.0.0` sidecar (from `"overridden_by_live_fact"` or `"gap"` attribution events), treat it strictly as an **unconfirmed `agent_suggested` candidate** (`auto_apply_allowed: false`, zero `confirmation_record`, `1..32` operations):

```json
{
  "schema": "kdna.proposal/1.0.0",
  "proposal_id": "prop_20261207_runtime_floor",
  "created_at": "2026-12-07T12:00:00Z",
  "base_asset": {
    "asset_id": "asset:team-release-playbook",
    "asset_uid": "uid:team-release-playbook",
    "asset_version": "1.0.0",
    "artifact_digest": "sha256:7dd9e275d78b3e2a5ef20be31ca7b3b00e0486758935ea3e82de1a37b452b8d3"
  },
  "provenance": {
    "source_label": "agent_suggested",
    "trace_id": "trace_20261207_01",
    "event_ids": [
      "ev_01"
    ],
    "generator": "kdna-cli-proposal-pack"
  },
  "auto_apply_allowed": false,
  "target_version": "1.0.1",
  "summary": "Raise pinned runtime floor after verified critical security advisory.",
  "operations": [
    {
      "op": "update",
      "id": "j:pin-lts-runtime-floor",
      "append_boundaries": [
        "Advance immediately past the pinned LTS floor whenever a verified critical CVE affects the current baseline."
      ]
    }
  ]
}
```

Verify the envelope mechanically, obtain human `Adopt / Revise / Reject` approval, patch `draft.json`, inspect `kdna diff`, and switch atomically:

```sh
kdna proposal-check proposal.json --format human
kdna draft-patch draft.json --patch proposal.json --output next.draft.json
kdna create --draft next.draft.json --output active.candidate.kdna --allow-create
kdna diff active.kdna active.candidate.kdna --format human
kdna activate active.candidate.kdna --target active.kdna --expect-a "sha256:${PRE_SHA}" --format human
```

### Fallback Path: External `.kdna` Without `draft.json` (or With `members[]` Attachments)
Use `source-open` → `source-pack` **only** when revising an external `.kdna` file that has no `draft.json` source (or carries binary/text `members[]` attachments):

1. Compute the original file's SHA-256 (`--expected-a`) automatically and run:
   ```sh
   npx -y @aikdna/kdna-cli@0.48.0 source-open first.kdna \
     --expected-a sha256:<file-sha256> --allow-source --output edits.json
   ```
2. **Large-file guardrail**: On 20+ judgment assets, `edits.json` can exceed 500 KB–1.2 MB due to derived `representation_metadata`. Mutate `edits.json` with a targeted Node script instead of loading tens of thousands of lines into chat context (preserve all existing `reasons`, `conditions`, `exceptions`, `misuse`, `relationships`, `sources`, `materials`, and `history`; bump versions in all four places: `manifest.version`, `manifest.judgment_version`, `payload.asset.asset_version`, `payload.asset.judgment_version`). CLI `0.48.0` (and `0.46.0`+) `source-pack` safely reattaches `representation_metadata` if omitted; older `0.45.2` requires keeping it intact.
3. Pack to a sibling candidate, run `validate --system` + `diff`, and apply the same archive + atomic `mv -f` switch after human sign-off:
   ```sh
   npx -y @aikdna/kdna-cli@0.48.0 source-pack first.kdna --edits edits.json \
     --expected-a sha256:<file-sha256> --output revised.kdna --allow-source
   npx -y @aikdna/kdna-cli@0.48.0 diff first.kdna revised.kdna --format human
   ```

---

## 4. Offline Local Password Protection (Permanently Account-Free)

`kdna protect` encrypts `payload.kdnab` locally into an AEAD envelope (`scrypt-sha256` / `argon2id` + `AES-256-KW` + `AES-256-GCM`). No account, cloud key server, or network request is ever used.

### Safe Passphrase Input Channels (Ranked)

1. **`--password-prompt` (Interactive human terminal)**: Hidden TTY prompt (asks twice to confirm on `protect`; fails closed in non-TTY scripts so automation never hangs).
   ```sh
   npx -y @aikdna/kdna-cli@0.48.0 protect first.kdna --output locked.kdna --password-prompt
   ```
2. **`--password-env <VAR>` (Preferred for Agent shells & cross-platform Windows/macOS/Linux)**: The user exports the passphrase in their own shell environment outside chat; CLI reads `process.env[VAR]` once and fails closed if unset/empty. Avoids writing plaintext password files to disk and avoids non-interactive TTY / stdin conflicts.
   ```sh
   npx -y @aikdna/kdna-cli@0.48.0 protect first.kdna --output locked.kdna --password-env KDNA_PASS
   npx -y @aikdna/kdna-cli@0.48.0 read locked.kdna --mode catalog --allow-read --format human --password-env KDNA_PASS
   ```
3. **`--password-file <0600-path>` or `--password-fd <n>` (`n >= 3`)**: Use for scripts, read-only `--session` mode, or operator-bound MCP (`kdna-mcp.mjs`). **Never pass `--password-file /dev/stdin` to `--session` or MCP**, because `stdin` carries JSONL / JSON-RPC requests. Keep password files mode `0600` and remove temporary files when done.

### Mandatory Confidentiality & Lifecycle Guardrails

- **Never put a password in argv**, command lines, shell history, echoed logs, or chat messages. Only the user chooses or supplies the passphrase; never invent, log, or guess one.
- **Plaintext outer manifest warning**: `kdna protect` encrypts `payload.kdnab`, while outer `manifest` metadata (`title`, `summary`, `creator`, `keywords`, `version`) remains **plaintext** so `kdna inspect locked.kdna --metadata --format human` can show pre-unlock file metadata safely. Never place confidential secrets inside `title`, `summary`, `creator`, or `keywords`.
- **Keep plaintext authoring sources privately**: Always write `protect` to a new file (`locked.kdna`) and keep your unencrypted `draft.json` and plaintext `.kdna` privately for future revisions. State clearly that losing the passphrase makes the encrypted payload unrecoverable.
- **Pre-unlock inspection**: Run `kdna inspect locked.kdna --metadata --format human` to inspect outer manifest metadata and encryption status without unlocking the payload (pass `--password-env` / `--password-prompt` / `--password-file` / `--password-fd` when unlocking for full validation or reading).
- **Comparing encrypted revisions (`diff`)**: When both files share a passphrase, pass `--password-env <VAR>` (or `--password-prompt` / `--password-file` / `--password-fd`). When passphrases rotated between revisions (or only one file is encrypted), pass independent left/right flags:
  ```sh
  npx -y @aikdna/kdna-cli@0.48.0 diff locked-old.kdna locked-new.kdna --format human \
    --left-password-env KDNA_OLD_PASS --right-password-env KDNA_NEW_PASS
  ```
  (`--left-password-prompt`, `--left-password-file`, `--left-password-fd`, `--right-password-prompt`, `--right-password-file`, and `--right-password-fd` are also supported.)
- Local confidentiality does not imply identity verification, editorial endorsement, or action authorization.
