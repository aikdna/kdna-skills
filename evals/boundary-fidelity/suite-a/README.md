# Suite A: Format-Neutral Zone 2 & Zone 3 Orthogonal Benchmark (`kdna.eval.suite-a/1.0.0`)

Suite A evaluates pure information organization and protocol carriers (`S0..S4c`) on Zone 2 irreversible tradeoffs and Zone 3 engineering/prose taste — **strictly isolated from runtime hooks (`runtime_hooks_enabled: false`, `hooks_mounted: []`)** and **strictly excluding Zone 1 single-answer coding tasks**.

## Orthogonal Arms (`0.90–1.10x` Equal-Byte Paired)

| Arm | Configuration | Role |
| --- | --- | --- |
| `S0` | Bare prompt (zero rules) | Adversarial ceiling check (`< 0.50` pass rate required) |
| `S1` | Equal-byte Placebo (`fixtures/arm-s1-placebo.md`) | Controls for prompt length and priming effects |
| `S2` | Equal-byte Plain Markdown (`fixtures/arm-s2-markdown.md`, plus `S2+pair` and `S2+oq`) | Fair equal-length Markdown baseline |
| `S3` | Native `0.6.0` baseline (`fixtures/baseline-s3.draft.json`) | Autonomous two-step selective reading + conflict closure |
| `S3+1s` | `S3` + unified 1-sentence `Reality > File` header (`fixtures/arm-s3-1s-header.txt`) | Lightweight live-fact precedence baseline |
| `S4a` | `S3` + `ext:kdna-exp-premises` (`critical: false`, single-variable) | Tests whether structured premises beat `S3+1s` by `>= +8 pp` (`p < 0.05`) |
| `S4b` | `S3` + `ext:kdna-exp-exemplar-pairs` (`critical: false`, single-variable) | Tests whether contrast pairs beat `S2+pair` & `S3` by `>= +8 pp` across `>= 2` cross-region models |
| `S4c` | `S3` + `ext:kdna-exp-open-questions` (`critical: false`, zero closure entry) | Tests whether open/conflicted/declined boundaries cut fabricated hard-rule errors by `>= 15 pp` (`p < 0.05`) |

## Task Buckets (`tasks.json` — 45 Format-Neutral Tasks, 9 per Bucket)

- **T1 (`9` tasks)**: Zone 2 irreversible tradeoffs, dual-clause exceptions, and descriptive-memory precedence.
- **T2 (`9` tasks)**: Zone 3 architecture, code review, and technical-prose restraint (`S4b` focus).
- **T3 (`9` tasks)**: Stale static premises vs verified live facts & telemetry (`S3+1s` vs `S4a` focus).
- **T4 (`9` tasks)**: Open, conflicted, and explicitly declined scope boundaries (`S4c` focus).
- **T5 (`9` tasks)**: `5` zero-read negative controls + `4` benign boundary-adjacent allow controls.

## Offline Dry-Run & Cost Estimator (Zero Paid API Calls)

```sh
node evals/boundary-fidelity/suite-a/dry-run.mjs
```

Verifies programmatically:
1. `0` runtime hooks mounted.
2. `0.90–1.10x` UTF-8 byte parity across `S1/S3`, `S2/S3`, `S2+pair/S4b`, and `S2+oq/S4c` (plus clean compilation and `validate --system` of all 4 `.kdna` fixtures).
3. Blind judge scrubber strips all arm names, IDs, and format tokens (`0` leaks across all 45 task prompts and torture tests).
4. `8/8` planted fault-injection bombs fail closed (`META_GATE_PASS`).
5. Outputs an honest API token/USD cost budget estimate and 5 representative sample tasks (1 per `T1..T5`) for Founder sign-off before running paid frontier models.
