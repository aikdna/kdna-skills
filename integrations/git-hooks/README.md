# KDNA Class 1 `git pre-push` Deterministic Hook Recipe

This thin `git pre-push` hook runs three deterministic checks serially with **zero LLM calls, zero network calls, zero standalone proxy, and `action_authorized: false`**:

1. **`kdna-agent-hook.mjs pre-tool-use --strict --tool Bash --command "git push"`**: verifies `kdna.lock` (`1.0.0` or `1.1.0` `layers[]`) digests and optional `kdna.evidence-receipt/0.1`.
2. **`kdna resolve --lock kdna.lock --allow-read`** (when `kdna.lock/1.1.0` declares `layers[]`): fails closed (`KDNA_HARD_FLOOR_CONFLICT`, exit `2`) if a lower-priority layer attempts to override an operator-declared `hard_floor: true` layer.
3. **`kdna-agent-hook.mjs verify-evidence --strict`**: when `evidence_binding.require_git_head_sha` is `true`, verifies a fresh `kdna.evidence-receipt/0.1` matching live `git rev-parse HEAD`, a clean `git status --porcelain`, `exit_code === 0`, and current `lock_digest` (failing closed with `KDNA_EVIDENCE_STALE_HEAD`, exit `2`).

> **Honest boundary**: `git_head_sha` receipt binding prevents replaying stale verification receipts from an earlier commit or dirty worktree. It does **not** claim cross-process transactional concurrency locking.

## Installation

```sh
cp integrations/git-hooks/pre-push .git/hooks/pre-push
chmod +x .git/hooks/pre-push
# Or invoke directly from any repo:
node /absolute/installed/kdna-skills/scripts/kdna-pre-push-hook.mjs --cwd .
```

## Example `kdna.lock/1.1.0` + `kdna.evidence-receipt/0.1`

```json
{
  "schema": "kdna.lock/1.1.0",
  "proposal_dir": ".kdna-proposals",
  "layers": [
    {
      "role": "security-floor",
      "file": "./policy/security-floor.kdna",
      "asset_id": "asset:org-security",
      "asset_version": "1.0.0",
      "artifact_digest": "sha256:0000000000000000000000000000000000000000000000000000000000000000",
      "hard_floor": true
    },
    {
      "role": "team-style",
      "file": "./policy/team-style.kdna",
      "artifact_digest": "sha256:1111111111111111111111111111111111111111111111111111111111111111",
      "hard_floor": false
    }
  ],
  "evidence_binding": {
    "require_git_head_sha": true,
    "receipt_dir": ".kdna-evidence",
    "max_receipt_age_sec": 3600
  }
}
```
