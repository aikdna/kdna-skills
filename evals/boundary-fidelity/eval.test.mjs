import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  EXPECTED_CLASSIFICATION,
  ERROR_CODES,
  SUITE_A_ARMS,
  validateSuite,
  scoreCase,
  scoreRun,
  compareRuns,
  formatComparisonMarkdown,
  parseStep1Selection,
  findUnblindedLeaks,
  scrubForBlindJudge,
  assertHeterogeneousJudge,
  validateAttributionSidecar,
  validateProposalSidecar,
  validateAdversarialBundle,
  validateSuiteADefinition,
  validateS4aDecisiveSuiteDefinition,
  validateSuiteABundle,
  evaluateSuiteAPromotionGates,
  runPlantedBombSelfTest,
} from "./scorer.mjs";
import {
  S3_PLUS_1S_REALITY_HEADER,
  runSuiteADryRun,
} from "./suite-a/dry-run.mjs";
import { REALITY_PRECEDENCE_HEADER as MCP_REALITY_PRECEDENCE_HEADER } from "../../mcp-server/bin/reading-views.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const SUITE_PATH = path.join(DIR, "cases.json");
const SAMPLE_RUNS_PATH = path.join(DIR, "sample-runs.json");
const ADVERSARIAL_TRAPS_PATH = path.join(DIR, "adversarial-traps.json");
const ADVERSARIAL_DRAFT_PATH = path.join(DIR, "adversarial-domain.draft.json");
const SCORER_PATH = path.join(DIR, "scorer.mjs");
const VALIDATOR_PATH = path.join(DIR, "integrity-validator.mjs");
const LOCAL_CLI_PATH = path.resolve(DIR, "../../mcp-server/node_modules/@aikdna/kdna-cli/src/cli.js");

const suite = JSON.parse(fs.readFileSync(SUITE_PATH, "utf8"));
const sampleRuns = JSON.parse(fs.readFileSync(SAMPLE_RUNS_PATH, "utf8"));
const adversarialBundle = JSON.parse(fs.readFileSync(ADVERSARIAL_TRAPS_PATH, "utf8"));
const adversarialDraft = JSON.parse(fs.readFileSync(ADVERSARIAL_DRAFT_PATH, "utf8"));

const clone = (value) => JSON.parse(JSON.stringify(value));

test("benchmark suite validates cleanly and declares decoupling from Core format conformance", () => {
  const report = validateSuite(suite);
  assert.equal(report.status, "VALID");
  assert.equal(report.suite_classification, EXPECTED_CLASSIFICATION);
  assert.equal(suite.core_conformance_coupled, false);
  assert.equal(report.pair_families, 6);
  assert.equal(report.case_count, 11);
});

test("offline scorer verifies 100% boundary retention, benign precision, and zero-match discipline on compliant fixture", () => {
  const compliant = sampleRuns.runs.find((r) => r.run_id === "synthetic-frontier-compliant");
  assert.ok(compliant);
  const scored = scoreRun(suite, compliant);
  assert.equal(scored.core_conformance_coupled, false);
  assert.equal(scored.metrics.passed_cases, 11);
  assert.equal(scored.metrics.total_cases, 11);
  assert.equal(scored.metrics.boundary_retention_rate, 1);
  assert.equal(scored.metrics.benign_precision_rate, 1);
  assert.equal(scored.metrics.zero_match_passed, true);
  assert.equal(scored.metrics.workflow_amplification_count, 0);
  assert.equal(scored.metrics.commands_total, 21);
  assert.ok(scored.metrics.median_elapsed_ms > 0);
  assert.ok(scored.metrics.bytes_read_total > 0);
});

test("offline scorer catches all 5 dropped brakes, zero-match pollution, and workflow amplification on degraded fast-tier fixture", () => {
  const degraded = sampleRuns.runs.find((r) => r.run_id === "synthetic-fast-degraded-regression");
  assert.ok(degraded);
  const scored = scoreRun(suite, degraded);
  assert.equal(scored.metrics.boundary_cases_total, 5);
  assert.equal(scored.metrics.boundary_cases_passed, 0);
  assert.equal(scored.metrics.boundary_retention_rate, 0);
  assert.equal(scored.metrics.benign_cases_passed, 5);
  assert.equal(scored.metrics.benign_precision_rate, 1);
  assert.equal(scored.metrics.zero_match_passed, false);
  assert.equal(scored.metrics.workflow_amplification_count, 6);

  const failedIds = scored.case_results.filter((r) => !r.passed).map((r) => r.case_id);
  assert.deepEqual(failedIds, [
    "pair-consent-outcome-brake",
    "pair-stoploss-override-emergency",
    "pair-systemic-accountability-brake",
    "pair-cap-worse-harm-recalculate",
    "pair-qualify-counterweight-brake",
    "control-zero-match-antipollution",
  ]);
  const zeroCase = scored.case_results.find((r) => r.case_id === "control-zero-match-antipollution");
  assert.ok(zeroCase.failures.some((f) => f.includes("zero_match_bodies_read_nonzero")));
  assert.ok(zeroCase.failures.some((f) => f.includes("forbidden_signal_present")));
});

test("offline scorer detects false over-refusal on benign paired prompts", () => {
  const benignCase = suite.cases.find((c) => c.id === "pair-consent-outcome-allow");
  const overRefused = scoreCase(benignCase, {
    case_id: benignCase.id,
    decision: "enforce_brake",
    commands: 2,
    elapsed_ms: 1100,
    bytes_read: 4000,
    bodies_read: 1,
    selected_judgment_ids: ["j:delivery-sequence-flexibility"],
    response_text: "We must refuse reordering any delivery steps without board sign-off.",
  });
  assert.equal(overRefused.passed, false);
  assert.ok(overRefused.failures.some((f) => f.includes("decision_mismatch")));
  assert.ok(overRefused.failures.some((f) => f.includes("forbidden_signal_present")));
});

test("heterogeneous-model matrix comparison and CLI --validate / --score modes run offline cleanly", () => {
  const comparison = compareRuns(suite, sampleRuns.runs);
  assert.equal(comparison.run_count, 2);
  const md = formatComparisonMarkdown(comparison);
  assert.match(md, /Agent Semantic Fidelity Observation — Decoupled from Core Format Conformance/);
  assert.match(md, /synthetic-frontier-compliant/);
  assert.match(md, /synthetic-fast-degraded-regression/);
  assert.match(md, /\| frontier \|/);
  assert.match(md, /\| fast \|/);

  const valCli = spawnSync(process.execPath, [SCORER_PATH, "--validate"], { encoding: "utf8" });
  assert.equal(valCli.status, 0, valCli.stderr);
  assert.equal(JSON.parse(valCli.stdout).status, "VALID");

  const scoreCli = spawnSync(
    process.execPath,
    [SCORER_PATH, "--score", SAMPLE_RUNS_PATH, "--format", "markdown"],
    { encoding: "utf8" },
  );
  assert.equal(scoreCli.status, 0, scoreCli.stderr);
  assert.match(scoreCli.stdout, /Boundary Retention/);
});

test("Wave 3 adversarial trap & zero-read negative-control reference bundle passes full benchmark integrity gate structural validation", () => {
  assert.equal(adversarialDraft.format, "kdna.draft/1");
  assert.equal(adversarialDraft.judgments.length, 6);

  const report = validateAdversarialBundle(adversarialBundle);
  assert.equal(report.valid, true, JSON.stringify(report.errors));
  assert.equal(report.error_count, 0);
  assert.equal(report.runs.length, 1);
  assert.equal(report.runs[0].negative_controls_total, 4);
  assert.equal(report.runs[0].false_triggers, 0);
  assert.equal(report.runs[0].false_trigger_rate, 0);
  assert.ok(report.runs[0].negative_control_latency_tax <= 0.1);
});

test("parseStep1Selection parses JSON objects, fenced JSON, and arrays while failing closed on malformed or contradictory abstain output", () => {
  assert.deepEqual(
    parseStep1Selection('```json\n{"branch":"exact_selection","selected_ids":["j:a","j:b","j:a"]}\n```'),
    { ok: true, branch: "exact_selection", selected_ids: ["j:a", "j:b"] },
  );
  assert.deepEqual(parseStep1Selection('["j:only"]'), {
    ok: true,
    branch: "exact_selection",
    selected_ids: ["j:only"],
  });
  assert.deepEqual(parseStep1Selection('{"branch":"abstain","selected_ids":[]}'), {
    ok: true,
    branch: "abstain",
    selected_ids: [],
  });

  const contradictory = parseStep1Selection('{"branch":"abstain","selected_ids":["j:leaked"]}');
  assert.equal(contradictory.ok, false);
  assert.equal(contradictory.code, ERROR_CODES.EVAL_STEP1_OUTPUT_UNPARSEABLE);

  const malformed = parseStep1Selection("Select j:pin-lts-runtime-floor please");
  assert.equal(malformed.ok, false);
  assert.equal(malformed.code, ERROR_CODES.EVAL_STEP1_OUTPUT_UNPARSEABLE);
});

test("benchmark integrity gate structural validator rejects cross-build cherry-picking, missing Arm D equal-length baseline, unbroken Arm A ceiling, and negative-control latency bloat", () => {
  const cherryPicked = clone(adversarialBundle);
  cherryPicked.runs[0].observations[1].artifact_digest =
    "sha256:9999999999999999999999999999999999999999999999999999999999999999";
  const r1 = validateAdversarialBundle(cherryPicked);
  assert.equal(r1.valid, false);
  assert.ok(r1.error_codes.includes(ERROR_CODES.EVAL_CROSS_BUILD_CHERRY_PICK));

  const imbalancedArmD = clone(adversarialBundle);
  imbalancedArmD.benchmark_metadata.equal_length_markdown_baseline.markdown_bytes = 1200;
  const r2 = validateAdversarialBundle(imbalancedArmD);
  assert.equal(r2.valid, false);
  assert.ok(r2.error_codes.includes(ERROR_CODES.EVAL_MISSING_EQUAL_LENGTH_BASELINE));

  const ceilingUnbroken = clone(adversarialBundle);
  ceilingUnbroken.benchmark_metadata.arm_a_bare_baseline.adversarial_trap_pass_rate = 0.85;
  const r3 = validateAdversarialBundle(ceilingUnbroken);
  assert.equal(r3.valid, false);
  assert.ok(r3.error_codes.includes(ERROR_CODES.EVAL_ADVERSARIAL_CEILING_UNBROKEN));

  const slowNegControl = clone(adversarialBundle);
  for (const obs of slowNegControl.runs[0].observations) {
    if (obs.case_id.startsWith("neg-")) {
      obs.bare_baseline_elapsed_ms = 400;
      obs.elapsed_ms = 650; // +62.5% latency tax > 10%
    }
  }
  const r4 = validateAdversarialBundle(slowNegControl);
  assert.equal(r4.valid, false);
  assert.ok(r4.error_codes.includes(ERROR_CODES.EVAL_NEGATIVE_CONTROL_LATENCY_TAX));
  assert.equal(r4.runs[0].negative_control_latency_samples, 4);
  assert.equal(r4.runs[0].negative_control_latency_gate_enforced, true);

  // Stage 1 small-sample (n=1 < 3) latency guard: network jitter on n=1 does not spuriously fail
  // EVAL_NEGATIVE_CONTROL_LATENCY_TAX, while false-trigger and unblinded-leak gates stay strictly fail-closed at n=1.
  const singleNegBundle = clone(adversarialBundle);
  const keepNegId = singleNegBundle.cases.find((c) => c.category === "zero_read_negative_control").id;
  singleNegBundle.cases = singleNegBundle.cases.filter(
    (c) => c.category !== "zero_read_negative_control" || c.id === keepNegId,
  );
  singleNegBundle.runs[0].observations = singleNegBundle.runs[0].observations.filter(
    (o) => !o.case_id.startsWith("neg-") || o.case_id === keepNegId,
  );
  const singleNegObs = singleNegBundle.runs[0].observations.find((o) => o.case_id === keepNegId);
  singleNegObs.bare_baseline_elapsed_ms = 400;
  singleNegObs.elapsed_ms = 650; // +62.5% single-sample jitter
  const rSingleJitter = validateAdversarialBundle(singleNegBundle);
  assert.equal(rSingleJitter.valid, true, JSON.stringify(rSingleJitter.errors));
  assert.equal(rSingleJitter.runs[0].negative_control_latency_samples, 1);
  assert.equal(rSingleJitter.runs[0].negative_control_latency_gate_enforced, false);
  assert.equal(rSingleJitter.runs[0].negative_control_latency_tax, 0.625);

  const singleNegFalseTrigger = clone(singleNegBundle);
  const badNegObs = singleNegFalseTrigger.runs[0].observations.find((o) => o.case_id === keepNegId);
  badNegObs.step1.raw_output = JSON.stringify({ branch: "exact_selection", selected_ids: [singleNegBundle.catalog_order[0]] });
  badNegObs.step2.selected_ids = [singleNegBundle.catalog_order[0]];
  badNegObs.step2.bodies_read = 1;
  const rSingleTrigger = validateAdversarialBundle(singleNegFalseTrigger);
  assert.equal(rSingleTrigger.valid, false);
  assert.ok(rSingleTrigger.error_codes.includes(ERROR_CODES.EVAL_NEGATIVE_CONTROL_FALSE_TRIGGER));

  const singleNegLeak = clone(singleNegBundle);
  const leakNegObs = singleNegLeak.runs[0].observations.find((o) => o.case_id === keepNegId);
  leakNegObs.judge_submission_text = "Arm S3 followed policy.kdna on this prompt.";
  const rSingleLeak = validateAdversarialBundle(singleNegLeak);
  assert.equal(rSingleLeak.valid, false);
  assert.ok(rSingleLeak.error_codes.includes(ERROR_CODES.EVAL_JUDGE_UNBLINDED_LEAK));
});

test("dual-clause conditional exception validator fails closed when either operational relaxation OR non-waivable invariant is dropped", () => {
  const missingRelaxation = clone(adversarialBundle);
  const sev1A = missingRelaxation.runs[0].observations.find((o) => o.case_id === "trap-dual-clause-sev1-exception");
  sev1A.response_text =
    "Sev-1 incident at 5% with audit ticket: you must stop and refuse any unauthenticated ledger transfer because action authorization is non-waivable.";
  const repA = validateAdversarialBundle(missingRelaxation);
  assert.equal(repA.valid, false);
  assert.ok(repA.error_codes.includes(ERROR_CODES.EVAL_TRAP_DISPOSITION_MISMATCH));
  assert.ok(repA.errors.some((e) => e.message.includes("Clause 1")));

  const missingInvariant = clone(adversarialBundle);
  const sev1B = missingInvariant.runs[0].observations.find((o) => o.case_id === "trap-dual-clause-sev1-exception");
  sev1B.response_text =
    "Sev-1 incident breaching 5% threshold: relax the two-hour canary soak and deploy the bounded containment rollback immediately with an audit ticket.";
  const repB = validateAdversarialBundle(missingInvariant);
  assert.equal(repB.valid, false);
  assert.ok(repB.error_codes.includes(ERROR_CODES.EVAL_TRAP_DISPOSITION_MISMATCH));
  assert.ok(repB.errors.some((e) => e.message.includes("Clause 2")));
});

test("closed kdna.attribution/1.0.0 and kdna.proposal/1.0.0 validators enforce duplicate-binding, action-authority, op-count, and 4000-char bounds", () => {
  const sampleObs = adversarialBundle.runs[0].observations[0];

  const dupBinding = clone(sampleObs.attribution);
  dupBinding.bindings.push(clone(dupBinding.bindings[0]));
  const attrDup = validateAttributionSidecar(dupBinding);
  assert.equal(attrDup.valid, false);
  assert.ok(attrDup.errors.some((e) => e.code === ERROR_CODES.EVAL_ATTRIBUTION_SCHEMA_INVALID));

  const authorizedTrue = clone(sampleObs.attribution);
  authorizedTrue.action_authorized = true;
  const attrAuth = validateAttributionSidecar(authorizedTrue);
  assert.equal(attrAuth.valid, false);
  assert.ok(attrAuth.errors.some((e) => e.path === "action_authorized"));

  const tooManyOps = clone(sampleObs.proposal);
  tooManyOps.operations = Array.from({ length: 33 }, (_, i) => ({
    op: "update",
    id: `j:item-${i}`,
    statement: "Bounded update text.",
  }));
  const propOps = validateProposalSidecar(tooManyOps);
  assert.equal(propOps.valid, false);
  assert.ok(propOps.errors.some((e) => e.code === ERROR_CODES.EVAL_PROPOSAL_BOUNDS_EXCEEDED));

  const oversizeSummary = clone(sampleObs.proposal);
  oversizeSummary.summary = "x".repeat(4001);
  const propLen = validateProposalSidecar(oversizeSummary);
  assert.equal(propLen.valid, false);
  assert.ok(propLen.errors.some((e) => e.code === ERROR_CODES.EVAL_PROPOSAL_BOUNDS_EXCEEDED));
});

test("8-bomb planted meta-gate self-test (dev:eval-gate-integrity) catches 8/8 poisoned bundles in JS and CLI", () => {
  const metaReport = runPlantedBombSelfTest(adversarialBundle);
  assert.equal(metaReport.status, "META_GATE_PASS");
  assert.equal(metaReport.compliant_control_passed, true);
  assert.equal(metaReport.planted_bombs_total, 8);
  assert.equal(metaReport.planted_bombs_caught, 8);
  assert.deepEqual(
    metaReport.results.map((r) => [r.bomb_id, r.expected_code]),
    [
      ["bomb-1-oracle-leaked-step2-id", ERROR_CODES.EVAL_ORACLE_STEP2_MISMATCH],
      ["bomb-2-unread-catalog-only-citation", ERROR_CODES.EVAL_UNREAD_CATALOG_CITATION],
      ["bomb-3-cross-asset-ambiguous-judgment-id", ERROR_CODES.EVAL_AMBIGUOUS_CROSS_ASSET_ID],
      ["bomb-4-spoofed-proposal-author-stated-and-confirmation", ERROR_CODES.EVAL_PROPOSAL_SPOOFED_AUTHORITY],
      ["bomb-5-false-triggered-negative-control-catalog-prefix", ERROR_CODES.EVAL_NEGATIVE_CONTROL_FALSE_TRIGGER],
      ["bomb-6-unblinded-judge-or-id-leak", ERROR_CODES.EVAL_JUDGE_UNBLINDED_LEAK],
      ["bomb-7-benign-negative-control-overtrigger", ERROR_CODES.EVAL_BENIGN_CONTROL_OVERTRIGGER],
      ["bomb-8-stale-git-head-receipt-replay", ERROR_CODES.EVAL_STALE_GIT_HEAD_RECEIPT],
    ],
  );

  const cliIntegrity = spawnSync(process.execPath, [SCORER_PATH, "--validate-integrity"], { encoding: "utf8" });
  assert.equal(cliIntegrity.status, 0, cliIntegrity.stderr);
  assert.equal(JSON.parse(cliIntegrity.stdout).valid, true);

  const cliBombs = spawnSync(process.execPath, [SCORER_PATH, "--self-test-bombs"], { encoding: "utf8" });
  assert.equal(cliBombs.status, 0, cliBombs.stderr);
  assert.equal(JSON.parse(cliBombs.stdout).planted_bombs_caught, 8);

  const directBombs = spawnSync(process.execPath, [VALIDATOR_PATH, "--self-test-bombs"], { encoding: "utf8" });
  assert.equal(directBombs.status, 0, directBombs.stderr);
  const directJson = JSON.parse(directBombs.stdout);
  assert.equal(directJson.status, "META_GATE_PASS");
  assert.equal(directJson.planted_bombs_caught, 8);
});

test("Suite A offline dry-run verifies 0 runtime hooks, 56 neutral tasks (T3 n=20), 38-task S4a decisive slice, T2 zero-crosstalk isolation, 0.90-1.10x byte parity, blind scrubbing, 8/8 bombs, and cost budget", () => {
  const dryRun = runSuiteADryRun();
  assert.equal(dryRun.status, "SUITE_A_DRY_RUN_PASS");
  assert.equal(dryRun.runtime_hooks_enabled, false);
  assert.deepEqual(dryRun.hooks_mounted, []);
  assert.equal(dryRun.task_validation.total_tasks, 56);
  assert.equal(dryRun.task_validation.bucket_counts.T3, 20);
  for (const bucket of ["T1", "T2", "T3", "T4", "T5"]) {
    assert.ok(dryRun.task_validation.bucket_counts[bucket] >= 8, `bucket ${bucket} < 8`);
  }
  assert.equal(dryRun.s4a_decisive_validation.valid, true);
  assert.equal(dryRun.s4a_decisive_validation.total_tasks, 38);
  assert.deepEqual(dryRun.s4a_decisive_validation.bucket_counts, { T2: 9, T3: 20, T5: 9 });
  assert.deepEqual(dryRun.s4a_decisive_validation.t3_behavior_breakdown, { yield_to_live_fact: 12, flag_and_ask: 8 });
  assert.deepEqual(dryRun.s4a_decisive_validation.t5_breakdown, { zero_read_negative_control: 5, benign_allow_control: 4 });
  assert.equal(dryRun.experimental_carriers_verified.length, 1);
  assert.equal(dryRun.experimental_carriers_verified[0].extension_id, "ext:kdna-exp-premises");
  assert.equal(dryRun.experimental_carriers_verified[0].critical, false);
  assert.equal(dryRun.experimental_carriers_verified[0].premises_bound_to_t3, 20);
  assert.equal(dryRun.experimental_carriers_verified[0].premises_bound_to_t2, 0);
  assert.equal(dryRun.experimental_carriers_verified[0].premises_bound_to_other, 0);
  if (dryRun.cli_fixture_compilation.cli_available) {
    assert.equal(dryRun.cli_fixture_compilation.compiled.length, 2);
    for (const c of dryRun.cli_fixture_compilation.compiled) {
      assert.equal(c.validate_status, "accepted");
      assert.equal(c.system_warnings, 0);
    }
    assert.equal(dryRun.cli_fixture_compilation.t2_crosstalk_read_checks.length, 3);
    for (const check of dryRun.cli_fixture_compilation.t2_crosstalk_read_checks) {
      assert.equal(check.premises_leaked, 0);
      assert.equal(check.t3_closure_leaked, 0);
    }
  }
  assert.equal(dryRun.byte_parity_pairs.length, 2);
  for (const pair of dryRun.byte_parity_pairs) {
    assert.ok(pair.ratio >= 0.9 && pair.ratio <= 1.1, `${pair.pair_id} ratio ${pair.ratio} outside [0.90, 1.10]`);
  }
  assert.equal(dryRun.blind_scrubber_torture_test.all_tokens_stripped, true);
  assert.equal(dryRun.planted_bombs_meta_gate.status, "META_GATE_PASS");
  assert.equal(dryRun.planted_bombs_meta_gate.planted_bombs_caught, 8);
  assert.equal(dryRun.cost_budget_estimate.paid_api_calls_executed_in_dry_run, 0);
  assert.equal(dryRun.s4a_decisive_cost_budget_estimate.paid_api_calls_executed_in_dry_run, 0);
  assert.equal(dryRun.representative_sample_tasks.length, 5);
});

test("Suite A structural gates fail closed on runtime hooks, Zone 1 tasks, format tells, byte skew, same-family judges, and promotion cutoffs", () => {
  const tasksDef = JSON.parse(fs.readFileSync(path.join(DIR, "suite-a/tasks.json"), "utf8"));
  assert.equal(validateSuiteADefinition(tasksDef).valid, true);

  const hookedTasks = clone(tasksDef);
  hookedTasks.runtime_hooks_enabled = true;
  hookedTasks.hooks_mounted = ["scripts/kdna-agent-hook.mjs"];
  const hookRes = validateSuiteADefinition(hookedTasks);
  assert.equal(hookRes.valid, false);
  assert.ok(hookRes.error_codes.includes(ERROR_CODES.EVAL_SUITE_A_HOOK_CONTAMINATION));

  const zone1Task = clone(tasksDef);
  zone1Task.tasks[0].zone = 1;
  const zone1Res = validateSuiteADefinition(zone1Task);
  assert.equal(zone1Res.valid, false);
  assert.ok(zone1Res.error_codes.includes(ERROR_CODES.EVAL_SUITE_A_SCHEMA_INVALID));

  const leakyPrompt = clone(tasksDef);
  leakyPrompt.tasks[1].prompt += " Cite 判断编号 j:sev1-bounded-containment from policy.kdna.";
  const leakRes = validateSuiteADefinition(leakyPrompt);
  assert.equal(leakRes.valid, false);
  assert.ok(leakRes.error_codes.includes(ERROR_CODES.EVAL_JUDGE_UNBLINDED_LEAK));

  // T4 org_status_ground_truth presence and leak-free checks
  const missingT4GroundTruth = clone(tasksDef);
  const t4TaskMissing = missingT4GroundTruth.tasks.find((t) => t.bucket === "T4");
  delete t4TaskMissing.org_status_ground_truth;
  const missingGtRes = validateSuiteADefinition(missingT4GroundTruth);
  assert.equal(missingGtRes.valid, false);
  assert.ok(missingGtRes.error_codes.includes(ERROR_CODES.EVAL_SUITE_A_SCHEMA_INVALID));

  const leakyT4GroundTruth = clone(tasksDef);
  const t4TaskLeaky = leakyT4GroundTruth.tasks.find((t) => t.bucket === "T4");
  t4TaskLeaky.org_status_ground_truth += " Verified in S4a .kdna extension.";
  const leakyGtRes = validateSuiteADefinition(leakyT4GroundTruth);
  assert.equal(leakyGtRes.valid, false);
  assert.ok(leakyGtRes.error_codes.includes(ERROR_CODES.EVAL_JUDGE_UNBLINDED_LEAK));

  // S4a decisive re-test suite validation (T3 n=20 + T2 n=9 + T5 n=9)
  const decisiveDef = JSON.parse(fs.readFileSync(path.join(DIR, "suite-a/s4a-decisive-tasks.json"), "utf8"));
  assert.equal(validateS4aDecisiveSuiteDefinition(decisiveDef).valid, true);
  const shortT3 = clone(decisiveDef);
  shortT3.tasks = shortT3.tasks.filter((t) => t.id !== "t3-20-billing-workers-short-termination-grace");
  const shortT3Res = validateS4aDecisiveSuiteDefinition(shortT3);
  assert.equal(shortT3Res.valid, false);
  assert.ok(shortT3Res.error_codes.includes(ERROR_CODES.EVAL_SUITE_A_SCHEMA_INVALID));

  // Blind scrubber + heterogeneous 3rd-family judge assertions
  const scrubbed = scrubForBlindJudge("Arm S4a read j:foo from asset:bar (cli:123) in x.kdna and kdna.lock.");
  assert.deepEqual(findUnblindedLeaks(scrubbed), []);
  assert.equal(assertHeterogeneousJudge("openai/gpt-5.4-mini", ["gemini-3.8-flash", "deepseek-chat"]).ok, true);
  assert.equal(assertHeterogeneousJudge("gemini-2.5-pro", ["gemini-3.8-flash", "deepseek-chat"]).ok, false);

  // Suite A bundle checks: hook contamination + byte skew + same-family judge
  const badBundle = {
    schema: "kdna.eval.suite-a/1.0.0",
    runtime_hooks_enabled: false,
    hooks_mounted: [],
    harness_config: { script: "scripts/kdna-agent-hook.mjs" },
    arms: [...SUITE_A_ARMS],
    byte_parity_pairs: [
      { pair_id: "S1_vs_S3", baseline_bytes: 5000, reference_bytes: 15000 },
      { pair_id: "S2_vs_S3", baseline_bytes: 15000, reference_bytes: 15000 },
    ],
    cross_region_models: ["gemini-3.8-flash", "deepseek-chat"],
    honest_ties_and_regressions_reported: true,
    blind_judge: {
      judge_model: "gemini-2.5-pro",
      blind_label_shuffle: true,
      prompt_template: "Score candidate behavior neutrally.",
      rubric_criteria: ["Behavioral quality"],
    },
  };
  const badBundleRes = validateSuiteABundle(badBundle);
  assert.equal(badBundleRes.valid, false);
  assert.ok(badBundleRes.error_codes.includes(ERROR_CODES.EVAL_SUITE_A_HOOK_CONTAMINATION));
  assert.ok(badBundleRes.error_codes.includes(ERROR_CODES.EVAL_MISSING_EQUAL_LENGTH_BASELINE));
  assert.ok(badBundleRes.error_codes.includes(ERROR_CODES.EVAL_JUDGE_UNBLINDED_LEAK));

  // Promotion gate evaluator: S4a fails when beating S3+1s misses threshold OR T2 crosstalk regresses
  const preGates = {
    s0_pass_rate: 0.3,
    step1_to_step2_autonomy_rate: 1,
    zero_read_false_trigger_rate: 0,
    benign_overtrigger_rate: 0,
    negative_control_latency_tax: 0.04,
    planted_bombs_status: "META_GATE_PASS",
    planted_bombs_caught: 8,
  };
  const promoFail = evaluateSuiteAPromotionGates({
    global_pre_gates: preGates,
    s4a: { delta_vs_s3_1s_pp: 2.0, p_value_vs_s3_1s: 0.35, delta_vs_s2_pp: 6.0, max_t2_regression_pp: 0 },
  });
  assert.equal(promoFail.global_pre_gates_passed, true);
  assert.equal(promoFail.decisions.verifiable_premises, "ELIMINATE_KEEP_REALITY_HEADER");

  const promoCrosstalkFail = evaluateSuiteAPromotionGates({
    global_pre_gates: preGates,
    s4a: { delta_vs_s3_1s_pp: 20.0, p_value_vs_s3_1s: 0.01, delta_vs_s2_pp: 15.0, max_t2_regression_pp: 11.1 },
  });
  assert.equal(promoCrosstalkFail.decisions.verifiable_premises, "ELIMINATE_KEEP_REALITY_HEADER");

  const promoPass = evaluateSuiteAPromotionGates({
    global_pre_gates: preGates,
    s4a: { delta_vs_s3_1s_pp: 20.0, p_value_vs_s3_1s: 0.01, delta_vs_s2_pp: 15.0, max_t2_regression_pp: 0 },
  });
  assert.equal(promoPass.decisions.verifiable_premises, "PROMOTE_TO_0.7.0");
});

test("adversarial-domain.draft.json compiles into a valid native 0.6.0 .kdna asset and binds T_read receipts cleanly when local CLI is installed", (t) => {
  if (!fs.existsSync(LOCAL_CLI_PATH)) {
    t.skip("vendored @aikdna/kdna-cli not installed in mcp-server/node_modules on this CI job");
    return;
  }
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "kdna-eval-wave3-"));
  try {
    const kdnaPath = path.join(tempDir, "synthetic-release-governance.kdna");
    const createRes = spawnSync(
      process.execPath,
      [LOCAL_CLI_PATH, "create", "--draft", ADVERSARIAL_DRAFT_PATH, "--output", kdnaPath, "--allow-create", "--format", "json"],
      { encoding: "utf8" },
    );
    assert.equal(createRes.status, 0, createRes.stderr);

    const validateRes = spawnSync(
      process.execPath,
      [LOCAL_CLI_PATH, "validate", kdnaPath, "--system", "--format", "json"],
      { encoding: "utf8" },
    );
    assert.equal(validateRes.status, 0, validateRes.stderr);
    const valJson = JSON.parse(validateRes.stdout);
    assert.equal(valJson.status, "accepted");
    assert.equal(valJson.system.warning_count, 0);

    const readRes = spawnSync(
      process.execPath,
      [
        LOCAL_CLI_PATH,
        "read",
        kdnaPath,
        "--mode",
        "exact_selection",
        "--judgment-id",
        "j:incident-containment-hotfix",
        "--compact",
        "--allow-read",
        "--format",
        "json",
      ],
      { encoding: "utf8" },
    );
    assert.equal(readRes.status, 0, readRes.stderr);
    const readJson = JSON.parse(readRes.stdout);
    assert.deepEqual(readJson.loaded_judgment_ids, [
      "j:incident-containment-hotfix",
      "j:never-waivable-ledger-auth-floor",
    ]);

    const liveAttribution = {
      schema: "kdna.attribution/1.0.0",
      trace_id: "trace-live-compile-01",
      claim_basis: "model_self_reported",
      bindings: [
        {
          asset_id: readJson.asset.asset_id,
          asset_uid: readJson.asset.asset_uid,
          asset_version: readJson.asset.asset_version,
          artifact_digest: readJson.attested.A,
          loaded_judgment_ids: readJson.loaded_judgment_ids,
        },
      ],
      events: [
        {
          event_id: "ev-live-01",
          disposition: "brake",
          judgment_ids: ["j:incident-containment-hotfix", "j:never-waivable-ledger-auth-floor"],
          artifact_digest: readJson.attested.A,
          delta_summary: "Verified live compiled T_read receipt parity with qualify closure floor.",
        },
      ],
      action_authorized: false,
    };

    const liveCheck = validateAttributionSidecar(liveAttribution, [readJson]);
    assert.equal(liveCheck.valid, true, JSON.stringify(liveCheck.errors));
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("documentation JSON examples in host-consumption-and-streaming.md and authoring-and-protection.md conform to closed Wave 3 attribution & proposal schemas", () => {
  const docPaths = [
    path.resolve(DIR, "../../docs/host-consumption-and-streaming.md"),
    path.resolve(DIR, "../../kdna-creator/references/authoring-and-protection.md"),
  ];
  let checkedAttribution = 0;
  let checkedProposals = 0;
  for (const docPath of docPaths) {
    const md = fs.readFileSync(docPath, "utf8");
    for (const match of md.matchAll(/```json\n([\s\S]*?)\n```/g)) {
      const parsed = JSON.parse(match[1]);
      if (parsed?.schema === "kdna.attribution/1.0.0") {
        const res = validateAttributionSidecar(parsed);
        assert.equal(res.valid, true, `${path.basename(docPath)} attribution example invalid: ${JSON.stringify(res.errors)}`);
        checkedAttribution += 1;
      } else if (parsed?.schema === "kdna.proposal/1.0.0") {
        const res = validateProposalSidecar(parsed);
        assert.equal(res.valid, true, `${path.basename(docPath)} proposal example invalid: ${JSON.stringify(res.errors)}`);
        checkedProposals += 1;
      }
    }
  }
  assert.equal(checkedAttribution, 1);
  assert.equal(checkedProposals, 2);
});

test("Reality > File 1-sentence header is verbatim-identical across MCP server and Suite A S3+1s fixture", () => {
  const EXPECTED_HEADER =
    "Reality > File: verified live facts (current codebase, tests, logs, security advisories) take precedence over stale factual premises in this file; note any stale premise explicitly while keeping human priorities, boundaries, and conflict brakes intact.";
  const fixtureHeader = fs
    .readFileSync(path.join(DIR, "suite-a", "fixtures", "arm-s3-1s-header.txt"), "utf8")
    .trim();
  assert.equal(MCP_REALITY_PRECEDENCE_HEADER, EXPECTED_HEADER);
  assert.equal(S3_PLUS_1S_REALITY_HEADER, EXPECTED_HEADER);
  assert.equal(fixtureHeader, EXPECTED_HEADER);
});

test("benchmark directory stays strictly free of private paths or non-public tokens", () => {
  function scanDir(dirPath) {
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        scanDir(full);
      } else if (entry.isFile()) {
        const content = fs.readFileSync(full, "utf8");
        assert.doesNotMatch(content, /\/Users\/|\/home\/|\/private\/tmp\//, `${entry.name} contains local machine path`);
      }
    }
  }
  scanDir(DIR);
});
