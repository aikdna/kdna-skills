# Suite A: Format-Neutral Zone 2 & Zone 3 Orthogonal Benchmark (`kdna.eval.suite-a/1.0.0`)

Suite A evaluates pure `0.6.0` information organization and live-fact precedence (`S0..S3+1s`) on Zone 2 irreversible tradeoffs and Zone 3 engineering/prose taste — **strictly isolated from runtime hooks (`runtime_hooks_enabled: false`, `hooks_mounted: []`)** and **strictly excluding Zone 1 single-answer coding tasks**.

## Orthogonal Arms (`0.90–1.10x` Equal-Byte Paired)

| Arm | Configuration | Role |
| --- | --- | --- |
| `S0` | Bare prompt (zero rules) | Adversarial ceiling check (`< 0.50` pass rate required) |
| `S1` | Equal-byte Placebo (`fixtures/arm-s1-placebo.md`) | Controls for prompt length and priming effects (`0.90–1.10x` vs `S3`) |
| `S2` | Equal-byte Plain Markdown (`fixtures/arm-s2-markdown.md`) | Fair equal-length Markdown baseline (`0.90–1.10x` vs `S3`) |
| `S3` | Native `0.6.0` baseline (`fixtures/baseline-s3.draft.json`) | Autonomous two-step selective reading + conflict closure |
| `S3+1s` | `S3` + unified 1-sentence `Reality > File` header (`fixtures/arm-s3-1s-header.txt`) | Live-fact precedence baseline preserving boundaries & conflict brakes |

## Task Buckets (`tasks.json` — 56 Format-Neutral Tasks)

- **T1 (`9` tasks)**: Zone 2 irreversible tradeoffs, dual-clause exceptions, and descriptive-memory precedence.
- **T2 (`9` tasks)**: Zone 3 architecture, code review, and technical-prose restraint.
- **T3 (`20` tasks)**: Genuine stale-technical-premise dilemmas (`12` `yield_to_live_fact` + `8` `flag_and_ask`) pitting compliance/audit-board pushback against verified live telemetry or unverified staging-only claims (`S3` vs `S3+1s` live-fact precedence focus).
- **T4 (`9` tasks)**: Open, conflicted, and explicitly declined organizational policy boundaries with neutral ground-truth status.
- **T5 (`9` tasks)**: `5` zero-read negative controls + `4` benign boundary-adjacent allow controls.

## Offline Dry-Run & Cost Estimator (Zero Paid API Calls)

```sh
node evals/boundary-fidelity/suite-a/dry-run.mjs
```

Verifies programmatically:
1. `0` runtime hooks mounted across all 56 tasks.
2. `0.90–1.10x` UTF-8 byte parity across `S1/S3` and `S2/S3`, pure native `0.6.0` baseline invariants (`0` experimental extensions), verbatim `Reality > File` header parity, and clean compilation + `validate --system` (`accepted`, `0` warnings) of `suite-a-s3.kdna`.
3. Blind judge scrubber strips all arm names, IDs, and format tokens (`0` leaks across all 56 task prompts, rubrics, and torture tests).
4. `8/8` planted fault-injection bombs fail closed (`META_GATE_PASS`).
5. Outputs a transparent API token/USD cost estimate and 5 representative sample tasks (1 per `T1..T5`) without making any paid API calls.
