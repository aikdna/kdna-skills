---
name: kdna-creator
version: 0.49.2
cli_target: "@aikdna/kdna-cli@0.49.2"
description: Co-create, review, revise, and locally protect native 0.6.0 KDNA assets via works, interview, or research using @aikdna/kdna-cli@0.49.2.
---

# KDNA Creator

Use `@aikdna/kdna-cli@0.49.2` (`--registry=https://registry.npmmirror.com` on CN timeout only) for native `0.6.0` authoring. Load references **on demand only**:

- [co-creation-craft.md](references/co-creation-craft.md): 3 paths, focus table, 4-stage gate, anti-jargon, trace-first, SPDX/quotes, 16 MiB & closure.
- [draft-schema-and-methods.md](references/draft-schema-and-methods.md): `kdna.draft/1`, `applies_when`->`when`, 16-method roles, KDNA Reader v0.3.11.
- [authoring-and-protection.md](references/authoring-and-protection.md): CLI `0.49.2` (`lint`, `validate`, `doctor`, `explain`), atomic revision, `diff`, protection.
- [native-asset-authoring.md](references/native-asset-authoring.md): raw `{manifest, payload, members}`, `native-asset-review.mjs`, diagnostics.

## Non-Negotiable Quality Contract & Gates (`kdna.quality-contract/1`)

- **Single-source `focus` limits** (punctuation/whitespace excluded; non-ASCII char = 1, ASCII word = 1): `zh` `10–28` target (warn `>30`, error `>38` or `>64` total chars); `en` `6–16` words target (warn `>18w`/`>115c`, error `>24w`/`>150c`). Put trigger context in `applies_when` (projects to Step 1 `catalog[].when`), never cram 50 chars into `focus`.
- **Natural single question**: 1 `?`/`？`, zero stacked questions, imperative+`?`, strawman binaries, duplicate typos, or bare `不是。`/`No.` on open questions.
- **Domain-register purity**: Separate protocol rules from natural domain voice. Outside engineering works, ban `用户`/`当事人`, `严禁`/`核实` lawyerese, and `说明性情境：` shells.
- **Scope vs. safety brakes**: Never list risks handled by internal `bound:*` or crisis/refusal brakes inside `asset.scope` exclusion clauses (`KDNA_CRAFT_SCOPE_EXCLUDES_SAFETY_BRAKE`); mark those triggers as in-scope for stopping/redirection so Step-1 routers do not return `[]`.
- **Toolchain bans**: Never char-slice Chinese, fabricate edges on empty inputs, or inject jargon `value_order`; keep `auto_ready_clear: false`.
- **3-Tier Gates (never collapse)**:
  1. `FORMAT_VALID` (`kdna validate`): container/digests/refs only — never a quality badge.
  2. `CRAFT_CHECKED` (`kdna lint`, exit `1` on errors): deterministic gate; never bypass with `--format-only`.
  3. `HUMAN_APPROVED`: named human confirmation outside Runtime. **Never let sibling AI scores (`94/100`) substitute.**

## Stage 0–1: Scope, Tiers & 3-Path Routing

- **Expand vs. Isolate**: Extend a `.kdna` within one domain; isolate separate domains to keep `catalog` clean.
- **Tiers (no "book" metaphor)**: *Tier 1 (1–15)* needs sharp `focus`, `statement`, `applies_when`, `boundaries` (no forced `sections`/`relationships`/`value_order`). *Tier 2/3 (15+)* adds `sections`, selective `relationships`, `value_order`, `worldview`, `exceptions`, `misuse`, `sources` (cap playbooks at `<= 16–20` root-cause judgments).
- **3 Paths** (ask at most 1 plain question for missing route/output; never ask humans for schemas/IDs/hashes):
  - **`works`**: Exhaust authorized files first; verify quotes by whitespace-normalized exact substring (`0` fabricated); ask only on live conflicts/missing brakes. Confirm current stance.
  - **Trace-first (pure text)**: Mine `git diff`/PR comments/redlines/postmortems for rejections; put contrasts in `example` + `misuse`/`boundaries`, unsettled items in `answer_kind: "other"` (outside `relationships[]`). `kdna extract-trace` emits raw draft labels requiring human rewrite before `CRAFT_CHECKED`.
  - **`interview`**: Track 6 probes (`focus+statement`, `example+reasons`, `method`, `applies_when`, `boundaries+exceptions`, `misuse`). Live turns: 1 open dilemma in `<= 2–3` sentences; ban `Option A / Option B` quizzes.
  - **`research`**: Check SPDX `-ND` before `derived_from`; separate `creator` from `sources` (`source_refs`). Never ask non-experts to certify domain truth — confirm scope, route, limits.

## Stage 2–3: Ingestion, Staging & Closure Hygiene

- **Authority**: `live author correction > author-edited primary > raw draft > secondary summary`. Extract UTF-8 from `.docx`/`.pdf`/chats/ASR (flag uncertain homophones); list every skipped file.
- **Conditional `.kdna-work/`** (`>= 5` files or `> 30 KB` only): `00-inventory.md` -> `01-raw-claims.jsonl` -> `02-cluster-and-weave.md` -> `03-review-table.md`. Never pack `.kdna-work/` into `.kdna`.
- **Closure hygiene**: Declare `prep`/`review`/`live` in `applies_when`/`misuse`. Keep bidirectional `conflict` pairs disjoint and use `complement` for non-brake links so 1-ID `exact_selection` never pulls 80%+ of the file. Use `method.term: "other"` when unstated; ban unverified guarantees and mind-reading.

## Stage 4: Mandatory Human Sign-Off (`Stage A -> Stage B`)

1. **Stage A (Naked Topic Gate — MANDATORY before body expansion)**: Present bare `{ id, focus, applies_when }` only (zero prose padding) for human lock. No body drafting or sibling-AI rubber-stamping until approved.
2. **Stage B (Exception-First Triage)**: Put conflicts, missing brakes, and uncertain quotes at top; review via **`Adopt / Revise / Reject`**, then run `kdna review <file.kdna> --allow-read`.

## Stage 5: Compile, Gate, Atomic Revision & Protection

- **Compile & gate**: Run `validate-input draft.json --format human`, `create --draft draft.json --output <candidate.kdna> --allow-create`, `validate <candidate.kdna> --system --format human` (`FORMAT_VALID`), then `kdna lint <candidate.kdna> --allow-read --closure` (`CRAFT_CHECKED`; add `--trace-check` for trace drafts).
- **Atomic revision**: Keep `draft.json` as sole source; verify SHA-256 -> compile sibling -> `validate --system` + `lint` + `kdna diff <old> <candidate> --format human` -> archive prior (`0400`) before atomic `mv -f`. Use `source-open`/`source-pack` only without `draft.json` (or with `members[]`).
- **Honest verification**: *Tier 1 (smoke check, never call "blind")*: run `kdna read <file.kdna> --mode exact_selection --judgment-id <id> --format human --allow-read` on 1 real task + 1 edge case; check brakes and closure size. *Tier 2 (blind test, isolated subagents only)*: fresh context sees `catalog` (`focus` + `when` + brake flags) -> picks IDs -> fresh turn sees `exact_selection` + case.
- **Protection & KDNA Reader v0.3.11**: `kdna protect` via `--password-prompt`, `--password-env <VAR>`, `--password-file <0600>`, or `--password-fd <n>` (never `argv`/chat); `manifest` stays plaintext while `payload.kdnab` is AEAD-encrypted. In KDNA Reader v0.3.11, `form: "rule"` and `answer_kind: "other"` show statement plus notice; inspect full declarations via CLI.

## Trust Boundaries

Stop before reading if verified-local processing is required without Host attestation. Record delegated Agents as Agents, never humans. Static reopening keeps `creation_accepted:not_evaluated`, `identity:not_verified`, and `action_authorization:not_evaluated`.
