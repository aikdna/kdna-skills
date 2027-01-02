---
name: kdna-creator
version: 0.50.0
cli_target: "@aikdna/kdna-cli@0.50.0"
description: Co-create, review, revise, and locally protect native 0.6.0 KDNA assets via works, interview, or research using @aikdna/kdna-cli@0.50.0.
---

# KDNA Creator

Use `@aikdna/kdna-cli@0.50.0` (add `--registry=https://registry.npmmirror.com` on CN timeout) for `0.6.0` authoring. Load references **on demand**:

- [co-creation-craft.md](references/co-creation-craft.md): 3 paths, 1st-person 3 questions, `calibration`/`decision_rule`, focus/gates, trace-first, 16 MiB.
- [taste-and-design-md.md](references/taste-and-design-md.md): personal `.kdna` vs. per-project `DESIGN.md` & reference-dissection lenses.
- [draft-schema-and-methods.md](references/draft-schema-and-methods.md): `kdna.draft/1`, `applies_when`->`when`, 16-method roles, KDNA Reader v0.3.11.
- [authoring-and-protection.md](references/authoring-and-protection.md): CLI `0.50.0` (`lint`/`validate`/`doctor`/`explain`), atomic revision, `diff`, protection.
- [native-asset-authoring.md](references/native-asset-authoring.md): raw `{manifest, payload, members}`, `native-asset-review.mjs`, diagnostics.

## Non-Negotiable Quality Contract & Gates (`kdna.quality-contract/1`)

- **`focus` limits** (excl. punct/space; non-ASCII=1, ASCII word=1): `zh` `10–28` (warn `>30`, err `>38`/`>64` chars); `en` `6–16`w (warn `>18w`/`>115c`, err `>24w`/`>150c`). Put triggers in `applies_when` (`catalog[].when`), not `focus`.
- **Natural single question**: 1 `?`/`？`, zero stacked questions, imperative+`?`, strawman binaries, duplicate typos, or bare `不是。`/`No.` on open questions.
- **Domain-register purity**: Separate protocol rules from natural domain voice. Outside engineering works, ban `用户`/`当事人`, `严禁`/`核实` lawyerese, and `说明性情境：` shells.
- **Scope vs. brakes**: Never exclude risks handled by internal `bound:*`/refusal brakes in `asset.scope` (`KDNA_CRAFT_SCOPE_EXCLUDES_SAFETY_BRAKE`); mark them in-scope for stopping so Step-1 routers never return `[]`.
- **Toolchain bans**: Never char-slice Chinese, fabricate edges on empty inputs, or inject jargon `value_order`; keep `auto_ready_clear: false`.
- **3-Tier Gates (never collapse)**:
  1. `FORMAT_VALID` (`kdna validate`): container/digests/refs only — never a quality badge.
  2. `CRAFT_CHECKED` (`kdna lint`, exit `1` on errors): deterministic; never bypass via `--format-only`.
  3. `HUMAN_APPROVED`: named human sign-off outside Runtime. **Sibling AI scores (`94/100`) never substitute.**

## Stage 0–1: Scope, Tiers & 3-Path Routing

- **Expand vs. Isolate**: Extend a `.kdna` within one domain; isolate separate domains to keep `catalog` clean.
- **Tiers (no "book" metaphor)**: *Tier 1 (1–15)* needs sharp `focus`, `statement`, `applies_when`, `boundaries` (no forced `sections`/`relationships`/`value_order`). *Tier 2/3 (15+)* adds `sections`, selective `relationships`, `value_order`, `worldview`, `exceptions`, `misuse`, `sources` (cap playbooks at `<= 16–20` root-cause judgments).
- **3 Paths** (ask at most 1 plain question for missing route/output; never ask humans for schemas/IDs/hashes):
  - **`works`**: Exhaust authorized files first; verify quotes by whitespace-normalized exact substring (`0` fabricated); ask only on live conflicts/missing brakes. Confirm current stance.
  - **Trace-first (text)**: Mine `git diff`/PRs/redlines/postmortems for rejections -> `example` + `misuse`/`boundaries`; unsettled items -> `answer_kind: "other"` (outside `relationships[]`). Rewrite raw `kdna extract-trace` labels before `CRAFT_CHECKED`.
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
- **Protection & Reader**: `kdna protect` via `--password-prompt`, `--password-env <VAR>`, `--password-file <0600>`, or `--password-fd <n>` (never `argv`/chat); `manifest` stays plaintext while `payload.kdnab` is AEAD-encrypted. In KDNA Reader v0.3.11, `form: "rule"`/`answer_kind: "other"` show statement+notice; check full form via CLI.

## Trust Boundaries

Stop before reading if verified-local processing is required without Host attestation. Record delegated Agents as Agents, never humans. Static reopening keeps `creation_accepted:not_evaluated`, `identity:not_verified`, and `action_authorization:not_evaluated`.
