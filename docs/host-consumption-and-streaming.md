# Host Consumption, Attribution Sidecars & Streaming Architecture

When integrating `.kdna` judgment works into an Agent Host (desktop workspaces such as `KDNA Work`, IDE extensions, CLI harnesses, or custom orchestrators), reliability depends on keeping **deterministic container disclosure (`T_read`)** strictly separate from **model-generated adoption and proposal receipts (`T_gen`)**.

---

## 1. The `T_read` vs. `T_gen` Trust Boundary

| Plane | Producer | What It Proves | Canonical Contracts |
| --- | --- | --- | --- |
| **`T_read` (Deterministic Disclosure)** | `@aikdna/kdna-core` (`0.39.3`), `@aikdna/kdna-read` (`0.16.0`), `@aikdna/kdna-cli` (`0.50.0`), `@aikdna/kdna-mcp-server` (`0.12.0`) | Which exact container bytes were admitted (`attested: { A, C, E }`), what `signature_status` was verified, which `loaded_judgment_ids` and mandatory closure nodes were delivered (plus `folded_transitive_judgments` when opt-in `--max-inline-brake-hops` is enabled in `Read 0.16.0` / `CLI 0.50.0`), and whether `budget_strategy: "degrade"` omitted lower-tier prose (`truncation_diagnostic`). | `kdna.read/0.7.0-candidate`, `kdna.read.model-view/0.2.0`, `kdna.read.compact/1.2.0`, `kdna.read.overview/1.0.0` |
| **`T_gen` (Host Generation & Governance)** | Host application / Agent harness **after** LLM generation (`@aikdna/kdna-cli@0.50.0` `./sidecars`) | Which loaded judgments the model claims shaped its answer (`claim_basis`), how the answer diverged from pre-read baseline (`5`-state `disposition`), mechanical verification that cited IDs were actually loaded, and read-only `RFC-0023` non-destructive revision proposals. | `kdna.attribution/1.0.0`, `kdna.proposal/1.0.0` |

**Non-negotiable boundary**: `@aikdna/kdna-read`, `@aikdna/kdna-cli` (`read`), and `@aikdna/kdna-mcp-server` never call an LLM, never evaluate live external facts, never claim semantic compliance, and never grant `action_authorization`. All post-generation attribution and proposal sidecars live in the **Host (`T_gen`)** layer.

---

## 2. Host-Emitted `kdna.attribution/1.0.0` Sidecar & Mechanical Citation Gate

Hosts that persist audit trails or render citation badges in UI store a closed-schema `kdna.attribution/1.0.0` sidecar (`additionalProperties: false` at every level) alongside each judgment-assisted turn while keeping user-facing prose clean (one concise human-readable footer at the end of the Markdown reply when judgments materially shaped the decision; zero raw schema field names like `core_expression` or `boundary_ref` leaked into ordinary prose).

### Closed-Schema `kdna.attribution/1.0.0` Example

```json
{
  "schema": "kdna.attribution/1.0.0",
  "trace_id": "trace_20261207_01",
  "claim_basis": "model_self_reported",
  "created_at": "2026-12-07T12:00:00Z",
  "prior_intent": "Approve the migration PR once unit tests turn green.",
  "bindings": [
    {
      "asset_id": "asset:kdna-code-review-system",
      "asset_uid": "uid:kdna-code-review-system",
      "asset_version": "1.0.2",
      "artifact_digest": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      "request_id": "req_read_01",
      "snapshot_id": "retained-snapshot:4b9d9f3a-0c8e-4e1a-9a22-6e11c0f8a101",
      "loaded_judgment_ids": [
        "judgment:approve-on-net-code-health-improvement",
        "judgment:hard-triage-blocking-defects-vs-nit-polish",
        "judgment:emergency-incident-hotfix-containment-override"
      ]
    }
  ],
  "events": [
    {
      "event_id": "ev_01",
      "disposition": "override",
      "judgment_ids": [
        "judgment:hard-triage-blocking-defects-vs-nit-polish"
      ],
      "artifact_digest": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      "prior_intent": "Approve the migration PR once unit tests turn green.",
      "delta_summary": "Changed from approve-on-green-CI to blocking hold because the new behavior branch lacks an effective rollback-safe migration test."
    }
  ],
  "action_authorized": false
}
```

### Five Delta Dispositions (Anti-Theater Rule)
- `"no_op"`: Judgment confirmed the pre-read baseline without changing the decision (keep silent in user prose; never manufacture theatrical compliance).
- `"override"`: Judgment changed the substantive decision, priority order, or trade-off compared to `prior_intent` (`delta_summary` required).
- `"brake"`: Judgment triggered a hard `boundary`, `misuse` refusal, open `answer_kind: "other"` stop, or unresolved `conflict` escalation (`delta_summary` required).
- `"overridden_by_live_fact"`: Tier-1 live verifiable facts (`#26`) superseded a stale factual premise inside the judgment (`delta_summary` required; `live_fact` recommended; eligible for deterministic `kdna.proposal/1.0.0` export).
- `"gap"`: The concrete task exposed a genuine collision not covered by the asset's current judgments or exceptions (`delta_summary` and `counterexample` required; `judgment_ids` may be `[]` when no loaded judgment covers the collision; eligible for `kdna.proposal/1.0.0` export).

### Mechanical Host Verification Checklist (`@aikdna/kdna-cli/sidecars` & `kdna attribution-check`)
Before displaying citation pills or persisting `kdna.attribution/1.0.0`, verify deterministically in code (via `validateAttributionTrace(trace, receipts)` from `@aikdna/kdna-cli/sidecars` or `kdna attribution-check` in `CLI 0.50.0`):
1. **Loaded-body subset check (`event.judgment_ids ⊆ binding.loaded_judgment_ids`)**: Every ID cited in `events[].judgment_ids` must exist in `loaded_judgment_ids` returned by `kdna read --compact` (or `exact_selection` / `expand` body delivery) for that exact `artifact_digest`. Reject any ID that appeared only in `catalog`, `overview`, or `folded_transitive_judgments` without inline body delivery.
2. **Multi-asset & bilingual `artifact_digest` binding**: Two bound files (for example `en` and `zh-CN` editions of the same work) can share `(asset_id, asset_version)` and identical `judgment_id` strings while having distinct `artifact_digest` (`attested.A`) hashes. `bindings[]` forbids duplicate `(asset_id, artifact_digest)` pairs, and multi-asset traces fail closed whenever an event omits `artifact_digest` across ambiguous bindings.
3. **Abstention parity**: When the router abstains (`loaded_judgment_ids: []`), no non-`gap` event may cite any judgment ID and no attribution footer or badge is rendered.

---

## 3. Host-Emitted `kdna.proposal/1.0.0` (`RFC-0023` Non-Destructive External Proposals — Zero Silent `.kdna` Mutation)

When an attribution trace records `"overridden_by_live_fact"` or `"gap"` (or a human explicitly requests capturing a revision candidate), the Host or CLI (`compileProposalsFromAttribution` / `kdna proposal-pack` in `CLI 0.50.0`) emits a **read-only external proposal envelope** (`kdna.proposal/1.0.0`):

```json
{
  "schema": "kdna.proposal/1.0.0",
  "proposal_id": "prop_20261207_01",
  "created_at": "2026-12-07T12:00:05Z",
  "base_asset": {
    "asset_id": "asset:kdna-code-review-system",
    "asset_uid": "uid:kdna-code-review-system",
    "asset_version": "1.0.2",
    "artifact_digest": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
  },
  "provenance": {
    "source_label": "agent_suggested",
    "trace_id": "trace_20261207_01",
    "event_ids": [
      "ev_01"
    ],
    "generator": "kdna-host-sidecar"
  },
  "auto_apply_allowed": false,
  "target_version": "1.0.3",
  "summary": "Clarify blocking hold criteria for expand-and-contract shadow columns lacking rollback tests.",
  "rationale": "Observed recurring migration review ambiguity when shadow columns ship behind disabled flags without down-migration coverage.",
  "operations": [
    {
      "op": "update",
      "id": "judgment:hard-triage-blocking-defects-vs-nit-polish",
      "append_boundaries": [
        "Do not classify missing rollback tests on schema-altering migrations as non-blocking nit polish, even behind disabled feature flags."
      ],
      "counterexample": "A feature-flagged shadow column without a tested rollback script blocked emergency rollback during a subsequent deploy."
    }
  ]
}
```

### Hard Invariants for `kdna.proposal/1.0.0` (`RFC-0023` Non-Destructive External Proposals)
- `provenance.source_label` is locked to `"agent_suggested"` and **forbids any `confirmation_record` / `confirmed_by` / `to_label` authority field** anywhere in the envelope.
- `auto_apply_allowed` is locked to `false`; `operations` is bounded to `1..32` `draft-patch`-compatible entries; every string field is bounded to `<= 4000` characters.
- Proposals live strictly outside the `.kdna` container and are **never auto-injected into future `T_read` prompts** as if they were adopted author stance.

### End-to-End Verification, Patching & Atomic Activation (`@aikdna/kdna-cli@0.50.0`)

```sh
# 1. Mechanically verify T_gen attribution against the exact T_read receipt(s)
kdna attribution-check attribution.json --receipt read-receipt.json --format human

# 2. Deterministically pack overridden_by_live_fact / gap events into kdna.proposal/1.0.0
kdna proposal-pack --from-attribution attribution.json --output proposal.json --format human
kdna proposal-check proposal.json --format human

# 3. After human Adopt/Revise review, apply the proposal to draft.json and build a sibling candidate
kdna draft-patch draft.json --patch proposal.json --output next.draft.json
kdna create --draft next.draft.json --output active.candidate.kdna --allow-create

# 4. Inspect semantic diff for explicit human sign-off
kdna diff active.kdna active.candidate.kdna --format human

# 5. Atomically activate candidate (exclusive lock, pre-switch --expect-a guard, 0400 archive, atomic rename)
kdna activate active.candidate.kdna --target active.kdna \
  --expect-a sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08 --format human

# 6. Instant rollback to immutable archive if needed
kdna activate --restore .kdna-archive/kdna-code-review-system-1.0.2-9f86d081884c.kdna \
  --target active.kdna --format human
```

---

## 4. Stage-1 vs. Stage-3 `reasoning_effort` Guardrail

Multi-stage Hosts typically run two model calls on a judgment-assisted turn:
1. **Stage 1 — Intent & Catalog Router**: Classifies the prompt into Branch 0 (`0` abstention), Branch 1 (`overview`), or Branch 2 (`1–5` selected IDs from `catalog`), considering the last ~3 turns and per-asset `previous_turn_judgment_ids`.
2. **Stage 3 — Judgment-Grounded Answer Generation**: Consumes the delivered `exact_selection` closure (or `overview`) alongside user context and streams the final answer.

**Empirical engineering rule**:
- **Stage 1 (`catalog` routing)**: Setting `reasoning_effort: "low"` (or using a fast structured output schema) is **safe and low-latency** because the output is a tiny bounded JSON decision (`branch` + `0..5` catalog IDs).
- **Stage 3 (answer generation)**: **NEVER force `reasoning_effort: "low"` on Stage-3 judgment-grounded generation.** Lowering reasoning budget during Stage 3 measurably degrades dual-clause conditional `exceptions` (models state the relaxed operational gate while dropping the never-waivable safety invariant), drops incoming `conflict`/`qualify` closure counterweights on nuanced edge cases, and increases JSON escaping failures when structured wrappers are used. Keep standard/default reasoning effort on Stage 3.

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
   - If the stream terminates early (`finish_reason: "length"` or transport interruption) before the trailer completes, **preserve the already-streamed Markdown answer visibly** (marking it truncated) while **failing closed on unverified citations** (never guessing or backfilling `judgment_ids` that were not verified against `loaded_judgment_ids`).

---

## 6. Budget Alignment, `floor_bytes` Auto-Retry & Dense-Graph Hop Folding

- Never pass token estimates (e.g. `1200`) to `budget_bytes` / `--budget` — KDNA budgets measure **UTF-8 bytes** (default `1,000,000` bytes).
- When a Host operates under a tight context window and sets an explicit byte cap (for example `budget_bytes: 16384` with `budget_strategy: "degrade"` on `kdna.overview` or `kdna.read`), `@aikdna/kdna-read/compact-view` drops lower-priority auxiliary prose first (Tiers 5 → 1) while protecting Tier-0 safety constraints.
- If `budget_bytes` is smaller than the Tier-0 safety floor, CLI `0.50.0` and MCP `0.12.0` fail closed with `code: "READ_BUDGET_INSUFFICIENT"` and report `budget.floor_bytes`. If `Number(budget.floor_bytes)` is within the Host's maximum tool ceiling, retry once automatically with `budget_bytes: Number(budget.floor_bytes)`.
- On dense multi-edge judgment graphs (`Read 0.16.0` / `CLI 0.50.0`), Hosts may opt into `--max-inline-brake-hops 1` on `kdna read --compact` so selected judgments (`0` hop) and direct `1`-hop `conflict`/`qualify`/`support` brakes remain inline in `loaded_judgment_ids`, while `>= 2`-hop transitive peers fold into `folded_transitive_judgments: [{ id, focus, hop, handle_id }]` without altering `CanonicalIR` or `ir_digest`.
