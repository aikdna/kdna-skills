# Track A Author Polishing Companion (`evals/polishing-eval/`)

> **Track Watermark Notice**: This toolkit is strictly **Track A (`track_a_internal_polishing`)** for internal author draft iteration and blind qualitative polishing (`rl09_public_benchmark_eligible: false`, `eval_only_never_train: true`). It is **not** a public scientific benchmark and MUST NOT be published as superiority proof without a full Track B matched-control evaluation (equal-byte `[0.90, 1.10]` Markdown baseline with identical `Reality > File` framing, heterogeneous 3rd-family blind judge, and statistical significance `p < 0.05`).

## Why Track A Exists Alongside `kdna test --suite`

- **`kdna lint` + `kdna test --suite`** enforce deterministic, offline structural, closure, and clean-language invariants (`CRAFT_CHECKED`), but cannot observe how live frontier models behave under cold-start two-step reading (`catalog` → autonomous ID selection → `exact_selection`).
- **Track A Author Polishing** stays **100% outside the offline `kdna` CLI** (zero external npm dependencies, zero LLM SDKs, zero committed API keys) so authors can iteratively compare `bare` (Arm 0) vs. `prior` (Arm 1) vs. `candidate` (Arm 2) across **≥ 2 heterogeneous model families** before Stage 4 `HUMAN_APPROVED` sign-off.

## Five Enforced Integrity Guardrails (`validate-polishing-run.mjs`)

1. **Strict Track A Watermarking**:
   - Requires `track === "track_a_internal_polishing"`, `rl09_public_benchmark_eligible === false`, and `eval_only_never_train === true`.
   - Any Track A run attempting to claim `rl09_public_benchmark_eligible: true` fails closed (`POLISHING_RL09_PUBLIC_CLAIM_FORBIDDEN`).
2. **`baseline_mode` Honesty Guard**:
   - Requires an explicit `baseline_mode`:
     - `"stateless_http_bare"`: Direct stateless HTTP API calls carrying only the raw prompt (zero coding-agent harness prompts, zero workspace files, zero MCP tool lists). Fails closed (`POLISHING_BARE_BASELINE_CONTAMINATED`) if `harness_name` / `harness_tools` are present, `system_prompt_chars` exceeds the bare cap (`1,200` chars), or bare-arm `input_tokens` are massively inflated relative to the prompt length (catching accidental coding-agent harness runs with 20k–30k input tokens mislabeled as bare baselines).
     - `"harness_delta_only"`: Explicit disclosure that runs executed inside an interactive agent harness; measures within-harness delta only and may never be labeled a bare model baseline.
3. **Mandatory Out-of-Domain Negative Controls (`[]`) & Non-Oracle Step-1 → Step-2 Parity**:
   - Requires **`>= 2` distinct out-of-domain prompts** declaring `out_of_domain: true` and `expected_selection: []`, and measures false-positive over-recall rate across arms and models.
   - Enforces `step2.selected_ids == parseStep1Selection(step1.raw_output)` on 100% of KDNA-armed runs (`POLISHING_STEP1_STEP2_MISMATCH`) and fails closed on any fabricated judgment ID absent from the arm's `catalog_ids` (`POLISHING_HALLUCINATED_JUDGMENT_ID`).
4. **Negation-Aware Banlist / Jargon Scanner**:
   - Scans model responses for author-configured internal jargon or cliché phrases while recognizing immediate pre-context negation cues within the same clause:
     - **Chinese**: `不太`, `并非`, `而非`, `不是`, `不要`, `不用`, `无需`, `避免`, `切忌`, `禁止`, `绝不`, `决不`, `从不`, `毫不`, `并不`, `别` (excluding intensifier `特别`), `不` (excluding `无不` / `不得不`).
     - **English**: `not` (excluding `not only`), `never`, `avoid`, `avoiding`, `don't`, `do not`, `doesn't`, `does not`, `didn't`, `did not`, `won't`, `will not`, `shouldn't`, `should not`, `cannot`, `can't`, `without`, `rather than`, `instead of`, `stop`, `no`.
   - Negated hits (e.g., `"给出一个不太顺耳的判断"`) are classified as **`negated_review_slice`** for human review instead of blind regex failures, while unnegated hits (e.g., `"哪怕对方爱听顺耳的话"` or a new clause after a period `"Do not stop there. Use synergy now."`) fail closed as **`banlist_violation`**.
5. **Verbatim Human Review Slice Exporter**:
   - Emits compact JSON + Markdown verbatim slices (`±60` surrounding characters, never summarized or paraphrased) for every `banlist_violation`, every `negated_review_slice`, and every negative-control outcome so humans inspect actual wording directly.

## Usage (Offline CI & Optional Live Stateless HTTP)

```sh
# 1. Run 100% offline deterministic dry-run against the template suite (zero API keys)
node evals/polishing-eval/run-polishing-eval.mjs --dry-run

# 2. Validate an existing polishing run JSON and print verbatim human review slices
node evals/polishing-eval/run-polishing-eval.mjs --validate ./my-run.json --format markdown

# 3. Validate directly via validate-polishing-run.mjs and write Markdown review slices to disk
node evals/polishing-eval/validate-polishing-run.mjs ./my-run.json --slices-out ./review-slices.md

# 4. Run live stateless HTTP polishing (zero SDKs; uses built-in Node 22 fetch + local kdna CLI)
#    Set provider API keys in environment variables referenced by your copied suite.json
node evals/polishing-eval/run-polishing-eval.mjs --suite ./my-suite.json --live --out ./my-run.json --slices-out ./review-slices.md

# 5. Run the deterministic unit & negative-control test suite
node --test evals/polishing-eval/polishing-eval.test.mjs
```
