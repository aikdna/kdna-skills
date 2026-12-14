# KDNA Class 1 Thin Hook Recipe for KDNA Work (`.coworker/hooks.json`)

Copy [`coworker-hooks.json`](./coworker-hooks.json) to `<workspace>/.coworker/hooks.json` in `KDNA Work`.

## Class 1 Boundary

- Uses **strictly the 7 deterministic condition operators** (`tool`, `path_prefix`, `path_prefix_not`, `field`, `field_matches`, `state_from`, `state_to`).
- Zero LLM calls, zero network access, zero `judgment_refs` (registration rejects any hook carrying `judgment_refs`), bounded `100–500 ms` timeouts, and full audit logging to `<workspace>/.coworker/hooks-audit.json`.
- Gate points (`pre_tool_call`, `goal_transition`, `subagent_spawn`) fail closed (`block`); observe points (`post_tool_call`) emit `mark`.
- Never grants `action_authorized: true` and never auto-applies `kdna.proposal/1.0.0` sidecars.
