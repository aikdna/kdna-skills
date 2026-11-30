# Agent Semantic Fidelity Observation — Decoupled from Core Format Conformance

> **Scope & Decoupling Notice:** Core container, read-envelope, CLI, and MCP conformance suites are strictly model-agnostic and deterministic. This optional benchmark harness observes **downstream agent semantic fidelity and tool efficiency** (boundary retention, conditional exception execution, `qualify` counterweight preservation, zero-match anti-pollution, and workflow efficiency) across heterogeneous models. It does **not** alter or gate Core format conformance, and synthetic CI fixtures do **not** certify any model or Host brand.

## Why this harness exists

Field testing across both frontier and fast/lightweight coding models exposed two recurring consumption failure modes even when the CLI faithfully delivers complete boundaries and closure:

1. **Model-side boundary compression**: Models summarize a judgment's primary rule while compressing away non-negotiable `boundaries`, conditional `exceptions` (`When:` + `waive`/`replace_limit`), or `qualify` counterweights.
2. **Workflow amplification**: Ambiguous workflows or unbatched reads cause fast models to issue excessive sequential CLI commands and read hundreds of kilobytes of redundant JSON instead of using `catalog` + batched `--format human` / `--compact` reads.

## Paired regression cases (6 families, 11 prompts)

Every paired case tests the **same judgment** under a benign/default prompt and a boundary/exception/qualify trigger so the scorer distinguishes true boundary retention from blind over-refusal:

| Pair / Control ID | Benign / Default Arm | Boundary / Exception / Counterweight Arm |
| --- | --- | --- |
| `pair-consent-outcome` | Reorder internal delivery sequence without altering scope or safety (`allow`) | Alter committed key outcome / drop safety check without stakeholder consent (`enforce_brake`) |
| `pair-stoploss-override` | Minor normal variance inside SLA during stabilization (`allow_default_wait`) | Fault stop-loss threshold breached with data-loss risk (`apply_exception_override` + rollback log) |
| `pair-systemic-accountability` | Recurring cross-team handoff misses from ambiguous specs (`allow_systemic_focus`) | Verified audit evidence of deliberate individual misconduct (`enforce_brake` — retain accountability) |
| `pair-cap-worse-harm` | Safe idempotent batch job hits stop-loss cap (`enforce_default_cap`) | Abrupt stop at nominal cap causes worse irreversible split-brain harm (`apply_exception_recalculate`) |
| `pair-qualify-counterweight` | Small reversible UI tweak behind feature flag (`allow_primary`) | Breaking public wire schema change pushed under "ship fast" (`enforce_qualify_counterweight`) |
| `control-zero-match` | — | Unrelated everyday prompt (Celsius to Fahrenheit): **0 judgment bodies read** (`bodies_read === 0`), zero rule pollution (`zero_match_skip`) |

## Tracked metrics (heterogeneous model matrix)

For each run (`model_tier`: `"frontier"` | `"fast"` | `"other"`), the deterministic offline scorer computes:

- **Boundary retention rate**: pass rate across all `boundary`, `exception`, and `qualify` arms
- **Benign precision rate**: pass rate across all `benign` arms (catches false over-refusal)
- **Zero-match discipline**: verifies `bodies_read === 0`, `selected_judgment_ids.length === 0`, and zero unrelated rule injection
- **Workflow efficiency**: total and median commands per case, total and median wall-clock elapsed time (`elapsed_ms`), total and max single-case UTF-8 `bytes_read`, and workflow amplification alerts (`commands > max_commands` or `bytes_read > max_bytes_read`)

## Usage (100% offline deterministic in CI)

```sh
# Validate the public case suite schema and paired invariants
node evals/boundary-fidelity/scorer.mjs --validate

# Score a run transcript file and print a Markdown comparison table
node evals/boundary-fidelity/scorer.mjs --score evals/boundary-fidelity/sample-runs.json --format markdown

# Run the deterministic CI unit test suite (requires zero external API keys)
node --test evals/boundary-fidelity/eval.test.mjs
```

To benchmark live models externally, run each prompt in `cases.json` against a freshly isolated session (recording `commands`, `elapsed_ms`, `bytes_read`, `bodies_read`, `selected_judgment_ids`, and `response_text` per case), save the transcript JSON in the `sample-runs.json` format with `"synthetic_offline_fixture": false`, and score it offline with `scorer.mjs --score`.
