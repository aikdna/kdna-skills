# Personal Taste (`.kdna`), Per-Project `DESIGN.md` & Reference-Dissection Lenses

Personal taste, repository-specific visual design specifications, and structured reference dissections solve three distinct problems. Keeping them cleanly separated preserves a living person's evolving judgment while giving frontend and design agents concrete, project-accurate rules to build against.

---

## 1. Three-Layer Aesthetic & Design Separation

| Layer | Where It Lives | Lifespan & Scope | Native Representation | What It Governs — and What It Never Does |
| --- | --- | --- | --- | --- |
| **1. Upstream Personal `.kdna`** | Creator's local `.kdna` file (`0.6.0`, portable across models & projects) | Multi-year, evolving across projects | `feeling`, `experience`, `tradeoff`, `preference`, `value_order`, contrastive `examples[]`, `misuse[]`, `conflict` brakes, `reasons[role="calibration"]`, optional `members[]` within the `16 MiB` ceiling | Governs recurring personal choices, taste priorities, stop-boundaries, and revision triggers. **Never reduces a living person to a fixed aesthetic archetype label** or hardcodes one repo's CSS tokens. |
| **2. Downstream Per-Project `DESIGN.md`** | Inside a specific product or code repository (e.g. `DESIGN.md` + design linters such as `@google/design.md`) | Bound to one product, brand, or release | Concrete color tokens, type scales, spacing grids, component states, motion timings, and automated lint checks | Governs executable visual consistency for that specific product under the guidance of the creator's `.kdna` plus brand/platform constraints. Never claims to be the creator's universal identity across all future work. |
| **3. Reference-Dissection Lenses** | Ephemeral analysis notes or research workspace (e.g. Design DNA breakdowns of screenshots or reference URLs) | Per-reference observation input | Structured visual inventory (design tokens, qualitative style feel, layout rhythm, motion/lighting effects) | Turns visceral reactions to screenshots or live interfaces into inspectable facts that feed project `DESIGN.md` tokens or human-reviewed `.kdna` judgments. Never auto-writes into `.kdna` without human sign-off. |

---

## 2. Layer 1 — Authoring Personal Taste in Native `0.6.0` `.kdna`

Capture taste as **concrete choices, contrasts, and shift conditions**, not static personality buckets:

- **No static archetype labels on living humans**: Do not summarize a living creator as a permanent "minimalist", "brutalist", or fixed "aesthetic archetype". People shift taste across mediums, audiences, and seasons; record *what trade-offs they currently choose*, *why*, and *what makes them change direction*.
- **Use native `0.6.0` slots cleanly**:
  - **Formation methods**: Use `feeling` (`personal_preference`, `experience_notes`, `preference_shift`) for direct aesthetic convictions, `experience` (`lesson`, `reference_experience`) for craft scars, and `tradeoff` (`options`, `factors`, `priority_rule`, `accepted_cost`) when two visual virtues collide (for example, visual calm vs. immediate affordance).
  - **Priority & framing**: Place recurring aesthetic priorities in `value_order` and per-judgment stances in `answer_kind: "preference"` or `"stance"`.
  - **Contrastive `examples[]` and `misuse[]`**: Show what was rejected (`input`), the exact visual or tonal shift (`application`), and what felt right (`result`), paired with explicit `misuse[]` guardrails warning against superficial imitations (such as stripping away hierarchy in the name of "clean design").
  - **Brakes and calibration triggers**: Pair strong aesthetic drives with `conflict` or `qualify` brakes (for example, accessibility contrast or urgent error visibility overriding decorative subtlety) and record explicit invalidation/shift cues in `reasons[]` with `role: "calibration"`.
  - **Optional visual references within `16 MiB`**: When visual reference snippets must travel inside the asset, place them in `members[]` (see [native-asset-authoring.md](native-asset-authoring.md)) while staying strictly within the unified **`16 MiB`** single-file client ceiling (budget plaintext container size to **`~12 MiB`** or less if password-protecting via `kdna protect`).

---

## 3. Layer 2 — Deriving Per-Project `DESIGN.md` from `.kdna`

A repository's `DESIGN.md` (and any paired automated design linter such as `@google/design.md`, CSS custom properties, or component token configs) is the right home for **concrete, machine-checkable product tokens**:

1. **Read upstream `.kdna` selectively**: Load only the relevant taste, hierarchy, and stop-boundary judgments for the current medium (`catalog` -> `exact_selection`), keeping `value_order` and `conflict` brakes intact.
2. **Combine with live product constraints**: Merge those personal priorities with the product's actual audience, brand assets, accessibility floors, and platform guidelines (Tier 1 live facts always govern real product specs).
3. **Emit concrete tokens into `DESIGN.md`**: Translate directional taste (*"warm editorial breathing room with crisp tabular data legibility"*) into exact font families, spacing ramps, border radii, contrast targets, and lint rules inside the project's `DESIGN.md`.
4. **Keep mutations asymmetric**: Routine project tweaks (changing a hex token, adding a dark-mode surface, adjusting a card padding rule) stay in the project's `DESIGN.md`. Only promote a lesson back into the upstream personal `.kdna` when the creator confirms it is a recurring cross-project preference or stop-boundary — always via a separate human-reviewed revision (`draft.json` -> `kdna diff` -> approval).

---

## 4. Layer 3 — Turning Reference Dissections into Clean Inputs

When a creator points to reference screenshots, live websites, or printed artifacts to explain what resonates or grates, use a structured dissection lens (such as Design DNA analysis covering tokens, qualitative visual feel, and motion/lighting effects) to separate **measurable mechanics** from **personal judgment**:

1. **Dissect objectively first**: Extract observable facts — type hierarchy, spacing cadence, surface contrast, color temperature, interaction motion — without attributing motives or copying proprietary brand assets.
2. **Ask the creator what actually mattered**: Use the First-Person Three Questions from [co-creation-craft.md](co-creation-craft.md) to separate incidental details from real taste:
   - *What did you want the result to feel like here — and what would ruin it?*
   - *Where do you refuse to cross a line even under delivery pressure?*
   - *What past trade-off or comparison taught you this preference — and when does it stop applying?*
3. **Route outputs to the right layer**:
   - Measurable layout scales, palette tokens, and interaction specs -> project **`DESIGN.md`** (with external inspirations cited cleanly rather than cloned).
   - Recurring cross-project taste trade-offs, contrastive before/after `examples[]`, `misuse[]` guardrails, and `calibration` triggers -> upstream personal **`.kdna`** after Stage A/B human sign-off.
4. **Respect provenance and licenses**: Keep third-party references attributed in `sources` / `source_refs`, check SPDX `-ND` restrictions before creating derivative works, and keep AI-generated dissection notes out of the author's verbatim voice.
