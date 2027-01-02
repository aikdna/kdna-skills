# Human + Agent Co-Creation Craft Playbook (Native `0.6.0`)

This reference expands the procedural craft behind [`SKILL.md`](../SKILL.md) for turning lived experience, authored works, or compared reference materials into high-signal native `0.6.0` `.kdna` assets using `@aikdna/kdna-cli@0.50.0` (compatible with `0.49.2+`). It encodes interaction discipline and anti-distortion safeguards without replacing Core's structural authority or introducing numerical quality scores.

---

## 1. Scope Split, Tier Calibration & 4-Factor Diagnostics

### Expand vs. Isolate a New Asset
Before adding judgments to an existing `.kdna` file, ask whether they govern the **same recurring decision domain**:
- **Expand** when new judgments refine priorities, boundaries, or exceptions inside the same domain and reader expectation.
- **Isolate into a separate `.kdna` asset** when combining unrelated domains would pollute `catalog` selection on ordinary tasks.
- **Elevate live cross-domain collisions**: When two otherwise valid domains collide in practice (for example, personal writing taste vs. legal compliance), do not quietly bury one inside the other — record the arbitration priority as an explicit issue (or dedicated precedence asset).

### Tier Calibration (No Uniform Quality Ruler)
A 4-rule aesthetic preference file and a 60-rule domain system do **not** share one structural ruler:

| Tier | Typical Size & Use | Required Craft Elements | Avoid Over-Engineering |
| --- | --- | --- | --- |
| **Tier 1 — Light / Taste** | 1–15 judgments (personal taste, writing voice, weekly cadence, quick team habits) | Sharp `focus`, non-platitude `statement`, concrete `applies_when`, explicit `boundaries` | Do **not** force `sections`, `relationships`, `worldview`, `value_order`, or fabricated `method` roles. Leave optional arrays empty. |
| **Tier 2 — Domain Playbook** | 10–25 judgments (code review, editorial SOP, hiring rubric, negotiation playbook; cap focused operational playbooks at `<= 16–20` root-cause judgments) | Tier 1 + `creator`, `value_order`, selective `relationships` (`conflict`/`qualify` brakes + `complement` links), `exceptions`, `misuse` | Add edges only where genuine tension or qualification exists; merge symptom-level duplicates via 4-layer root-cause triage. |
| **Tier 3 — Complex System / Multi-Source Work** | 25+ judgments or multi-source corpus (comprehensive domain methodologies, multi-work corpora, literature syntheses) | Tier 2 + `sections`, `worldview`, `sources` + `source_refs`, `.kdna-work/` staging, Stage A -> Stage B layered human review | Never treat `.kdna` as a prose "book" or runtime checklist: `sections` are reading chapters, not execution steps; preserve undecided questions honestly (`answer_kind: "other"`). |

### Single-File Size Ceiling & Protected Plaintext Budget (`16 MiB` / `~12 MiB`)
All native desktop and mobile clients enforce a unified **`16 MiB` (`16,777,216 B`) single-file `.kdna` ceiling**. Because password-protected envelopes (`kdna protect`, `kdna.envelope.aead` AES-256-GCM) Base64-encode the encrypted payload (`~1.33×` expansion plus envelope headers), authors intending to password-protect an asset should budget plaintext CBOR container size to **`~12 MiB` or less** so the protected `.kdna` artifact remains safely within the `16 MiB` client ceiling.

### Four-Factor Failure Diagnosis
When an Agent produces a poor result using a `.kdna` asset, diagnose which of four distinct factors failed before rewriting the asset:
1. **Distorted saving**: The `.kdna` file omitted a boundary, mangled the author's priority, or flattened provenance.
2. **Retrieval / condition matching**: `focus` or `applies_when` was too vague or jargon-heavy for Step-1 `catalog` selection.
3. **Uncovered trade-off**: The real task exposed a new collision the author had not yet decided.
4. **Agent execution capability**: The right judgments arrived intact, but the model failed to follow them under task complexity.

---

## 2. Three Co-Creation Paths & Distinct Confirmation Contracts

| Path | CLI Scaffold | Discovery Rhythm | Confirmation Contract (CRITICAL) |
| --- | --- | --- | --- |
| **Works (`works`)** | `kdna init --mode works --output draft.json` | Read all user-authorized files first. Extract judgments forward (`Q -> A`) or backward (`rule/conclusion -> Q`), verbatim `reasons` (verified by whitespace-normalized exact substring match against source files; `0` fabricated quotes), and concrete `example` cases. Interview **only** on live collisions or missing stop-boundaries. | Confirm **fidelity to the author's current stance** (superseding outdated drafts cleanly via authority hierarchy). |
| **Interview (`interview`)** | `kdna init --mode interview --output draft.json` | Track the **6-Probe Completeness Matrix** (§2A). In **live `interview` turns only**, ask **1 focused open scenario dilemma per turn** in **`<= 2–3` short sentences** (*"Tell me about the last time these two priorities pulled against each other — which one gave way first?"*). **Ban `Option A / Option B` multiple-choice questionnaires**. Stop interviewing once priorities and brakes are clear. | Confirm **Stage A naked topic list** first, then **concrete slices, priority order, and stop-boundaries** in plain language. |
| **Research (`research`)** | `kdna init --mode research --output draft.json` | Check **SPDX `-ND` (No-Derivatives)** license gates before `derived_from` adaptation (§2B). Compare external papers/standards (`evidence_analysis`) or synthesize an authorized reference corpus. Separate `creator` (holder/compiler) from original `sources` (`source_refs`). Keep unchosen candidates as `discuss` materials or open `answer_kind: "other"` judgments. | **NEVER ask non-experts to certify domain truth.** Confirm **material scope, route preference, and adoption boundaries** — and state explicitly that cited claims belong to their `sources`, not the holder's lived experience. |

### 2A. 6-Probe Completeness Matrix & Live Interview Rhythm (`interview` Mode Only)

Track six orthogonal slots internally for each load-bearing judgment before moving from elicitation to compilation:
1. **`focus + statement`**: What concrete trade-off question is settled, what wins, and what accepted cost loses?
2. **`example + reasons`**: What real incident, failure, or benchmark anchored this rule (distinguishing observed experience from illustrative examples)?
3. **`method`**: Which of the 16 formation methods actually produced it (`experience`, `tradeoff`, `evidence_analysis`, `feeling`, or honest `other`)?
4. **`applies_when`**: Which actor, task slice, and operating phase (`prep` / `review` / `live`) activate it?
5. **`boundaries + exceptions`**: Where does it stop applying (`boundaries`), and what verified condition relaxes or replaces that limit (`exceptions`: `When:` + `waive` / `replace_boundary`)?
6. **`misuse`**: How do people or Agents commonly misapply or over-extrapolate this rule?

**First-Person Three Questions (Interview & Stage A/B Review Probes)**:
Beyond generic preference prompts, anchor high-leverage judgments with three first-person probes (still asking at most 1 focused question per live `interview` turn):
1. **Desired feel & taste**: *"What did you want the work or outcome to feel like — and what subtle failure would immediately ruin it?"* Grounds lived aesthetic and taste (`feeling`, `preference`, `value_order`, contrastive `example`, `misuse[]`) without reducing a living person to a static aesthetic archetype label (see [taste-and-design-md.md](taste-and-design-md.md)).
2. **Non-negotiable stop-boundaries & escalation thresholds**: *"Where do you refuse to cross a line even under pressure — what missing signal should trigger an alert, and when should an assistant act quietly versus stop and escalate to you?"* Grounds hard `boundaries`, negative-silence cues (an expected signal that failed to occur), and quiet-execution vs. human-escalation thresholds.
3. **Lived trade-off & invalidation trigger**: *"What real trade-off or past scar taught you this rule — and what concrete counterexample or live evidence would overturn or recalibrate it?"* Grounds real `experience`, conditional `exceptions`, and explicit `reasons[].role = "calibration"` invalidation cues (§5E).

**Scope of turn-length caps**:
- **Live `--mode interview` turns ONLY**: Keep Agent prompts to **1 open dilemma per turn** and **`<= 2–3` short sentences** so the human speaks in their own words instead of reading walls of text. **Never present `Option A / Option B / Option C` multiple-choice quizzes**, which manufacture synthetic consensus and erase the author's natural vocabulary.
- **Unconstrained in `works`, `research`, and Stage 4/5 review**: Never apply short-turn sentence caps to multi-file skip inventories, Stage A/B review tables, `kdna review` proof sheets, or `kdna diff` audits — terminal coding agents must display complete inventories and diffs without truncation.

### 2B. Deterministic Verbatim Quote Check & SPDX `-ND` License Gate (`works` & `research`)

- **Deterministic verbatim quote verification**: Before attributing any direct quote or verbatim `reason` to an input file, run a whitespace-normalized exact substring check against the extracted UTF-8 source text. If a candidate quote is a paraphrase rather than an exact substring, rewrite it as an explicit synthesis/paraphrase (`provenance: "synthesis"`) instead of placing quotation marks around unverified text (`0` fabricated quotes).
- **SPDX `-ND` (No-Derivatives) license gate**: Before adapting or distilling external third-party works into a shareable `derived_from` `.kdna` asset, inspect the source work's license. If the source carries a No-Derivatives restriction (such as `CC-BY-ND-4.0` or `CC-BY-NC-ND-4.0`) and the user lacks explicit rightsholder permission, **stop before compiling a derivative `.kdna`** and advise linking/referencing external bibliographic metadata or restricting scope to authorized materials.

### 2C. Pure-Text Trace-First Taste Crystallization Workflow

When authors already have real behavioral traces — **`git diff` patches, PR review comments, document redlines, or incident postmortems** — extract concrete negative-first rejections *before* writing abstract positive principles:

1. **Pure-Text Trace Harvest (Zero Embedded Media)**: Read only user-authorized text traces (`git diff`, PR threads, redlines, postmortems). Never embed audio, video, or large binaries (`artifact_anchor` holds passive `{ media_type, digest, locator_note }` metadata only).
2. **Negative-First Guardrails Before Positive Generalization**:
   - First extract concrete rejection events: what draft/code was rejected (before), what replaced it (after), and the exact taste or safety delta (`>= 12` non-placeholder characters).
   - Group recurring rejections into root-cause judgments with explicit `boundaries`, `exceptions`, and `misuse`. Reject unbraked platitudes lacking boundaries, exceptions, or misuse (`KDNA_LINT_UNBRAKED_PLATITUDE`).
3. **Pure Native `0.6.0` Authoring Craft (Zero Extra Container Schema)**:
   - Record contrastive before/after taste samples directly inside native `0.6.0` `judgments[].example` (`{ summary, context, input, application, result }`, showing rejected-before in `input`, the taste delta in `application`, and accepted-after in `result`) paired with sharp negative guardrails in `boundaries` and `misuse[]`.
   - Record genuinely unsettled, actively conflicted, or explicitly declined policy questions strictly as native `0.6.0` `answer_kind: "other"` entries (with explicit `answer_other: { name, definition, exclusion_reason }` naming `open`, `conflicted`, or `declined` status and pending blockers) — OR keep them as non-compiled Stage A/B triage notes in `.kdna-work/03-review-table.md`. Keep open-question entries **strictly excluded from `relationships[]` and mandatory brake closures** (never synthesize `conflict` edges from unsettled questions).
4. **Mandatory `kdna lint --trace-check` & Human Stage A/B Triage (`human_only` Sovereignty)**:
   - Remember: `kdna extract-trace` produces **raw unmutilated draft labels**, not finished human questions — rewrite each label into a natural single question and real stop-boundary before checking.
   - Run `kdna lint <file.kdna> --allow-read --closure --trace-check` before human review to fail closed deterministically (exit `1`) on prose-vs-example polarity contradictions (`KDNA_LINT_EXEMPLAR_PROSE_CONTRADICTION`), degenerate/empty contrast examples, unbraked platitudes (`KDNA_LINT_UNBRAKED_PLATITUDE`), or open-question closure pollution.
   - Present extracted judgments, contrastive examples, and open/conflicted/declined markers through **Stage A (Naked `{ id, focus, applies_when }` human lock) → Stage B (Exception-First `Adopt / Revise / Reject` triage)**; never auto-ratify trace-mined candidates (`auto_ready_clear: false`) or let sibling AI scoring replace explicit human sign-off.

---

## 3. Five Empirical Distillation Lessons (From Real Multi-Draft Corpus Work)

Real-world distillation of complex long-form corpora (including multi-revision editions of *Minimalist Communication* / 《极简沟通》) uncovered five recurring LLM failure modes that prompt platitudes fail to stop:

1. **Source Authority Hierarchy Beats Secondary Summaries**:
   An early 916-row extraction reported "zero substantive deviation" because the Agent checked itself against secondary AI glossaries and summaries that had *already* mutated the author's core concepts (flipping perspective definitions and renaming core terms). Always enforce:
   `live author correction > author-edited primary text > raw draft > secondary summary / AI glossary`.
   Never let a higher draft number or self-declared "locked" banner override an author-edited primary source.
2. **Separate Operating Phases Explicitly ("Flexible Caveat" Does Not Fix a Category Error)**:
   Labeling an offline training/reflection loop as "flexible" still caused downstream Agents to run that loop step-by-step during live real-time conversation. Always declare operating phase explicitly in `applies_when` (e.g., *"Pre-meeting preparation and post-interaction review only"*) and `misuse` (*"Do not run as a live script during real-time conflict"*).
3. **Scoped, Layered Confirmation Prevents Phantom Sign-Off & Quota Padding**:
   An author saying *"the framework looks right"* NEVER confirms verbatim wording, external citations, or symmetric scenario padding (e.g., mechanically generating exactly 15 intimate + 15 family + 15 workplace extensions). Confirm in layers: (a) load-bearing core spine first, (b) live unresolved conflicts second, (c) optional derived extensions clearly tagged and kept out of core unless adopted.
4. **Cross-File Boundary Attribution & Live-Conflict Filtering**:
   Every minor fidelity bug in large multi-file extractions came from silently attaching a stop-boundary from File B under File A's citation, or escalating superseded historical drafts as "conflicts". Always preserve each boundary's exact file anchor, and escalate **only** live mutually exclusive collisions to the author.
5. **Reading Order ≠ Discovery History ≠ Runtime Execution Order**:
   Organizing judgments into thematic `sections` helps human readers navigate a large multi-section work, but Agents readily mistake `reading_order` for a mandatory step-by-step runtime checklist. Keep section grouping in `sections`, state applicability independently per judgment, and use `form: "rule"` only when an actual conditional procedure is intended.

---

## 4. Multi-Format Ingestion & Conditional `.kdna-work/` Staging

### Multi-Format Ingestion Rules
- Read **only** files explicitly named or authorized by the user.
- For `.docx`, `.pdf`, chat logs, or voice transcripts, extract clean UTF-8 text before distilling.
- On voice/ASR transcripts, repair obvious homophone errors strictly from surrounding context and mark any uncertain repair for author review rather than silently guessing.
- **Zero silent skips**: If any file is encrypted, scanned image-only without OCR, corrupted, or unsupported, list it explicitly in the inventory and ask the user how to handle it.

### Conditional `.kdna-work/` Staging Protocol (`>= 5` files OR `> 30 KB`)
Skip staging completely for small single-file or short interview tasks. When authorized inputs reach **`>= 5` files or `> 30 KB` total text**, create a private sibling `.kdna-work/` folder (never bundled into `.kdna`) and run four deterministic files in order:

1. **`00-inventory.md`**: List every authorized file, byte size, extraction status (`ok` / `partial` / `skipped` + reason), and **Source Authority Rank** (`1 = live author correction`, `2 = author-edited primary`, `3 = raw draft`, `4 = secondary summary`).
2. **`01-raw-claims.jsonl`**: One JSON object per line with upfront provenance tags before clustering:
   `{"claim_id":"c001","source_file":"ch2.md","anchor":"L42-L50","authority_rank":2,"provenance":"direct_author","subject":"...","claim":"...","boundary":"...","phase":"live|prep|review"}`
   Allowed `provenance` values: `direct_author`, `synthesis`, `derived_extension`, `external_source`. Keep boundaries bound to their exact `source_file` + `anchor`.
3. **`02-cluster-and-weave.md`**: Deduplicate overlapping claims by authority rank, flag load-bearing spine judgments, isolate **live** mutually exclusive conflicts (discarding already-superseded draft differences), check blind-readability of each proposed `focus`, and pair prescriptive throttles with their brake (`conflict`/`qualify`) edges.
4. **`03-review-table.md`**: Layered natural-language `Adopt / Revise / Reject` review table grouped into Layer 1 (Load-bearing spine), Layer 2 (Live conflicts & boundaries), and Layer 3 (Optional extensions / open questions).

---

## 5. Single-Source Quality Contract (`kdna.quality-contract/1`), Good vs. Poison `focus` & Anti-Distortion Checks

### 5A. Single-Source `focus` Limits & Decoupling (`focus` vs. `applies_when`)
Align every draft with the single-source `kdna.quality-contract/1` specification (punctuation and whitespace excluded; non-ASCII character = `1` weighted unit, contiguous ASCII word = `1` weighted unit):

| Language | Target Band | Warning Above | Hard Error Above (Exit `1` in `kdna lint`) |
| --- | --- | --- | --- |
| **Chinese (`zh`)** | `10–28` units (min `6`) | `30` units | **`38` units** or **`64` total characters** (safety cap for ASCII terms + punctuation) |
| **English (`en`)** | `6–16` words (min `3`) | `18` words or `115` chars | **`24` words** or **`150` chars** |

**Crucial decoupling rule**: Put routing conditions and trigger scenarios inside **`applies_when`** (the reader projects `scope` automatically into Step 1 `catalog[].when`), **not** stuffed into `focus`. Keep `focus` as a natural human question a reader would actually ask aloud.

### 5B. Good vs. Poison Examples Across All 6 Blocking `CRAFT_CHECKED` Rules

| Blocking Rule | Poison Example (Fails `CRAFT_CHECKED`, Exit `1`) | Natural Passing Example (`0` errors) |
| --- | --- | --- |
| **`single_question_only`** | `Require signed release notes` (0 `?`) / `先讲结论吗？那背景什么时候补？` (2 `?`) | `汇报方案时，先给结论还是先铺垫背景？` |
| **`no_imperative_question`** | `Require rollback plan before schema drop?` / `发布前必须完成回滚演练？` | `When may a schema change skip a rollback rehearsal?` / `哪些紧急修复允许跳过常规回滚演练？` |
| **`focus_length_ceiling`** | 69-char exam prompt cramming trigger, both poles, and exceptions into one `focus` | `focus`: `代码健康度净提升的 PR，何时能合入？` + `applies_when`: `常规功能或重构 PR 审查…` |
| **`no_strawman_binary`** | `先验证再发布，还是看退出码 0 就收工？` / `先修首屏，还是让审核员卡在空白首屏？` | `开头先给结论，还是先呈现对方处境？` (both sides are defensible real choices) |
| **`no_repeated_substring_or_typo`** | `设计动机与与科学常识` / `持续数据损坏时时，改用替代边界：` / `抓住最触动自己的一问抓住最触动自己的一问` | `设计动机与科学常识` / `持续数据损坏时，改用替代边界：` |
| **`qa_polarity_consistency`** | Q: `如何处理分歧？` → A: `不是。先冷静。` / Q: `How to handle drift?` → A: `No. Pause first.` | Q: `就算完成真正的沟通了吗？` → A: `不算——` / Q: `如何处理分歧？` → A: `先复述对方在意的约束……` |

### 5C. Register Purity, Toolchain Bans & Anti-Distortion Checks
Before presenting the Stage A naked topic list or Stage B review table, verify every candidate judgment against these checks:

1. **Natural Question Framing (`focus`)**: Frame `focus` forward (`Q -> A`) or backward (`rule -> Q`) as one plain question a human would actually ask — never a passive chapter heading, declarative rule with `?` tacked on, or stuffed exam prompt.
2. **Catalog Blind-Readability & 4-Layer Anti-Bloat Cap (`<= 16–20` Operational Judgments)**:
   - Read `{ focus, applies_when }` with all bodies hidden: an unfamiliar Agent must be able to select or abstain from `catalog` (`focus` + `when` + brake flags) alone.
   - For focused operational playbooks, prevent catalog bloat by collapsing symptom-level rules through **4-layer root-cause triage** (*symptom -> recurring failure mechanism -> governing trade-off -> single root-cause judgment + concrete examples/exceptions*), keeping operational playbooks around **`<= 16–20` high-leverage judgments** unless genuine multi-domain coverage (such as a 44-judgment reference work) requires more.
3. **Domain-Register Purity (No Engineering/Lawyerese Bleed)**:
   - Keep protocol/audit vocabulary separate from the author's mother tongue. In interpersonal, writing, aesthetic, life, or management works, avoid turning living people into `用户` / `当事人`, avoid `严禁` / `核实` lawyerese outside real safety redlines, and avoid template prefixes such as `说明性情境：` / `Illustrative scenario:` / `用于体系说明、事前准备、实时现场或事后复盘：`.
4. **Anti-Platitude & Calibrated Anti-Absolutism**:
   - Reject truisms nobody could disagree with (*"Communicate clearly and empathetically"*). Name what wins, what loses, and what cost is accepted.
   - Ban unverified outcome guarantees (*"Guarantees conflict resolution in 5 minutes"*) and mind-reading (*"They only interrupt because they lack confidence"*).
   - **Keep** sharp operational redlines (*"Never deploy a destructive schema drop without a tested rollback"*) paired with explicit `boundaries` / `exceptions` and observable facts.
5. **Subject Lock & Provenance Separation**: Keep each judgment locked to one clear subject; never blend author convictions, editorial summaries, and external research quotes into one unmarked paragraph.
6. **Throttle-Brake Pairing & Transitive Closure Cascade Prevention**:
   - Pair high-leverage throttles with real counterweights via `qualify` or `conflict` (for Tier 2/3 assets) or explicit `boundaries`/`misuse` (no artificial counter-rules on Tier 1).
   - **Prevent closure cascades**: In Core's `mandatory_closures`, `conflict` is **bidirectional** (`A <-> B`) and incoming `qualify` / `support` edges **chain transitively**. If you wire dense hub-and-spoke `conflict` or `support` chains across an asset, selecting 1 judgment ID in `exact_selection` will pull 80%+ of all judgments into context! Keep `conflict` pairs **disjoint** (1-to-1 throttle vs. brake), reserve `qualify`/`support` strictly for mandatory safety prerequisites, and use **`complement`** (`adds_perspective`, non-mandatory) for topical cross-references. Verify closure fan-out during Tier 1 smoke checks.
7. **Honest Method & Unique Roles**: Use a formation `method` only when genuinely backed by the material (see [draft-schema-and-methods.md](draft-schema-and-methods.md)); if unstated, use `other`. Never repeat `statement` verbatim inside a method role; merge multiple points sharing one role in order.
8. **Toolchain Hard Prohibitions**:
   - Never truncate Chinese questions or interview inputs by raw character index.
   - Never fabricate `relationships` edges when inputs are offline or empty.
   - Never inject system-jargon `value_order` entries the author never chose.
   - Never auto-adopt drafts silently (`auto_ready_clear` must always stay `false`).

### 5D. Anti-Jargon Backflow, Meta-Evolution Separation & Clean-Language Banlists
Empirical cross-model blind evaluations exposed two recurring authoring leaks that pass structural validation yet degrade real-world outputs:

1. **Anti-Jargon Backflow (Natural Reader-Facing Voice)**:
   - Internal authoring vocabulary, governance tier names, workshop slogans, or synthetic framework catchphrases MUST stay out of external-facing daily consumption prose (`statement`, `reasons`, `example`) and Step-1 `catalog` entries (`focus`, `applies_when`).
   - Strong models reliably echo internal slogans verbatim to external readers when those phrases remain in judgment bodies. If an internal concept matters to the reader, express it in plain domain language that a first-time reader already understands.
2. **Meta-Evolution Separation**:
   - Keep meta-governance rules (*"how the author iterates, versions, or evaluates the next edition"*) OUT of daily consumption `.kdna` catalogs.
   - Mixing authoring/evolution workflow rules into a daily decision `.kdna` bloats every round's Step-1 `catalog` and invites false-positive recalls during ordinary tasks. Store maintenance workflows in repository docs or a dedicated maintainer playbook instead.
3. **Locking Project-Level Clean-Language Banlists (`kdna.test-suite/1.1`)**:
   - Encode project-specific banned jargon or slogan lists as offline regression assertions in `kdna.test-suite/1.1` and run `kdna test <file.kdna> --suite <suite.json> --allow-read` on every revision.
   - Use `"judgment_id": "*"` with default `"scope": "positive_prose"` so assertions scan affirmative prose (`focus`, `statement`, `applies_when`, `reasons`, `example`) across every judgment while excluding explicit `misuse` guardrail slots (preventing an anti-pattern warning that names a banned phrase from self-triggering a false failure):

```json
{
  "schema": "kdna.test-suite/1.1",
  "name": "clean-language-regression",
  "asset_id": "asset:editorial-voice",
  "content_assertions": [
    {
      "judgment_id": "*",
      "scope": "positive_prose",
      "must_not_contain": [
        "internal_framework_slogan",
        "author_revision_checklist"
      ]
    }
  ]
}
```

### 5E. Authoring `calibration` Reasons & `decision_rule` Components (Protected Under Budget Degradation)

When selective readers (`@aikdna/kdna-read@0.16.0+` / `@aikdna/kdna-cli@0.50.0+`) deliver compact closures under a tight `--budget-strategy degrade` cap, lower-priority commentary is trimmed before safety constraints. Two authoring slots are explicitly elevated into the protected retention layer so decisive judgment logic survives tight context budgets:

1. **`reasons[].role = "calibration"` (Explicit Invalidation & Override Triggers)**:
   - In `kdna.draft/1`, `reasons` accepts plain strings (`string[]`) or typed `{ "statement": "...", "role": "support" | "counter" | "qualification" | "calibration" }` entries.
   - Use `role: "calibration"` for concrete belief-revision cues — the exact counterexample, measurement threshold, or live condition that invalidates or overrides the judgment.
   - Compact selective readers protect `reasons[role="calibration"]` from tight-budget stripping and surface a sparse `has_calibration: true` routing hint in Step-1 `catalog[]` when present.
2. **`method.components[].role = "decision_rule"` (Decisive Pass/Fail & Tie-Breaking Rule)**:
   - When using `criteria_comparison` (where `decision_rule` is a required role in `method.roles`), state the concrete pass/fail or tie-breaking rule crisply in `method.roles.decision_rule` (which compiles to `method.components[].role = "decision_rule"`).
   - Compact selective readers keep `method.components[role="decision_rule"]` in the protected retention tier during tight budget degradation instead of dropping it with auxiliary method commentary.

```json
{
  "id": "review:require-fresh-run-evidence",
  "focus": "When can a PR pass without a fresh verification run?",
  "statement": "Hold merge whenever behavior changed until the latest commit has a fresh test run; accept waiting for CI over trusting an older pass.",
  "applies_when": "Final merge review on any PR touching runtime code or build configuration.",
  "boundaries": "Stops applying to pure comment or documentation typo fixes with zero runtime impact.",
  "reasons": [
    {
      "role": "support",
      "statement": "Late rebase edits routinely break assumptions that passed on an earlier commit."
    },
    {
      "role": "calibration",
      "statement": "Recalibrate only if deterministic build inputs and test hashes prove the final commit executes identical bytecode to an already-verified run."
    }
  ],
  "method": {
    "term": "criteria_comparison",
    "roles": {
      "criterion": "Exact commit SHA matches a fresh post-edit verification output.",
      "comparison_method": "Compare the verification log commit hash against PR HEAD.",
      "decision_rule": "Approve only on exact commit match; hold immediately on stale logs or missing run evidence."
    }
  }
}
```

---

## 6. Cross-Domain Examples (Beyond Software Engineering)

Avoid defaulting to software-engineering jargon when the author's domain is taste, writing, life, or research:

- **Aesthetic Taste / Photography Curation (Tier 1, 5 judgments)**:
  - `focus`: *"Should midday street edits keep deep shadows or recover detail?"*
  - `applies_when`: *"High-contrast outdoor daylight street frames where light geometry is the main subject."*
  - `statement`: *"Preserve deep unrecovered shadows in harsh midday light to keep graphic tension; accept losing texture in dark clothing."*
  - `method`: `feeling` (`personal_preference`) or `criteria_comparison` — zero `sections` or `relationships` required.
- **Editorial / Long-Form Writing (Tier 1–2, 12 judgments)**:
  - `focus`: *"Should analytical essays lead with the claim or build up?"*
  - `applies_when`: *"Pre-publication structural edits of non-fiction analytical essays."*
  - `statement`: *"State the contested claim within the opening paragraph before unpacking evidence; accept sacrificing suspense for reader orientation."*
  - `boundaries`: *"Personal narrative memoirs or fiction where dramatic pacing is the primary goal."*
- **Family & Life Decisions (Tier 1–2, 8 judgments)**:
  - `focus`: *"How do we split weekends between family plans and rest?"*
  - `applies_when`: *"Scheduling discretionary household weekend time without visiting guests."*
  - Uses `experience`, an explicit `exceptions` carve-out (`when`: *"Out-of-town relatives visit for under 72 hours"*, `then`: `"waive"`), and keeps an unresolved question (e.g., school choice criteria) honestly marked `answer_kind: "other"`.
- **Domain Research Synthesis (Tier 2–3, 20 judgments)**:
  - `creator`: `{ "id": "compiler", "name": "Caregiver Research Notes", "kind": "person", "statement": "Compiled from cited clinical guidelines; not original medical advice." }`
  - `sources`: named published guidelines with `version` and `uri`, cited via `source_refs`; `method`: `evidence_analysis` with `contrary_evidence`; strong `misuse` warning prohibiting clinical diagnosis.
- **Production Operations Governance (Tier 2–3, 18 judgments)**:
  - Combines `sections`, `value_order`, `tradeoff` rules, and a `conflict`/`qualify` throttle-brake edge pairing *"Require two-step reversible migrations"* with *"Active Sev-1 outage mitigation override"*.

---

## 7. Mandatory `Stage A -> Stage B` Human Sign-Off, Four-Stage Verification Gate & Honest Verification

### Four-Stage Authoring & Verification Gate (Never Collapse Stages)
Treat structural checks, deterministic craft checks, empirical model polishing, and human sign-off as four distinct gates in order:

1. **Stage 1 — `FORMAT_VALID` (`kdna validate --system`)**: Proves Container `0.6.0` structure, digests, encryption envelope, and reference integrity only — **never** present it as a quality or approval badge.
2. **Stage 2 — `CRAFT_CHECKED` + Offline Regression (`kdna lint --allow-read --closure` + `kdna test --suite`)**: Deterministic zero-LLM gate enforcing `kdna.quality-contract/1` (default exit `1` on blocking errors; never bypass releases with `--format-only`) paired with slot-aware offline regression suites (`kdna.test-suite/1.1` verifying closure brakes and clean-language banlists).
   - **Quality Tier Honesty**: `CRAFT_CHECKED [CLEAN]` (0 lint errors, 0 advisories) is **ONLY a deterministic structural and craft floor** — never a guarantee of high-signal judgment quality, domain discernment, or real-world behavioral improvement. High-signal judgment quality requires real author discernment plus empirical Stage 3 cross-model testing before Stage 4 human sign-off.
3. **Stage 3 — Author Polishing Blind A/B (`evals/polishing-eval/`)**: Real autonomous 2-step CLI reading (`catalog` → model-selected IDs → `exact_selection`, strictly verifying `step2.selected_ids == parse(step1.raw_output)` and zero fabricated IDs) across **≥2 heterogeneous model families** comparing a bare baseline, prior edition, and candidate. Every polishing suite MUST include **`>= 2` out-of-domain negative controls with `expected_selection: []`** (measuring false-positive over-recall), explicit `baseline_mode` honesty (`stateless_http_bare` vs. `harness_delta_only` — never mislabeling a coding-agent harness as a bare model baseline), negation-aware jargon scanning with verbatim human review slices, and strict internal-polishing watermarking (`track: "internal_author_polishing"`, `public_benchmark_eligible: false`, `eval_only_never_train: true`) so internal polishing runs are never conflated with matched-control public scientific benchmarks.
4. **Stage 4 — `HUMAN_APPROVED` (`human_only`)**: Explicit sign-off by a named human outside Runtime after reading naked Stage A questions, Stage B exception-first triage, and verbatim polishing slices. **Sibling AI agents or LLM rubric scores (for example, `"literary audit 94/100"`) can NEVER substitute for `HUMAN_APPROVED`.**

### Stage A (Naked Topic Gate) -> Stage B (Exception-First Triage)
Never dump 20+ full judgment cards on an author at once:
1. **Stage A — Naked Topic Gate (Mandatory Before Expanding Bodies)**: Present the bare `{ id, focus, applies_when }` list stripped of all defensive prose caveats, boilerplate prefixes, and polished rationale so the human locks each real question, merges duplicates, and cuts out-of-scope topics first. Do **not** expand bodies or auto-adopt drafts (`auto_ready_clear: false`) before this human sign-off.
2. **Stage B — Exception-First Layered Review (`Adopt / Revise / Reject`)**: Put **live unresolved conflicts, missing stop-boundaries, and uncertain ASR/quote items at the very top** where human judgment matters most, followed by the clean load-bearing spine and optional extensions — always in natural language, never raw JSON. Probe any thin row with the **First-Person Three Questions** (§2A: desired feel/taste, non-negotiable stop-line & quiet-vs-escalate boundary, and lived scar + `calibration` invalidation trigger):

| Layer | ID | Question (`focus`) | Stance & Accepted Cost | Applies When / Stops When | Provenance | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| Spine | `edit:lead-claim` | Open analytical essays with claim or chronological build-up? | State the claim in paragraph 1; accepts losing suspense. | Analytical essays / Stops on narrative memoir or fiction. | `direct_author` (`notes.md:L14`) | **Adopt / Revise / Reject** |

After `create --draft`, run `kdna review <file.kdna> --allow-read` so the author inspects one clean plain-prose proof sheet covering all boundaries, conditional exceptions, misuse warnings, and relations.

### Review the question, answer, and linked reads

Use the same review table for `works`, `interview`, and `research`. Show the question beside nearby catalog entries and ask the author to choose the one that answers the task. Read the proposed answer first, then change one decision-making fact and check that the answer changes for the stated reason. Record the source of that condition under **Applies When / Stops When**. Give each wording its own disposition in **Adopt / Revise / Reject**. Bind the author’s confirmation to the exact question, answer, and sources they reviewed.

Under `kdna.quality-contract/1`, keep Chinese `focus` inside `10–28` weighted units (warn `>30`, error `>38` or `>64` total characters; punctuation and whitespace excluded) and English `focus` inside `6–16` words (warn `>18` words or `>115` chars, error `>24` words or `>150` chars), putting trigger conditions in `applies_when` (projected to `catalog[].when`). Pair it with a first answer of roughly 45–70 characters keeping the decision and its decisive condition visible together, and check a six-line preview in the client at its actual width and text size.

**Worked review · Code Review System 1.0.2**

The published judgment by KDNA 开源研究组 is `judgment:approve-on-net-code-health-improvement`. Compare it in the catalog with the adjacent question about classifying review comments and the separate question about emergency hotfixes. [Published asset](https://github.com/aikdna/kdna-assets/releases/tag/kdna-code-review-system-1.0.2)

| Review item | Text for the author |
| --- | --- |
| Published `focus` (69 characters) | 当一个 PR 并非十全十美、还能挑出进一步重构或美化的空间时，审查者应当要求改到完美才放行，还是只要系统整体代码健康度有确定净提升就批准合入？ |
| Proposed `focus` (18 characters), pending author review | 代码健康度净提升的 PR，何时能合入？ |
| Proposed first answer, pending author review | 常规 PR 明确提升整体代码健康度且无功能缺陷、架构退化或安全漏洞，可批准合入。新增行为分支须有有效测试。命名润色列为非阻塞建议。 |

Published `statement` from the same judgment

> 代码审查的核心准则是促进系统整体代码健康度（Code Health）持续向好，而非追求不存在的“完美代码”；只要当前变更确定改善了系统的可维护性、正确性或可读性，且不存在功能缺陷、架构退化或安全漏洞，审查者就应当批准（LGTM），严禁以完美主义反复卡死正常工程交付。

*(Verbatim quote from the published engineering asset; do not borrow its `严禁` register into interpersonal, writing, or aesthetic works.)*

Ask the author whether the 18-character question leads to the merge decision when read beside the comment-classification question. Then ask whether the short answer gives the routine decision up front and keeps the condition about effective tests visible. Use these cases in the same review row.

| Case for review | Decision and owning judgment |
| --- | --- |
| A routine PR improves code health, covers the changed behavior with effective tests, and leaves only a naming preference. | Approve under #01. Classify the naming comment as optional under #02. |
| The same PR has no effective test for the new behavior. | Hold for a test. #01's boundary excludes an uncovered new branch, and #02 classifies missing effective tests as blocking. |
| The author reports passing tests and the review needs the final commit's actual run. | Request fresh run evidence under #19. Read it alongside #01 when deciding whether to approve. |
| A real production incident needs immediate containment. | Use #22's incident scope and floors for that case. |

With CLI `0.50.0` (or `0.49.2+`), save the published Chinese asset locally (primary mirror [`dl.aikdna.com`](https://dl.aikdna.com/exemplars/code-review/1.0.2/kdna-code-review-system-1.0.2.zh-CN.kdna) or [GitHub Releases](https://github.com/aikdna/kdna-assets/releases/download/kdna-code-review-system-1.0.2/kdna-code-review-system-1.0.2.zh-CN.kdna)) and run the following reads. In raw JSON, check the original words in judgment entries under `envelope.content.closure` and the roles of the delivered relationship entries.

```sh
asset=./kdna-code-review-system-1.0.2.zh-CN.kdna
approval=judgment:approve-on-net-code-health-improvement
triage=judgment:hard-triage-blocking-defects-vs-nit-polish
evidence=judgment:fresh-verification-evidence-before-completion-claims

kdna read "$asset" --mode catalog --view raw --allow-read
kdna read "$asset" --mode exact_selection --judgment-id "$approval" --view raw --allow-read
kdna read "$asset" --mode exact_selection --judgment-id "$triage" --view raw --allow-read
kdna read "$asset" --mode exact_selection --judgment-id "$evidence" --view raw --allow-read
kdna read "$asset" --mode exact_selection --judgment-id "$approval" --judgment-id "$evidence" --view raw --allow-read
```

In this archive, selecting #01 brings in #02 through the incoming `qualify` relation. Selecting #02 brings in #01 through the separate incoming `support` relation. Both selections also carry #22 through `conflict`. Selecting #19 alone delivers #18 and #19. When the review calls for both approval and fresh verification, select #01 and #19 explicitly and check that both published statements arrive.

### Honest 2-Tier Verification (Never Fake Blindness)
Running `read --mode catalog` → picking IDs → `exact_selection` inside the **same conversation that just authored `draft.json`** is **contaminated by live context** and must NEVER be called a "blind test" or "zero-leakage test":

- **Tier 1 — Deterministic Closure & Brake Smoke Check (all Hosts; label as smoke check / non-blind walkthrough)**:
  1. Ask the human for 1 real task + 1 edge/counter-case.
  2. Run `kdna read <file.kdna> --mode exact_selection --judgment-id <primary_throttle_id> --format human --allow-read`.
  3. Inspect the returned closure for the expected `boundaries`, conditional `exceptions` (including trigger `When:` and `replace_limit`/`waive`), `misuse`, and paired brake judgments (`conflict`/`qualify`). If the task needs an additional judgment, explicitly select its ID with the first and check that both author statements arrive.
- **Tier 2 — True Fresh-Context Blind Test (ONLY when the Host supports isolated zero-history subagents)**:
  1. Subagent A (zero prior history) receives strictly `catalog` stdout + the user's real case → emits selected IDs only.
  2. CLI runs `exact_selection` on strictly those emitted IDs.
  3. Subagent B (or clean turn seeing strictly `exact_selection` stdout + user case, zero draft history) produces the task answer.
  If your Host cannot isolate conversation context (single-thread chats), run Tier 1 and report it honestly as a non-blind walkthrough.
