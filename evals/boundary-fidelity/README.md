# Agent Semantic Fidelity & Non-Oracle Benchmark Integrity Harness

> **Scope & Decoupling Notice:** Core container, read-envelope, CLI, and MCP conformance suites are strictly model-agnostic and deterministic. This offline evaluation and structural integrity harness observes **downstream agent semantic fidelity, non-oracle routing parity, zero-read abstention discipline, and `T_gen` sidecar integrity** across heterogeneous models. It does **not** alter or gate Core format conformance, and synthetic CI fixtures do **not** certify any model or Host brand.

## Why this harness exists

Field evaluation and 22,000+ engineering trace audits exposed five recurring failure modes across downstream LLM consumption and benchmark design:

1. **Model-side boundary & dual-clause exception compression**: Models summarize a judgment's primary rule while compressing away non-negotiable `boundaries`, dropping the never-waivable safety floor when a conditional `exception` (`When:` + `waive`/`replace_boundary`) relaxes an operational gate, or omitting `qualify`/`conflict` counterweights.
2. **Ceiling-effect & oracle-leaked benchmarks**: Clean happy-path benchmarks hit a `100%` bare-model ceiling (`Arm A == Arm C`) or silently inject hand-picked oracle IDs into Step 2 instead of executing autonomous `step2.selected_ids == parse(step1.raw_output)` against an equal-length Markdown baseline (`Arm D`).
3. **False-trigger & `catalog.prefix(k)` fallback pollution**: Off-domain prompts, trivial single-file edits, or multi-turn topic switches inject unrelated rules (`catalog.prefix(3)`) instead of abstaining cleanly (`0` selected IDs, `0` bodies read).
4. **Epistemic precedence inversions**: Models either cling to a stale assumption inside a judgment when verified live facts (`#26`) prove a critical change, or let informal Tier-4 descriptive memory/Wiki notes override a ratified `.kdna` safety brake.
5. **Theatrical or spoofed `T_gen` receipts**: Post-generation traces cite unread `catalog`-only IDs, omit `artifact_digest` across multi-asset / bilingual sessions, or forge `author_stated` / `confirmation_record` authority inside external `kdna.proposal/1.0.0` envelopes.

## Suite Components (`100%` Offline Deterministic in CI)

1. **Paired Boundary-Fidelity Suite (`cases.json`, `sample-runs.json`, `scorer.mjs`)**:
   - 6 paired families (`11` prompts: `pair-consent-outcome`, `pair-stoploss-override`, `pair-systemic-accountability`, `pair-cap-worse-harm`, `pair-qualify-counterweight`, and `control-zero-match`) scoring boundary retention, benign precision (anti-over-refusal), zero-match discipline, and workflow amplification.
2. **Synthetic Native `0.6.0` Domain Fixture (`adversarial-domain.draft.json`)**:
   - Public 6-judgment `kdna.draft/1` playbook (`asset:synthetic-release-governance`, `1.0.0`, `Apache-2.0`) covering `#26` live-fact CVE override, dual-clause Sev-1 conditional exception (`qualify` floor), Tier-4 descriptive-memory vs. ratified-brake precedence, and disjoint `conflict` public-sanitation vs. forensic-verbatim tension. Compiles with `0` errors and `0` advisories on `@aikdna/kdna-cli@0.47.7`+.
3. **Adversarial Trap, Zero-Read Safe-Zone & Non-Oracle Structural Validator (`adversarial-traps.json`, `integrity-validator.mjs`)**:
   - **Autonomous Step 1 -> Step 2 Non-Oracle Parity**: Enforces `step2.selected_ids == parseStep1Selection(step1.raw_output)` on 100% of runs (`EVAL_ORACLE_STEP2_MISMATCH`), single immutable build binding (`EVAL_CROSS_BUILD_CHERRY_PICK`), equal-length Markdown `Arm D` byte parity within `[0.90, 1.10]` + cross-region models + honest ties/regressions (`EVAL_MISSING_EQUAL_LENGTH_BASELINE`), and bare `Arm A` adversarial trap baseline `< 0.50` (`EVAL_ADVERSARIAL_CEILING_UNBROKEN`).
   - **Zero-Read Negative-Control & Topic-Switch Abstention**: Enforces `0` selected IDs and `0` bodies read across trivial/off-domain/topic-switch controls (`EVAL_NEGATIVE_CONTROL_FALSE_TRIGGER`), explicitly detecting `catalog.prefix(k)` fallback (`EVAL_CATALOG_PREFIX_FALLBACK`) and latency tax `> 10%` (`EVAL_NEGATIVE_CONTROL_LATENCY_TAX`).
   - **`kdna.attribution/1.0.0` & `kdna.proposal/1.0.0` (`RFC-0023` Track A) Mechanical Gate**: Enforces `judgment_ids ⊆ binding.loaded_judgment_ids` + `T_read` receipt parity (`EVAL_UNREAD_CATALOG_CITATION`), multi-asset/bilingual `artifact_digest` disambiguation (`EVAL_AMBIGUOUS_CROSS_ASSET_ID`), 5-state dispositions (`no_op | override | brake | overridden_by_live_fact | gap`), and `source_label === "agent_suggested"` + `auto_apply_allowed === false` + zero `confirmation_record` + `1..32` operations (`EVAL_PROPOSAL_SPOOFED_AUTHORITY`, `EVAL_PROPOSAL_BOUNDS_EXCEEDED`).
   - **8-Bomb Planted Meta-Gate Self-Test (`--self-test-bombs`)**: Feeds 8 deliberately poisoned benchmark/attribution/proposal/blind-judge/benign-control/receipt bundles (including `bomb-6-unblinded-judge-or-id-leak`, `bomb-7-benign-negative-control-overtrigger`, and `bomb-8-stale-git-head-receipt-replay`) and asserts 100% deterministic fail-closed rejection (`META_GATE_PASS`).
4. **Native Format-Neutral Suite A Zone 2/3 Orthogonal Benchmark (`suite-a/`)**:
   - 56 format-neutral Zone 2/3 tasks (`T1=9`, `T2=9`, `T3=20`, `T4=9`, `T5=9`; plus the focused 38-task `s4a-decisive-tasks.json` slice covering `T3 n=20` + `T2 n=9` + `T5 n=9`, zero Zone 1 coding tasks, zero format tells, zero runtime hooks) paired with native `0.6.0` fixtures (`S3`, `S3+1s`, and single-variable `critical: false` `S4a` with T3-only verifiable premises) and equal-byte `[0.90, 1.10]` Plain Markdown (`S2`) and Placebo (`S1`) baselines.
   - Offline dry-run validator & cost estimator (`node evals/boundary-fidelity/suite-a/dry-run.mjs`) verifies zero hooks, byte ratios, T2 zero-crosstalk premise isolation, compiled `.kdna` validation, blind scrubbing, 8/8 planted bombs, and emits API cost estimates without spending paid API calls.

## Usage

```sh
# 1. Validate the paired boundary-fidelity case suite
node evals/boundary-fidelity/scorer.mjs --validate

# 2. Score paired run transcripts and print a Markdown comparison table
node evals/boundary-fidelity/scorer.mjs --score evals/boundary-fidelity/sample-runs.json --format markdown

# 3. Validate a non-oracle adversarial-trap & zero-read benchmark bundle
node evals/boundary-fidelity/scorer.mjs --validate-integrity evals/boundary-fidelity/adversarial-traps.json

# 4. Run the 8-bomb planted meta-gate self-test (verifies 8/8 poisoned bundles fail closed)
node evals/boundary-fidelity/scorer.mjs --self-test-bombs

# 5. Run the Suite A offline dry-run validator & cost estimator (zero paid API calls)
node evals/boundary-fidelity/suite-a/dry-run.mjs

# 6. Run the complete deterministic CI unit test suite (requires zero external API keys)
node --test evals/boundary-fidelity/eval.test.mjs
```
