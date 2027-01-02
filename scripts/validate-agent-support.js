#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const ROOT = path.resolve(__dirname, "..");
const tools = ["kdna.catalog", "kdna.read", "kdna.diff", "kdna.propose"];
const legacyTools = ["kdna.binding-status", "kdna.binding_status", "kdna.inspect", "kdna.overview", "kdna.overview_all", "kdna.catalog_all", "kdna.expand", "kdna.audit", "kdna.reload", "kdna.cancel"];
const runtime = {
  mcp: "0.12.0",
  cli: "0.50.0",
  core: "0.39.3",
  read: "0.16.0",
  read_contract: "kdna.read/0.7.0-candidate",
  private: false,
  publication: "candidate_local",
  publication_scope: "Local release candidate @aikdna/kdna-mcp-server@0.12.0 pins companion CLI 0.50.0, Core 0.39.3, and Read 0.16.0 (kdna.read/0.7.0-candidate). Same-major forward compatibility accepts newer minor and patch upgrades (>= 0.50.0 / 0.39.3 / 0.16.0) while gating breaking changes on container 0.6.0 and kdna.read/0.7.0-candidate and blocking downgrades or major jumps. 0.12.0 adds cache_stable byte-identical reads, opt-in --receipt-out (mode 0600, symlink-refused) and --emit-meta-receipt (zero default _meta), single-call multi-asset batch selections[], wire_dedup (kdna.read.wire/2), section resolution with KDNA_SECTION_EMPTY guard, max_brake_hops, unified composeMultiAssetCatalog on catalog_all, and has_calibration hint propagation.",
};
const expectedLocalVerification = {
  date: "2027-01-02",
  node_version: "26.5.0",
  mcp_version: "0.12.0",
  cli_version: "0.50.0",
  assets_exercised: ["graph-cross.kdna"],
  stdio_tools_verified: [...tools, ...legacyTools],
  skill_installer_verified: true,
  scope: "Local stdio MCP 0.12.0 server (CLI 0.50.0 / Core 0.39.3 / Read 0.16.0 lockstep, cache_stable byte-identical reads across catalog/overview/read/batch with zero retained-handle drift, opt-in mode-0600 symlink-refused --receipt-out and --emit-meta-receipt with zero default _meta, multi-asset batch selections[], wire_dedup kdna.read.wire/2, Chinese/Arabic section resolution + KDNA_SECTION_EMPTY, max_brake_hops, unified composeMultiAssetCatalog on catalog_all, has_calibration + Step 1 routing cues preserved across subprocess IPC, same-major >= minimum SemVer runtime guard, 4-tool tools/list under 3,200 B, bounded all: true, zero-disk password sources, MCP 2026-07-28 negotiation + stateless mode + server/discover, and generalized Reality > File precedence notice), direct CLI 0.50.0 read/inspect/validate/lint, native plugin manifests, warn-only default hooks / opt-in --strict regression suite, and cross-platform skill placement verified; named interactive Host model-turn behavior remains governed by separate date-stamped Host observations.",
};
const binding = {control_channel:"operator_or_trusted_launcher_OS_argv",model_tools_can_bind:false,initialize_can_bind:false,finite_assets:"bounded_explicit_argv_allowlist",max_finite_assets:16,directory_scanning:false,persistent_permission:false,transport:"local_stdio_only"};
const dimensions = {"named_host_delivery":"observed_codex_cli_full_and_task_cases_only","semantic_adoption":"observed_codex_cli_full_and_task_cases_only","task_presentation_named_host_delivery":"observed_codex_cli_task_case_only","task_presentation_semantic_adoption":"observed_codex_cli_task_case_only","audit_named_model_use":"not_run","real_human_acceptance":"not_run"};
const codexObservation = {"date":"2026-10-11","host":"Codex CLI","host_version":"0.154.0","model":"not_separately_recorded","input":"one synthetic native public asset","task":"apply project-update judgments while retaining uncertainty and action limits","tools":["kdna.binding-status","kdna.catalog","kdna.read","kdna.read","kdna.cancel"],"result":"two ready reads from one catalog snapshot; task answer used the judgments; binding closed; exit 0","installation":"retained verified offline archive graph; not public registry cold acquisition","startup":"temporary trusted command-line binding; no persistent global configuration edit; other execution surfaces disabled for this turn","not_run":["task presentation","kdna.audit","kdna.expand","MCP creation","Studio protection Host","Codex Desktop","Codex IDE","real human acceptance"],"certification":"none","presentation":"full","implementation_scope":"Prior full-presentation implementation; this case does not validate the task/audit extension."};
const presentation = {
  "default": "body",
  "read_default": "compact",
  "choices": [
    "compact",
    "body",
    "full",
    "raw",
    "task"
  ],
  "default_fallback": "when the installed Read package cannot project the body view, the default is the complete official envelope and an explicit body request is refused",
  "tools": [
    "kdna.catalog",
    "kdna.catalog_all",
    "kdna.read",
    "kdna.expand"
  ],
  "task_contract": {
    "id": "kdna.mcp.task-presentation",
    "version": "0.1.0"
  },
  "official_read_contract_unchanged": true,
  "official_budget": "budget_bytes applies to the complete official Read in full and task presentations, and to the projected body view on kdna.catalog (optional, default 1000000)",
  "view_budget": {
    "field": "view_budget_bytes",
    "required_for": "task",
    "forbidden_for": "full",
    "minimum": 0,
    "maximum": 1000000
  },
  "task_content": {
    "aliases": "external content_aliases entries with at/from pointers relative to content, node_id and role; only exact structural object duplicates become null placeholders",
    "author_prose_rewritten": false,
    "required_meaning_needs_audit": false,
    "original_null_without_alias_preserved": true,
    "canonical_content_and_states_required": true,
    "verification_summary_required": true,
    "verification_summary_scope": [
      "signature status and complete policy",
      "checksum status",
      "origin kind",
      "mode and semantic status",
      "digest status and profile",
      "signature-policy check basis, policy, result and new_signature_verification",
      "new-verification and I/O flags"
    ],
    "audit_only_verification_material": "long capture/section proofs and full receipt",
    "unknown_verification_fields": "task_view_unavailable"
  },
  "delivery": {
    "content": "text_only",
    "duplicate_full_structured_content": false,
    "duplicate_full_resource": false,
    "partial_success": false,
    "automatic_full_fallback": false,
    "unknown_shape": "unavailable_not_inferred_rejection"
  },
  "expand": {
    "exactly_one_of": [
      "handle",
      "handle_ref",
      "handle_id",
      "expand_target"
    ],
    "original_official_validation_required": true
  },
  "audit": {
    "tool": "kdna.audit",
    "arguments": [
      "audit_ref",
      "budget_bytes"
    ],
    "meaning": "exact past full result",
    "new_read": false,
    "new_verification": false,
    "new_authorization": false
  },
  "references": {
    "scope": [
      "live_operator_binding",
      "snapshot",
      "asset_and_version",
      "tuple",
      "host_epoch"
    ],
    "maximum_monotonic_ttl_ms": 60000,
    "short_handle_capped_by_original_expiry": true,
    "invalidated_by": [
      "cancel",
      "process_or_session_end",
      "observed_scope_change"
    ],
    "persistent": false,
    "capacity": {
      "audits": 32,
      "handles": 256,
      "combined_encoded_bytes": 4194304
    },
    "capacity_is_not_token_or_fee_claim": true
  },
  "named_host_evidence": {
    "task": "observed_codex_cli_task_case_only",
    "audit_named_model_use": "not_run",
    "expand_named_model_use": "not_run"
  }
};
const codexTaskObservation = {"date":"2026-10-11","host":"Codex CLI","host_version":"0.154.0","model":"not_separately_recorded","status":"observed_bounded_case","presentation":"task","input":"one synthetic native public asset with three selected judgments","task":"apply project-update judgments while retaining uncertainty and action limits","tools":["kdna.binding-status","kdna.catalog","kdna.read","kdna.cancel"],"selection":"one exact selection batched all three task judgments from the catalog snapshot","result":"ready read; answer applied the judgments and retained scope, undeclared method, claimed-unverified confirmation and action limits; binding closed; exit 0","verification":"inline summary retained absent signature and optional signature policy satisfied; no new verification was inferred","duplicate_ready_selection_reads":0,"audit_calls":0,"expand_calls":0,"installation":"retained verified offline archive graph; not public registry cold acquisition","startup":"temporary trusted command-line binding; no persistent global configuration edit; other execution surfaces disabled for this turn","host_truncation":"raw tool result complete and no truncation reported by the model under the configured display limits; not a general no-truncation guarantee","file_boundary":"no Host-file read attempt or success observed with other execution surfaces disabled in this case","not_run":["kdna.audit named model use","kdna.expand","MCP creation","Studio protection Host","Codex Desktop","Codex IDE","other Host brands","real human acceptance"],"certification":"none","token_fee_comparison":"not established"};
const codexTruncationObservation = {"date":"2026-10-11","host":"Codex CLI","host_version":"0.154.0","model":"not_separately_recorded","status":"observed_host_truncation_stop_case","presentation":"task","condition":"deliberately constrained Host display budget","catalog":"complete MCP catalog event was truncated in Host presentation","followup_read":"automatic approval rejected one follow-up read before MCP dispatch; its parameters also lacked the required strict selection shape","result":"model cancelled the binding and stopped without inventing judgment content; no shell or Host-file read observed","not_established":["successful reading after Host truncation","named-model audit retrieval","reproduction of an external OpenCode experiment","general Host certification"]};
const expectedHostVerifications = {
  "claude-code": {
    support: "observed_local_mcp_handshake",
    runtime_verification: {
      date: "2026-12-20",
      host: "Claude Code",
      host_version: "2.1.301",
      runtime_tested: { mcp: "0.9.4", cli: "0.47.12", node: "26.5.0" },
      status: "mcp_stdio_connected",
      config_surface_tested: "isolated CLAUDE_CONFIG_DIR via claude mcp add -s user kdna -- <node> kdna-mcp.mjs --asset <fixture> --allow-read",
      result: "claude mcp list and claude mcp get kdna reported Connected against local MCP 0.9.4 stdio server; direct CLI 0.47.12 catalog read exited 0",
      interactive_model_turn_run: false,
      not_run: ["interactive LLM tool-call turn", "semantic adoption", "kdna.audit named model use", "Claude Code desktop hooks runtime", "real human acceptance"],
      certification: "none",
    },
  },
  opencode: {
    support: "observed_local_config_registration",
    runtime_verification: {
      date: "2026-12-20",
      host: "OpenCode CLI",
      host_version: "2.6.5",
      runtime_tested: { mcp: "0.9.4", cli: "0.47.12", node: "26.5.0" },
      status: "config_registered_standalone_list_empty",
      config_surface_tested: "isolated HOME via scripts/install-cross-platform.mjs --opencode --write-mcp-config, opencode mcp add --global, opencode debug config --standalone, and opencode mcp list --standalone",
      result: "both opencode mcp add --global and scripts/install-cross-platform.mjs --opencode --write-mcp-config wrote opencode.json using mcp.servers.kdna (parsed cleanly by opencode debug config --standalone); opencode mcp list --standalone exited 0 reporting 'No MCP servers configured' in isolated HOME without background daemon; standalone MCP 0.9.4 stdio vector and direct CLI 0.47.12 catalog read exited 0",
      interactive_model_turn_run: false,
      not_run: ["live MCP stdio handshake inside OpenCode host session", "interactive LLM tool-call turn", "semantic adoption", "real human acceptance"],
      certification: "none",
    },
  },
  cursor: {
    support: "observed_local_mcp_handshake",
    runtime_verification: {
      date: "2026-12-20",
      host: "Cursor Agent CLI",
      host_version: "2025.08.22-82fb571",
      runtime_tested: { mcp: "0.9.4", cli: "0.47.12", node: "26.5.0" },
      status: "mcp_stdio_tools_listed",
      config_surface_tested: "isolated workspace .cursor/mcp.json with cursor mcp list-tools kdna",
      tools_listed_count: 4,
      result: "cursor mcp list-tools kdna connected live to local MCP 0.9.4 stdio and enumerated all 4 advertised core tools (kdna.catalog, kdna.read with bounded all, kdna.diff, and kdna.propose); direct CLI 0.47.12 catalog read exited 0",
      interactive_model_turn_run: false,
      not_run: ["interactive LLM tool-call turn", "semantic adoption", "Cursor Desktop IDE UI hooks", "kdna.audit named model use", "real human acceptance"],
      certification: "none",
    },
  },
  antigravity: {
    support: "observed_local_config_registration",
    runtime_verification: {
      date: "2026-12-20",
      host: "Antigravity CLI (agy)",
      host_version: "1.5.32",
      runtime_tested: { mcp: "0.9.4", cli: "0.47.12", node: "26.5.0" },
      status: "config_registered_headless_rpc_unavailable",
      config_surface_tested: "isolated HOME via agy mcp add kdna -- <node> kdna-mcp.mjs --asset <fixture> --allow-read, agy mcp list, and live ~/.gemini/config/skills install/check",
      result: "agy mcp add registered kdna into .gemini/config/mcp_config.json and agy mcp list reported stdio enabled; agy mcp list does not execute a headless MCP initialize/tools/list probe; install.sh --antigravity --upgrade/--check succeeded cleanly against ~/.gemini/config/skills with symlink refusal intact; standalone MCP 0.9.4 stdio vector and direct CLI 0.47.12 catalog read exited 0",
      interactive_model_turn_run: false,
      not_run: ["headless MCP stdio handshake via agy host process", "interactive LLM tool-call turn", "semantic adoption", "real human acceptance"],
      certification: "none",
    },
  },
  workbuddy: {
    support: "environment_unavailable_headless_gui_only",
    runtime_verification: {
      date: "2026-12-15",
      host: "WorkBuddy Desktop (Electron GUI)",
      host_version: "5.12.3",
      runtime_tested: { mcp: "0.9.0", cli: "0.47.8", node: "26.5.0" },
      status: "gui_only_no_headless_mcp_cli",
      config_surface_tested: "local desktop bundle presence check plus shipped integrations/workbuddy/mcp.macos-linux.json stdio vector against MCP 0.9.0",
      result: "Desktop Electron bundle is installed locally but ships no headless CLI MCP healthcheck binary; standalone MCP 0.9.0 stdio vector and direct CLI 0.47.8 catalog read exited 0; interactive GUI MCP loading remains unverified",
      interactive_model_turn_run: false,
      not_run: ["interactive WorkBuddy Desktop GUI MCP startup", "interactive LLM tool-call turn", "semantic adoption", "Windows desktop execution", "real human acceptance"],
      certification: "none",
    },
  },
};
const evidenceScope = "This matrix separates non-LLM host runtime checks from interactive model turns. The frozen 2026-10-11 Codex CLI 0.154.0 cases remain the only observed interactive model turns (full, task, and forced-truncation stop). On 2026-12-20, non-LLM local checks verified live MCP 0.9.4 stdio connection on Claude Code 2.1.301 and 4-tool core listing (including kdna.read all) on Cursor Agent CLI 2025.08.22-82fb571, config registration without headless host MCP handshake on Antigravity CLI 1.5.32 (plus ~/.gemini/config/skills install/check) and OpenCode 2.6.5 (mcp.servers.kdna parsed cleanly by opencode debug config --standalone), while WorkBuddy Desktop 5.12.3 (checked 2026-12-15) remains GUI-only without a headless CLI verifier and GitHub Copilot-compatible hosts remain unassessed. Interactive model turns on non-Codex hosts, named-model audit use, external desktop hook execution, and real human acceptance remain unverified (certification: none).";
const {verifySource} = require("../mcp-server/scripts/verify-runtime-candidates.mjs");
function validateAgentSupport(root = ROOT, supplied) {
  const matrix = supplied ?? JSON.parse(fs.readFileSync(path.join(root,"docs/agent-support-matrix.json"),"utf8"));
  const pkg = JSON.parse(fs.readFileSync(path.join(root,"mcp-server/package.json"),"utf8"));
  assert.equal(matrix.schema_version,14);
  assert.equal(matrix.overall_status,"local_stdio_adapter");
  assert.deepEqual(matrix.candidate_runtime,runtime);
  assert.equal(pkg.version, "0.12.0");
  assert.equal(pkg.private, undefined);
  assert.deepEqual(matrix.local_stdio_cli_verification,expectedLocalVerification);
  assert.deepEqual(matrix.tool_surface,tools); assert.deepEqual(matrix.binding,binding);
  assert.deepEqual(matrix.protocol_capabilities,{
    release_stage:"candidate_0.12.0",
    published_baseline_mcp:"0.11.0",
    published_0_9_0_additions:["kdna.diff","kdna.propose","kdna.reload","resources"],
    release_0_9_1_additions:["reality_precedence_header"],
    release_0_9_2_additions:["slim_4_tool_list","legacy_tools_call_dispatch","kdna_read_auto_defaults","mcp_protocol_2026_07_28_stateless_and_discover"],
    release_0_9_3_additions:["cli_help_version_and_readable_stderr","kdna_read_default_compact_with_raw_full_opt_out","complete_core_tool_input_schemas_under_3200b","zero_disk_keychain_and_cmd_password_sources"],
    release_0_9_4_additions:["kdna_read_bounded_all_25j_32kib","antigravity_canonical_config_skills_root","opencode_mcp_servers_kdna_schema"],
    release_0_10_0_additions:["quality_contract_1_creator_alignment","step1_catalog_routing_cues_passthrough","install_sh_legacy_drift_cleanup"],
    release_0_10_1_additions:["ipc_routing_hints_preservation","kdna_catalog_compact_default","tail_volatile_ids_prompt_cache","unified_16_25mib_bounds","g1_native_plugin_manifests"],
    release_0_10_2_additions:["cli_0_49_0_lockstep_option_c_plus_r4_runtime_guard"],
    release_0_11_0_additions:["multi_asset_prompt_cache_prefix_stability"],
    release_0_12_0_additions:["cache_stable_byte_identical_reads","opt_in_receipt_out_and_meta_receipt","kdna_read_batch_selections_wire_dedup_section_and_max_brake_hops","same_major_semver_runtime_guard_and_has_calibration"],
    mcp_protocol_version:"2026-07-28",
    supported_protocol_versions:["2026-07-28","2025-11-25","2025-06-18","2025-03-26","2024-11-05"],
    stateless_2026_07_28:true,
    server_discover:true,
    legacy_dispatch_tools:legacyTools,
    advertised:{tools:{},resources:{subscribe:true,listChanged:true}},
    resource_uris:["kdna://asset/<asset_id>/overview","kdna://asset/<asset_id>/catalog","kdna://slot/<slot_index>/overview","kdna://slot/<slot_index>/catalog"],
    hot_refresh:"safe_stat_rotation_on_activate_with_generation_handle_invalidation",
    proposal_write_gate:"operator_startup_flag_only_auto_apply_false",
    local_stdio_verified:true,
    external_host_ui_verified:false
  });
  assert.deepEqual(matrix.lifecycle_hooks,{
    runner:"scripts/kdna-agent-hook.mjs",
    runtime:"pure_nodejs_zero_bash",
    events:["session-start","pre-tool-use","stop","verify-evidence"],
    lockfile:"kdna.lock",
    lock_schemas:["kdna.lock/1.0.0","kdna.lock/1.1.0"],
    evidence_receipt_schema:"kdna.evidence-receipt/0.1",
    recipes:[
      "integrations/claude-code/hooks.json",
      "integrations/codex/hooks-recipe.json",
      "integrations/opencode/hooks-recipe.json",
      "integrations/kdna-work/coworker-hooks.json",
      "integrations/git-hooks/pre-push"
    ],
    action_authorized:false,
    local_unit_tests_verified:true,
    external_desktop_host_hooks_verified:false,
    note:"Local pure-Node hook runner supports kdna.lock/1.0.0 and kdna.lock/1.1.0 (layers[], hard_floor) plus kdna.evidence-receipt/0.1, paired with 5 Class 1 deterministic native hook recipes. Default Claude Code hooks.json runs warn-only (exit 0, zero blocking on non-KDNA repos); explicit opt-in --strict fails closed with exit 2 and KDNA_EVIDENCE_STALE_HEAD on HEAD/worktree/digest/age drift, or KDNA_LOCK_INVALID_SCHEMA / KDNA_LOCK_MISSING_DIGEST / KDNA_LOCK_DIGEST_MISMATCH / KDNA_LOCK_SYMLINK_REFUSED / missing_asset on invalid locks. External desktop Host hook execution remains unverified."
  });
  if (fs.existsSync(path.join(root,"scripts"))) {
    assert.ok(fs.statSync(path.join(root,matrix.lifecycle_hooks.runner)).isFile());
    for (const recipe of matrix.lifecycle_hooks.recipes) {
      assert.ok(fs.statSync(path.join(root, recipe)).isFile(), `missing recipe ${recipe}`);
    }
  }
  assert.deepEqual(matrix.evidence_dimensions,dimensions);
  assert.deepEqual(matrix.presentation,presentation);
  assert.equal(matrix.evidence_scope,evidenceScope);
  assert.equal(Object.hasOwn(matrix,"historical_previous_matrix"),false);
  const source = verifySource(path.join(root,"mcp-server"));
  assert.deepEqual(pkg.kdna_runtime, {
    cli: runtime.cli, core: runtime.core, read: runtime.read, read_contract: runtime.read_contract,
  });
  assert.deepEqual(matrix.validation,{source_stdio:"mcp-server/test/mcp-protocol.test.mjs",direct_cli:"mcp-server/test/explicit-cli-flow.test.mjs",packed_stdio:"mcp-server/test/packed-consumer.test.mjs"});
  for (const file of Object.values(matrix.validation)) assert.ok(fs.statSync(path.join(root,file)).isFile());
  assert.deepEqual(matrix.agents.map(a=>a.id),["codex","claude-code","opencode","cursor","copilot-compatible","antigravity","workbuddy"]);
  const fence = String.fromCharCode(96).repeat(3);
  const vectors = matrix.agents.map(agent=>{
    assert.equal(agent.adapter,"operator_bound_local_stdio");
    if (agent.id === "codex") {
      assert.equal(agent.support,"observed_native_public_read_case");
      assert.deepEqual(agent.observation,codexObservation);
      assert.deepEqual(agent.task_observation,codexTaskObservation);
      assert.deepEqual(agent.truncation_observation,codexTruncationObservation);
      assert.equal(Object.hasOwn(agent,"runtime_verification"),false);
    } else if (Object.hasOwn(expectedHostVerifications, agent.id)) {
      const expected = expectedHostVerifications[agent.id];
      assert.equal(agent.support, expected.support);
      assert.deepEqual(agent.runtime_verification, expected.runtime_verification);
      assert.equal(agent.runtime_verification.interactive_model_turn_run, false);
      assert.equal(agent.runtime_verification.certification, "none");
      assert.equal(Object.hasOwn(agent,"observation"),false);
      assert.equal(Object.hasOwn(agent,"task_observation"),false);
      assert.equal(Object.hasOwn(agent,"truncation_observation"),false);
    } else {
      assert.equal(agent.support,"unassessed");
      assert.equal(Object.hasOwn(agent,"runtime_verification"),false);
      assert.equal(Object.hasOwn(agent,"observation"),false);
      assert.equal(Object.hasOwn(agent,"task_observation"),false);
      assert.equal(Object.hasOwn(agent,"truncation_observation"),false);
    }
    const guide = fs.readFileSync(path.join(root,agent.guide),"utf8");
    const blocks = [...guide.matchAll(new RegExp(fence+"json\\s*\\n([\\s\\S]*?)\\n"+fence,"g"))];
    assert.ok(blocks.length>=1,agent.guide);
    const vector = JSON.parse(blocks[0][1]);
    assert.deepEqual(vector,{command:"/absolute/path/to/node",args:["/absolute/installed/mcp-server/bin/kdna-mcp.mjs","--asset","/absolute/selected.kdna","--allow-read"]});
    for (const key of ["mcp","cli","core","read","read_contract"]) assert.ok(guide.includes(runtime[key]), agent.guide + ": stale " + key + " coordinate");
    const cliCoordinate = `@aikdna/kdna-cli@${runtime.cli}`;
    for (const example of [
      `npx -y ${cliCoordinate} --help`,
      `npm install -g ${cliCoordinate}`,
      `CLI ${runtime.cli} for MCP ${runtime.mcp}`,
    ]) assert.ok(guide.includes(example), agent.guide + ": stale installation example " + example);
    for (const token of ["presentation", "view_budget_bytes", "content_aliases", "handle_ref", "kdna.audit", "audit_ref"]) assert.ok(guide.includes(token),agent.guide + ": missing " + token);
    assert.doesNotMatch(guide,/NOT_RUN/);
    assert.doesNotMatch(guide,/unpublished to npm/i, agent.guide + ": stale unpublished header");
    return {id:agent.id,guide:agent.guide,vector};
  });
  const loader=fs.readFileSync(path.join(root,"kdna-loader/SKILL.md"),"utf8");
  assert.match(loader, /^---\n[\s\S]*?\bname:\s*kdna-loader\b[\s\S]*?\bversion:\s*0\.50\.0\b[\s\S]*?\bcli_target:\s*"?@aikdna\/kdna-cli@0\.50\.0"?[\s\S]*?\n---/);
  for (const token of ["argv","mandatory","not_evaluated","kdna.cancel","--session --allow-read","--asset-password-file"]) assert.ok(loader.includes(token),token);
  const contract=fs.readFileSync(path.join(root,"docs/KDNA_LOADER_CONTRACT.md"),"utf8");
  assert.match(contract,/not a second public/);
  return {status:"SOURCE_AND_GUIDE_STRUCTURE_VALID",runtime,tools,source,guide_vectors:vectors,proof_limit:"Source archives, graph, guide structure, and non-LLM local host runtime checks only; actual process tests run separately. Separate bounded Codex CLI full and task cases remain the only observed interactive model turns; forced truncation establishes stopping only. Named-model audit use, non-Codex interactive turns, external desktop hook execution, and human acceptance remain unverified."};
}
module.exports={validateAgentSupport};
if(require.main===module) {
  if(process.argv.length!==2) throw new Error("No authority-file or command-line overrides are accepted");
  console.log(JSON.stringify(validateAgentSupport(),null,2));
}
