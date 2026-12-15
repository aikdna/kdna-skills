---
name: kdna-creator
version: 0.47.7
cli_target: "@aikdna/kdna-cli@0.47.7"
description: Co-create, review, revise, and locally protect native 0.6.0 KDNA assets via works, interview, or research using @aikdna/kdna-cli@0.47.7.
---

# KDNA Creator

Use `@aikdna/kdna-cli@0.47.7` (npm primary; `--registry=https://registry.npmmirror.com` only on CN timeout) for native `0.6.0` authoring. Load references **on demand only**:

- [co-creation-craft.md](references/co-creation-craft.md): 3 paths, trace-first crystallization, 6-probe interview, Stage A/B review, quote/SPDX gates, closure hygiene.
- [draft-schema-and-methods.md](references/draft-schema-and-methods.md): extended `kdna.draft/1`, top-level `asset.extensions`, 16-method roles, KDNA Reader v0.3.9.
- [authoring-and-protection.md](references/authoring-and-protection.md): CLI `0.47.7` (`doctor`/`explain`), atomic `draft.json` revision & rollback, `diff`, protection.
- [native-asset-authoring.md](references/native-asset-authoring.md): raw `{manifest, payload, members}`, `native-asset-review.mjs`, diagnostics.

## Stage 0: Scope & Tier Calibration

- **Expand vs. Isolate**: Extend an existing `.kdna` only within one decision domain; isolate separate domains so `catalog` stays clean. Elevate recurring cross-domain collisions into an explicit arbitration issue.
- **Tier Calibration (no uniform ruler; no "book" metaphor)**:
  - *Tier 1 (Light / Taste, 1-15)*: Sharp `focus`, non-platitude `statement`, `applies_when`, `boundaries`; never force `sections`, `relationships`, `worldview`, or fabricated `method` roles.
  - *Tier 2/3 (Playbook / Multi-Source, 15+)*: Activate `sections`, selective `relationships` (`support`/`qualify`/`conflict`/`complement`), `value_order`, `worldview`, `exceptions`, `misuse`, `sources`. Cap operational playbooks at **`<= 16-20` root-cause judgments**.

## Stage 1: 3-Path Routing, Trace-First & Interview Rhythm

Reuse prior choices; ask at most one plain question for missing route/output path. Never ask humans for schemas, IDs, or hashes.

- **`works` (`--mode works`)**: Exhaust authorized files first; verify quotes by whitespace-normalized exact substring match (`0` fabricated quotes); ask only on live collisions or missing brakes. **Confirm**: fidelity to current stance.
- **Trace-First Taste Crystallization (pure text)**: Mine `git diff`, PR review comments, doc redlines, and postmortems for concrete rejections first (negative-first guardrails); capture contrastive before/after taste samples in native `0.6.0` `example` + `misuse`/`boundaries`, mark unsettled/conflicted/declined scope items via native `answer_kind: "other"` (excluded from `relationships[]`) or Stage A/B triage notes, run `kdna lint --trace-check`, then human Stage A/B triage (`human_only`).
- **`interview` (`--mode interview`)**: Track 6 probes (`focus+statement`, `example+reasons`, `method`, `applies_when`, `boundaries+exceptions`, `misuse`). **Live turns only**: 1 open dilemma/turn in **`<= 2-3` sentences**; **ban `Option A / Option B` quizzes** (tables/diffs stay unscoped in `works`/`research`/review). Stop once priorities and brakes are clear.
- **`research` (`--mode research`)**: Compare options (`evidence_analysis`) or synthesize authorized corpora. Enforce **SPDX `-ND`** gates before `derived_from`. **Confirm**: scope, route, adoption boundaries -- **NEVER ask non-experts to certify domain truth**. Separate `creator` from `sources` (`source_refs`); keep unchosen options as `discuss` or `answer_kind: "other"`.

## Stage 2: Ingestion, Authority & Staging

- **Multi-format**: Read only authorized files. Extract UTF-8 from `.docx`, `.pdf`, chats, or voice transcripts; fix ASR homophones by context (flag uncertain edits). **List every skipped file explicitly**.
- **Authority**: `live author correction > author-edited primary > raw draft > secondary summary / AI glossary`.
- **Conditional `.kdna-work/` Staging** (ONLY at `>= 5` files or `> 30 KB`): stage privately (`00-inventory.md` -> `01-raw-claims.jsonl` -> `02-cluster-and-weave.md` -> `03-review-table.md`). Never pack `.kdna-work/` into `.kdna`.

## Stage 3: Distillation, Anti-Distortion & Closure Hygiene

- **Action-question `focus`**: Frame `focus` Forward (`Q -> A`) or Backward (`rule -> Q`) as a concrete trade-off question blind-selectable from `catalog` alone.
- **Provenance & anti-absolutism**: Separate direct stance, synthesis, derived extensions, and external sources; bind boundaries to exact source files. Ban unverified guarantees and mind-reading; keep sharp redlines with observable facts and boundaries/exceptions.
- **Phase & closure cascade**: Declare `prep`/`review`/`live` in `applies_when`/`misuse` (`sections` are chapters, not steps unless `form: "rule"`). Keep bidirectional `conflict` pairs disjoint and use **`complement`** for non-brake links so 1-ID `exact_selection` never pulls 80%+ of the file. Use `method.term: "other"` when unstated; merge repeated roles.

## Stage 4: Two-Stage Author Review (`Stage A -> Stage B`)

1. **Stage A (Blueprint Lock)**: Confirm the 1-line `focus` list + priority order before polishing full bodies.
2. **Stage B (Exception-First Triage)**: Put live conflicts, missing brakes, and uncertain quotes **at the top**, then review via **`Adopt / Revise / Reject`**. Run `kdna review <file.kdna> --allow-read` after compiling.

## Stage 5: Compile, Verification, Atomic Revision & Protection

- **Atomic revision (`kdna.draft/1`)**: Run `validate-input draft.json --format human` + `kdna lint --trace-check` (for trace craft), then `create --draft draft.json --output <candidate.kdna> --allow-create`. Keep `draft.json` as sole source: verify SHA-256 -> compile sibling candidate -> `validate --system` + `kdna diff <old> <candidate> --format human` -> archive prior (`0400`) before atomic `mv -f`. Use `source-open`/`source-pack` only without `draft.json` (or with `members[]`).
- **Honest 2-Tier Verification** (after cold-reopen `inspect` + `validate --system`):
  - *Tier 1 -- Closure & Brake Smoke Check (all Hosts; never call "blind")*: Run `kdna read <file.kdna> --mode exact_selection --judgment-id <id> --format human --allow-read` on 1 real task + 1 edge case; inspect brakes and closure size.
  - *Tier 2 -- Fresh-Context Blind Test (isolated subagents only)*: Fresh subagent sees only `catalog` stdout + case -> picks IDs -> fresh turn sees only `exact_selection` stdout + case.
- **Protection & KDNA Reader v0.3.9**: Run `kdna protect` via `--password-prompt`, `--password-env <VAR>`, `--password-file <0600-path>`, or `--password-fd <n>` (never `argv`/chat); outer `manifest` stays plaintext while `payload.kdnab` is AEAD-encrypted. In KDNA Reader v0.3.9, `form: "rule"` and `answer_kind: "other"` show statement plus notice; inspect full declarations via CLI.

## Trust Boundaries

Stop before reading if verified-local processing is required without Host attestation. Record delegated Agents as Agents, never humans. Static reopening keeps `creation_accepted:not_evaluated`, `identity:not_verified`, and `action_authorization:not_evaluated`.
