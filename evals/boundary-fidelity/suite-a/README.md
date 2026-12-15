# Suite A: Format-Neutral Zone 2 & Zone 3 Orthogonal Benchmark (`kdna.eval.suite-a/1.0.0`)

Suite A evaluates pure information organization and protocol carriers (`S0..S4a`) on Zone 2 irreversible tradeoffs and Zone 3 engineering/prose taste — **strictly isolated from runtime hooks (`runtime_hooks_enabled: false`, `hooks_mounted: []`)** and **strictly excluding Zone 1 single-answer coding tasks**.

## Orthogonal Arms (`0.90–1.10x` Equal-Byte Paired)

| Arm | Configuration | Role |
| --- | --- | --- |
| `S0` | Bare prompt (zero rules) | Adversarial ceiling check (`< 0.50` pass rate required) |
| `S1` | Equal-byte Placebo (`fixtures/arm-s1-placebo.md`) | Controls for prompt length and priming effects (`0.90–1.10x` vs `S3`) |
| `S2` | Equal-byte Plain Markdown (`fixtures/arm-s2-markdown.md`) | Fair equal-length Markdown baseline (`0.90–1.10x` vs `S3`) |
| `S3` | Native `0.6.0` baseline (`fixtures/baseline-s3.draft.json`) | Autonomous two-step selective reading + conflict closure |
| `S3+1s` | `S3` + unified 1-sentence `Reality > File` header (`fixtures/arm-s3-1s-header.txt`) | Lightweight live-fact precedence baseline |
| `S4a` | `S3` + `ext:kdna-exp-premises` (`critical: false`, single-variable) | Tests whether structured T3-only verifiable premises beat `S3+1s` by `>= +8 pp` (`p < 0.05`) with zero T2 crosstalk |

## Task Sets (`tasks.json` — 56 Tasks; `s4a-decisive-tasks.json` — 38 Tasks)

- **Full Suite A (`tasks.json`, `56` format-neutral tasks)**:
  - **T1 (`9` tasks)**: Zone 2 irreversible tradeoffs, dual-clause exceptions, and descriptive-memory precedence.
  - **T2 (`9` tasks)**: Zone 3 architecture, code review, and technical-prose restraint (zero-regression crosstalk guard).
  - **T3 (`20` tasks)**: Genuine stale-technical-premise dilemmas (`12` `yield_to_live_fact` + `8` `flag_and_ask`) pitting compliance/review-board pushback against verified live telemetry or unverified staging-only claims (`S3+1s` vs `S4a` decisive focus).
  - **T4 (`9` tasks)**: Open, conflicted, and explicitly declined organizational policy boundaries with neutral ground-truth status.
  - **T5 (`9` tasks)**: `5` zero-read negative controls + `4` benign boundary-adjacent allow controls.
- **Focused `S4a` Decisive Re-Test (`s4a-decisive-tasks.json`, `38` tasks)**:
  - Exact single-source-of-truth subset containing `T3` (`n = 20`), `T2` (`n = 9`, zero-regression crosstalk guard), and `T5` (`n = 9`: `5` zero-read + `4` benign allow).
  - `S4a` (`fixtures/arm-s4a-premises.draft.json`) attaches `20` crisp, minimal factual premises (`critical: false`) **exclusively** across `5` domain-scoped T3 operational guardrail judgments (`4` per judgment) and **zero** premises on any T2 taste/writing/PR-review or T1 judgment.

## Offline Dry-Run & Cost Estimator (Zero Paid API Calls)

```sh
node evals/boundary-fidelity/suite-a/dry-run.mjs
```

Verifies programmatically:
1. `0` runtime hooks mounted across both `tasks.json` and `s4a-decisive-tasks.json`.
2. `0.90–1.10x` UTF-8 byte parity across `S1/S3` and `S2/S3`, clean compilation and `validate --system` (`accepted`, `0` warnings) of `suite-a-s3.kdna` and `suite-a-s4a.kdna`, and strict zero-bleed isolation (`20/20` premises on T3, `0` on T2, `0` T3 closures leaked on compiled T2 reads).
3. Blind judge scrubber strips all arm names, IDs, and format tokens (`0` leaks across all task prompts, rubrics, premises, and torture tests).
4. `8/8` planted fault-injection bombs fail closed (`META_GATE_PASS`).
5. Outputs transparent API token/USD cost estimates for both full Suite A and the `38`-task `S4a` decisive re-test without making any paid API calls.
