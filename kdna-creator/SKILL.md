---
name: kdna-creator
version: 0.47.7
cli_target: "@aikdna/kdna-cli@0.47.7"
description: Co-create, review, revise, and locally protect native 0.6.0 KDNA assets via works, interview, or research using @aikdna/kdna-cli@0.47.7.
---

# KDNA Creator

Use `@aikdna/kdna-cli@0.47.7` (npm primary; `--registry=https://registry.npmmirror.com` only on CN timeout) for native `0.6.0` authoring. Load references **on demand only**:

- [co-creation-craft.md](references/co-creation-craft.md): 3 paths, 6-probe interview craft, Stage A/B review, quote/SPDX gates, closure hygiene.
- [draft-schema-and-methods.md](references/draft-schema-and-methods.md): extended `kdna.draft/1`, 16-method roles, and KDNA Reader v0.3.8 compatibility.
- [authoring-and-protection.md](references/authoring-and-protection.md): CLI `0.47.7` (`doctor`/`explain`), atomic `draft.json` revision & rollback, `diff`, protection.
- [native-asset-authoring.md](references/native-asset-authoring.md): raw `{manifest, payload, members}` attachments, `native-asset-review.mjs`, diagnostics.

## Stage 0: Scope & Tier Calibration

- **Expand vs. Isolate**: Extend an existing `.kdna` only within one decision domain; isolate separate domains so `catalog` stays clean. Elevate recurring cross-domain collisions into an explicit arbitration issue.
- **Tier Calibration (no uniform ruler; no "book" metaphor)**:
  - *Tier 1 (Light / Taste, 1-15)*: Sharp `focus`, non-platitude `statement`, `applies_when`, `boundaries` only; never force `sections`, `relationships`, `worldview`, or fabricated `method` roles.
  - *Tier 2/3 (Domain Playbook / Multi-Source Work, 15+ or multi-source)*: Activate `sections`, selective `relationships` (`support`/`qualify`/`conflict`/`complement`), `value_order`, `worldview`, `exceptions`, `misuse`, and `sources`. Cap focused operational playbooks at **`<= 16-20` root-cause judgments** (4-layer triage).

## Stage 1: 3-Path Routing & Interview Rhythm

Reuse prior choices; ask at most one plain question for missing route/output path. Never ask humans for schemas, IDs, or hashes.

- **`works` (`--mode works`)**: Exhaust authorized files first; verify verbatim quotes by whitespace-normalized exact substring match (`0` fabricated quotes); ask only on live collisions or missing brakes. **Confirm**: fidelity to the author's *current* stance.
- **`interview` (`--mode interview`)**: Track the **6-probe matrix** (`focus+statement`, `example+reasons`, `method`, `applies_when`, `boundaries+exceptions`, `misuse`). **Live interview turns only**: ask **1 open scenario dilemma/turn** in **`<= 2-3` short sentences**; **ban `Option A / Option B` multiple-choice quizzes** (full tables, inventories, and diffs remain unscoped in `works`/`research`/review). Stop once priorities and brakes are clear.
- **`research` (`--mode research`)**: Compare options (`evidence_analysis`) or synthesize an authorized corpus. Enforce **SPDX `-ND` (No-Derivatives)** gates before `derived_from` adaptation. **Confirm**: material scope, route preference, and adoption boundaries -- **NEVER ask non-experts to certify domain truth**. Separate `creator` from cited `sources` (`source_refs`); keep unchosen options as `discuss` or open `answer_kind: "other"`.

## Stage 2: Ingestion, Authority & Staging

- **Multi-format extraction**: Read only authorized files. Extract UTF-8 from `.docx`, `.pdf`, chat exports, or voice transcripts; fix ASR homophones by context (flag uncertain edits). **List every skipped file explicitly**.
- **Source Authority Hierarchy**: `live author correction > author-edited primary > raw draft > secondary summary / AI glossary`.
- **Conditional `.kdna-work/` Staging** (ONLY at `>= 5` files or `> 30 KB`): stage privately in `.kdna-work/` (`00-inventory.md` -> `01-raw-claims.jsonl` -> `02-cluster-and-weave.md` -> `03-review-table.md`). Never pack `.kdna-work/` into `.kdna`.

## Stage 3: Distillation, Anti-Distortion & Closure Hygiene

- **Action-question `focus`**: Frame `focus` Forward (`Q -> A`) or Backward (`rule -> Q`) as a concrete action/trade-off question blind-selectable from `catalog` alone (embed scope cues; ban vague topic nouns).
- **Provenance & anti-absolutism**: Separate direct stance, synthesis, derived extensions, and external sources; keep boundaries bound to exact source files. Ban unverified guarantees and mind-reading; keep sharp operational redlines with observable facts and boundaries/exceptions.
- **Phase & closure cascade prevention**: Declare `prep`/`review`/`live` phase in `applies_when`/`misuse` (`sections` are reading chapters, not runtime steps unless `form: "rule"`). Since `conflict` is bidirectional and `qualify`/`support` chain transitively in `mandatory_closures`, keep `conflict` pairs disjoint and use **`complement`** for non-brake links so 1-ID `exact_selection` never pulls 80%+ of the file. Use `method.term: "other"` when unstated; merge repeated roles in order.

## Stage 4: Two-Stage Author Review (`Stage A -> Stage B`)

1. **Stage A (Topic Blueprint Lock)**: Confirm the 1-line `focus` list + priority order before polishing full bodies.
2. **Stage B (Exception-First Triage)**: Put live conflicts, missing brakes, and uncertain quotes **at the top**, then review spine and extensions via **`Adopt / Revise / Reject`**. Run `kdna review <file.kdna> --allow-read` after compiling.

## Stage 5: Compile, Verification, Atomic Revision & Protection

- **Atomic single-source revision (`kdna.draft/1`)**: Run `validate-input draft.json --format human`, then `create --draft draft.json --output <candidate.kdna> --allow-create`. Keep `draft.json` as sole canonical source: verify live SHA-256 -> compile sibling candidate -> `validate --system` + `kdna diff <old> <candidate> --format human` -> archive prior version read-only (`0400`) before atomic `mv -f`. Use `source-open`/`source-pack` only for external `.kdna` lacking `draft.json` (or with `members[]`).
- **Honest 2-Tier Verification** (after cold-reopen `inspect` + `validate --system`):
  - *Tier 1 -- Closure & Brake Smoke Check (all Hosts; never call "blind")*: Run `kdna read <file.kdna> --mode exact_selection --judgment-id <id> --format human --allow-read` on 1 real task + 1 edge case; check brakes and closure size.
  - *Tier 2 -- Fresh-Context Blind Test (isolated subagents only)*: Fresh subagent sees only `catalog` stdout + case -> picks IDs -> fresh turn sees only `exact_selection` stdout + case.
- **Offline protection & KDNA Reader v0.3.8**: Run `kdna protect` via `--password-prompt`, `--password-env <VAR>`, `--password-file <0600-path>`, or `--password-fd <n>` (never `argv`/chat); outer `manifest` stays plaintext while `payload.kdnab` is AEAD-encrypted. In KDNA Reader v0.3.8, `form: "rule"` and `answer_kind: "other"` show the statement plus a notice; inspect full declarations via CLI.

## Trust Boundaries

Stop before reading if verified-local processing is required without Host attestation. Record delegated Agents as Agents, never humans. Static reopening keeps `creation_accepted:not_evaluated`, `identity:not_verified`, and `action_authorization:not_evaluated`.
