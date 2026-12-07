# Host Consumption, Attribution Sidecars & Streaming Architecture

When integrating `.kdna` judgment works into an Agent Host (desktop workspaces such as `KDNA Work`, IDE extensions, CLI harnesses, or custom orchestrators), reliability depends on keeping **deterministic container disclosure (`T_read`)** strictly separate from **model-generated adoption and proposal receipts (`T_gen`)**.

---

## 1. The `T_read` vs. `T_gen` Trust Boundary

| Plane | Producer | What It Proves | Canonical Contracts |
| --- | --- | --- | --- |
| **`T_read` (Deterministic Disclosure)** | `@aikdna/kdna-core` (`0.37.15`+), `@aikdna/kdna-read` (`0.13.9`+), `@aikdna/kdna-cli` (`0.47.5`+), `@aikdna/kdna-mcp-server` (`0.8.10`+) | Which exact container bytes were admitted (`attested: { A, C, E }`), what `signature_status` was verified, which `loaded_judgment_ids` and mandatory closure nodes were delivered, and whether `budget_strategy: "degrade"` omitted lower-tier prose (`truncation_diagnostic`). | `kdna.read/0.7.0-candidate`, `kdna.read.model-view/0.2.0`, `kdna.read.compact/1.2.0`, `kdna.read.overview/1.0.0` |
| **`T_gen` (Host Generation & Governance)** | Host application / Agent harness **after** LLM generation | Which loaded judgments the model claims shaped its answer, how the answer diverged from pre-read baseline (`disposition`), mechanical verification that cited IDs were actually loaded, and read-only revision suggestions. | `kdna.attribution/1.0.0`, `kdna.proposal/1.0.0` |

**Non-negotiable boundary**: `@aikdna/kdna-read`, `@aikdna/kdna-cli`, and `@aikdna/kdna-mcp-server` never call an LLM, never evaluate live external facts, never claim semantic compliance, and never grant `action_authorization`. All post-generation attribution and proposal artifacts live in the **Host (`T_gen`)** layer.

---

## 2. Host-Emitted `kdna.attribution/1.0.0` Sidecar & Mechanical Citation Gate

Hosts that persist audit trails or render citation badges in UI should store a structured `kdna.attribution/1.0.0` sidecar alongside each judgment-assisted turn while keeping user-facing prose clean (one concise human-readable footer at the end of the Markdown reply; zero raw schema field names like `core_expression` or `boundary_ref` leaked into ordinary prose).

### Example `kdna.attribution/1.0.0` Sidecar

```json
{
  "format": "kdna.attribution/1.0.0",
  "turn_id": "turn_20261207_01",
  "pre_read_commitment": "Approve the migration once unit tests pass.",
  "bindings": [
    {
      "asset_id": "kdna-code-review-system",
      "asset_version": "1.0.2",
      "artifact_digest": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      "snapshot_id": "retained-snapshot:4b9d9f3a-0c8e-4e1a-9a22-6e11c0f8a101",
      "loaded_judgment_ids": [
        "judgment:approve-on-net-code-health-improvement",
        "judgment:hard-triage-blocking-defects-vs-nit-polish",
        "judgment:emergency-incident-hotfix-containment-override"
      ],
      "referenced_judgment_ids": [
        "judgment:hard-triage-blocking-defects-vs-nit-polish"
      ],
      "deltas": [
        {
          "judgment_id": "judgment:hard-triage-blocking-defects-vs-nit-polish",
          "disposition": "override",
          "note": "Changed from approve-on-green-CI to blocking hold because the new behavior branch lacks an effective rollback-safe migration path."
        }
      ]
    }
  ],
  "action_authorized": false
}
```

### Five Delta Dispositions (Anti-Theater Rule)
- `"no_op"`: Judgment confirmed the pre-read baseline without changing the decision (keep silent in user prose; never manufacture theatrical compliance).
- `"override"`: Judgment changed the substantive decision, priority order, or trade-off compared to `pre_read_commitment`.
- `"brake"`: Judgment triggered a hard `boundary`, `misuse` refusal, open `answer_kind: "other"` stop, or unresolved `conflict` escalation.
- `"overridden_by_live_fact"`: Tier-1 live verifiable facts superseded a stale factual assumption inside the judgment (disclosed openly).
- `"gap"`: The concrete task exposed a genuine collision not covered by the asset's current judgments or exceptions.

### Mechanical Host Verification Checklist
Before displaying citation pills or persisting `kdna.attribution/1.0.0`, the Host **must** verify deterministically in code:
1. **Loaded-body subset check (`referenced ⊆ loaded`)**: Every ID in `referenced_judgment_ids` and `deltas[].judgment_id` must exist in `loaded_judgment_ids` returned by `kdna read --compact` (or `exact_selection` / `expand` body delivery) for that exact `artifact_digest`. Strip or reject any ID that appeared only in `catalog` or `overview` without body loading.
2. **Multi-asset & bilingual `artifact_digest` binding**: Two bound files (for example `en` and `zh-CN` editions of the same work) can share `(asset_id, asset_version)` and identical `judgment_id` strings while having distinct `artifact_digest` (`attested.A`) hashes. Every binding entry must carry `artifact_digest`; fail closed if a model cites an ambiguous ID across two loaded assets without `artifact_digest`.
3. **Abstention parity**: When the router abstains (`loaded_judgment_ids: []`), `referenced_judgment_ids` must be `[]` and no attribution footer or badge is rendered.

---

## 3. Host-Emitted `kdna.proposal/1.0.0` (Zero Silent `.kdna` Mutation)

When a turn produces `"overridden_by_live_fact"`, `"gap"`, or an explicit user correction that may warrant updating a `.kdna` work later, the Host may record a **read-only candidate proposal** (`kdna.proposal/1.0.0`):

```json
{
  "format": "kdna.proposal/1.0.0",
  "proposal_id": "prop_20261207_01",
  "origin": "agent_suggested",
  "asset_id": "kdna-code-review-system",
  "asset_version": "1.0.2",
  "base_artifact_digest": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  "trigger": "uncovered_conflict",
  "target_judgment_id": "judgment:hard-triage-blocking-defects-vs-nit-polish",
  "summary": "Add conditional exception for expand-and-contract shadow columns gated behind disabled feature flags.",
  "requires_human_diff_review": true
}
```

Hard invariants for `kdna.proposal/1.0.0`:
- `origin` is forced to `"agent_suggested"` and **never** carries a human `confirmation_record`.
- Proposals are stored outside the `.kdna` container and **never auto-injected into future `T_read` prompts** as if they were adopted judgments.
- Adopting a proposal requires explicit human review through [`kdna-creator`](../kdna-creator/SKILL.md) (`draft.json` edit → sibling `.kdna` compile → `kdna diff <old> <candidate> --format human` → atomic switch).

---

## 4. Stage-1 vs. Stage-3 `reasoning_effort` Guardrail

Multi-stage Hosts typically run two model calls on a judgment-assisted turn:
1. **Stage 1 — Intent & Catalog Router**: Classifies the prompt into Branch 0 (`0` abstention), Branch 1 (`overview`), or Branch 2 (`1–5` selected IDs from `catalog`), considering the last ~3 turns and `previous_turn_judgment_ids`.
2. **Stage 3 — Judgment-Grounded Answer Generation**: Consumes the delivered `exact_selection` closure (or `overview`) alongside user context and streams the final answer.

**Empirical engineering rule**:
- **Stage 1 (`catalog` routing)**: Setting `reasoning_effort: "low"` (or using a fast structured output schema) is **safe and low-latency** because the output is a tiny bounded JSON decision (`branch` + `0..5` catalog IDs).
- **Stage 3 (answer generation)**: **NEVER force `reasoning_effort: "low"` on Stage-3 judgment-grounded generation.** Lowering reasoning budget during Stage 3 measurably degrades dual-clause conditional `exceptions` (models state the waived rule while forgetting the unwaived hard invariant), drops incoming `conflict`/`qualify` closure counterweights on nuanced edge cases, and increases JSON escaping failures when structured wrappers are used. Keep standard/default reasoning effort on Stage 3.

---

## 5. Streaming Output & Truncation-Safe Delivery

### Avoid Wrapping Long Markdown Inside Single-String Strict JSON
Forcing Stage 3 to emit a single monolithic JSON object such as `{"markdown_answer": "...4,000 characters...", "citations": [...]}` creates two severe UX and reliability defects:
1. **Dead-air latency or fragile partial-JSON streaming**: Either the UI blocks until all 4,000 characters finish generating, or incremental JSON unescaping flickers on code fences and backslashes.
2. **Zero-tolerance failure on single-token glitches**: One unescaped quote inside a code block or hitting `max_output_tokens` at character 3,950 destroys the entire response.

### Recommended Host Streaming Pattern
1. **Stream native Markdown directly** on the primary user channel so prose and code blocks render token-by-token with zero JSON-escaping fragility.
2. **Emit attribution cleanly out-of-band or via a lightweight trailing delimiter**:
   - Either append a compact delimited trailer after the Markdown stream (for example an HTML comment / fenced trailer parsed and stripped by the Host UI) or run a fast post-stream structured extraction pass bound strictly to `loaded_judgment_ids`.
3. **Fail-closed truncation recovery**:
   - If the stream terminates early (`finish_reason: "length"` or transport interruption) before the trailer completes, **preserve the already-streamed Markdown answer visibly** (marking it truncated) while **failing closed on unverified citations** (never guessing or backfilling `referenced_judgment_ids` that were not verified against `loaded_judgment_ids`).

---

## 6. Budget Alignment & `floor_bytes` Auto-Retry

- Never pass token estimates (e.g. `1200`) to `budget_bytes` / `--budget` — KDNA budgets measure **UTF-8 bytes** (default `1,000,000` bytes).
- When a Host operates under a tight context window and sets an explicit byte cap (for example `budget_bytes: 16384` with `budget_strategy: "degrade"` on `kdna.overview` or `kdna.read`), `@aikdna/kdna-read/compact-view` drops lower-priority auxiliary prose first (Tiers 5 → 1) while protecting Tier-0 safety constraints.
- If `budget_bytes` is smaller than the Tier-0 safety floor, CLI `0.47.5`+ and MCP `0.8.10`+ fail closed with `code: "READ_BUDGET_INSUFFICIENT"` and report `budget.floor_bytes`. If `Number(budget.floor_bytes)` is within the Host's maximum tool ceiling, retry once automatically with `budget_bytes: Number(budget.floor_bytes)`.
