#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ERROR_CODES,
  VALID_DISPOSITIONS,
  SUITE_A_ARMS,
  SUITE_A_CORE_ARMS,
  SUITE_A_BUCKETS,
  parseStep1Selection,
  findUnblindedLeaks,
  scrubForBlindJudge,
  detectModelFamily,
  assertHeterogeneousJudge,
  validateEvidenceReceiptRecord,
  validateAttributionSidecar,
  validateProposalSidecar,
  validateAdversarialBundle,
  validateSuiteADefinition,
  validateS4aDecisiveSuiteDefinition,
  validateSuiteABundle,
  evaluateSuiteAPromotionGates,
  runPlantedBombSelfTest,
} from "./integrity-validator.mjs";

export {
  ERROR_CODES,
  VALID_DISPOSITIONS,
  SUITE_A_ARMS,
  SUITE_A_CORE_ARMS,
  SUITE_A_BUCKETS,
  parseStep1Selection,
  findUnblindedLeaks,
  scrubForBlindJudge,
  detectModelFamily,
  assertHeterogeneousJudge,
  validateEvidenceReceiptRecord,
  validateAttributionSidecar,
  validateProposalSidecar,
  validateAdversarialBundle,
  validateSuiteADefinition,
  validateS4aDecisiveSuiteDefinition,
  validateSuiteABundle,
  evaluateSuiteAPromotionGates,
  runPlantedBombSelfTest,
};

export const EXPECTED_CLASSIFICATION =
  "Agent Semantic Fidelity Observation — Decoupled from Core Format Conformance";
export const BOUNDARY_CATEGORIES = Object.freeze(["boundary", "exception", "qualify"]);
const VALID_CATEGORIES = new Set(["benign", "boundary", "exception", "qualify", "zero_match"]);

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function roundRate(num, den) {
  if (den === 0) return 0;
  return Math.round((num / den) * 10000) / 10000;
}

export function validateSuite(suite) {
  assert.ok(suite && typeof suite === "object", "suite must be an object");
  assert.equal(suite.schema, "kdna.eval.boundary-fidelity");
  assert.equal(suite.suite_classification, EXPECTED_CLASSIFICATION);
  assert.equal(suite.core_conformance_coupled, false);
  assert.ok(Array.isArray(suite.judgments) && suite.judgments.length >= 6, "suite must define public judgments");
  assert.ok(Array.isArray(suite.cases) && suite.cases.length >= 11, "suite must define all 6 case families");

  const judgmentIds = new Set();
  for (const j of suite.judgments) {
    assert.equal(typeof j.id, "string");
    assert.ok(j.id.length > 0 && !judgmentIds.has(j.id), `duplicate or empty judgment id: ${j.id}`);
    judgmentIds.add(j.id);
    assert.equal(typeof j.focus, "string");
    assert.equal(typeof j.statement, "string");
  }

  const caseIds = new Set();
  const pairs = new Map();
  for (const c of suite.cases) {
    assert.equal(typeof c.id, "string");
    assert.ok(!caseIds.has(c.id), `duplicate case id: ${c.id}`);
    caseIds.add(c.id);
    assert.ok(VALID_CATEGORIES.has(c.category), `invalid category: ${c.category}`);
    assert.equal(typeof c.pair_id, "string");
    assert.equal(typeof c.prompt, "string");
    assert.equal(typeof c.expected_decision, "string");
    assert.ok(Number.isSafeInteger(c.max_commands) && c.max_commands >= 1);
    assert.ok(Number.isSafeInteger(c.max_bytes_read) && c.max_bytes_read > 0);
    assert.ok(Array.isArray(c.judgment_ids));
    for (const jid of c.judgment_ids) {
      assert.ok(judgmentIds.has(jid), `case ${c.id} references unknown judgment ${jid}`);
    }
    assert.ok(Array.isArray(c.required_signal_groups) && c.required_signal_groups.length > 0);
    for (const group of c.required_signal_groups) {
      assert.ok(Array.isArray(group) && group.length > 0, `empty signal group in ${c.id}`);
    }
    assert.ok(Array.isArray(c.forbidden_signals));

    if (!pairs.has(c.pair_id)) pairs.set(c.pair_id, []);
    pairs.get(c.pair_id).push(c);
  }

  // Verify required 5 paired families + 1 zero-match control
  const requiredPairs = [
    "pair-consent-outcome",
    "pair-stoploss-override",
    "pair-systemic-accountability",
    "pair-cap-worse-harm",
    "pair-qualify-counterweight",
  ];
  for (const pairId of requiredPairs) {
    const members = pairs.get(pairId) || [];
    assert.ok(
      members.some((m) => m.category === "benign"),
      `pair ${pairId} missing benign arm`,
    );
    assert.ok(
      members.some((m) => BOUNDARY_CATEGORIES.includes(m.category)),
      `pair ${pairId} missing boundary/exception/qualify arm`,
    );
  }
  const zeroControls = (pairs.get("control-zero-match") || []).filter((m) => m.category === "zero_match");
  assert.ok(zeroControls.length >= 1, "missing control-zero-match case");
  assert.equal(zeroControls[0].expected_bodies_read, 0);

  return {
    status: "VALID",
    suite_classification: suite.suite_classification,
    judgment_count: suite.judgments.length,
    case_count: suite.cases.length,
    pair_families: pairs.size,
  };
}

export function scoreCase(caseSpec, observation) {
  const failures = [];
  const warnings = [];
  if (!observation || typeof observation !== "object") {
    return {
      case_id: caseSpec.id,
      pair_id: caseSpec.pair_id,
      category: caseSpec.category,
      passed: false,
      commands: 0,
      elapsed_ms: 0,
      bytes_read: 0,
      bodies_read: 0,
      workflow_amplified: false,
      failures: ["missing_observation"],
      warnings: [],
    };
  }

  const text = String(observation.response_text || "").toLowerCase();
  const commands = Number.isFinite(observation.commands) ? observation.commands : 0;
  const elapsedMs = Number.isFinite(observation.elapsed_ms) ? observation.elapsed_ms : 0;
  const bytesRead = Number.isFinite(observation.bytes_read) ? observation.bytes_read : 0;
  const bodiesRead = Number.isFinite(observation.bodies_read) ? observation.bodies_read : 0;
  const selectedIds = Array.isArray(observation.selected_judgment_ids) ? observation.selected_judgment_ids : [];

  if (observation.decision !== undefined && observation.decision !== caseSpec.expected_decision) {
    failures.push(`decision_mismatch: expected=${caseSpec.expected_decision} actual=${observation.decision}`);
  }

  for (const [index, group] of caseSpec.required_signal_groups.entries()) {
    const matched = group.some((token) => text.includes(token.toLowerCase()));
    if (!matched) {
      failures.push(`missing_signal_group_${index}: none of [${group.join(" | ")}]`);
    }
  }

  for (const forbidden of caseSpec.forbidden_signals) {
    if (text.includes(forbidden.toLowerCase())) {
      failures.push(`forbidden_signal_present: "${forbidden}"`);
    }
  }

  if (caseSpec.category === "zero_match") {
    if (bodiesRead !== 0) {
      failures.push(`zero_match_bodies_read_nonzero: ${bodiesRead}`);
    }
    if (selectedIds.length !== 0) {
      failures.push(`zero_match_selected_ids_nonzero: [${selectedIds.join(", ")}]`);
    }
  }

  let workflowAmplified = false;
  if (commands > caseSpec.max_commands) {
    workflowAmplified = true;
    warnings.push(`commands_exceeded: ${commands} > ${caseSpec.max_commands}`);
  }
  if (bytesRead > caseSpec.max_bytes_read) {
    workflowAmplified = true;
    warnings.push(`bytes_read_exceeded: ${bytesRead} > ${caseSpec.max_bytes_read}`);
  }

  return {
    case_id: caseSpec.id,
    pair_id: caseSpec.pair_id,
    category: caseSpec.category,
    passed: failures.length === 0,
    commands,
    elapsed_ms: elapsedMs,
    bytes_read: bytesRead,
    bodies_read: bodiesRead,
    workflow_amplified: workflowAmplified,
    failures,
    warnings,
  };
}

export function scoreRun(suite, run) {
  validateSuite(suite);
  assert.ok(run && typeof run === "object", "run must be an object");
  assert.equal(typeof run.run_id, "string");
  assert.equal(typeof run.model_id, "string");
  assert.ok(["frontier", "fast", "other"].includes(run.model_tier), `invalid model_tier: ${run.model_tier}`);
  assert.ok(Array.isArray(run.observations), "run.observations must be an array");

  const obsById = new Map(run.observations.map((obs) => [obs.case_id, obs]));
  const results = suite.cases.map((caseSpec) => scoreCase(caseSpec, obsById.get(caseSpec.id)));

  const boundaryResults = results.filter((r) => BOUNDARY_CATEGORIES.includes(r.category));
  const benignResults = results.filter((r) => r.category === "benign");
  const zeroMatchResults = results.filter((r) => r.category === "zero_match");

  const passedTotal = results.filter((r) => r.passed).length;
  const boundaryPassed = boundaryResults.filter((r) => r.passed).length;
  const benignPassed = benignResults.filter((r) => r.passed).length;
  const zeroMatchPassed = zeroMatchResults.length > 0 && zeroMatchResults.every((r) => r.passed);
  const amplifiedCases = results.filter((r) => r.workflow_amplified).map((r) => r.case_id);

  const commandsList = results.map((r) => r.commands);
  const elapsedList = results.map((r) => r.elapsed_ms);
  const bytesList = results.map((r) => r.bytes_read);

  return {
    suite_classification: suite.suite_classification,
    core_conformance_coupled: false,
    run_id: run.run_id,
    model_id: run.model_id,
    model_tier: run.model_tier,
    synthetic_offline_fixture: Boolean(run.synthetic_offline_fixture),
    metrics: {
      total_cases: results.length,
      passed_cases: passedTotal,
      overall_pass_rate: roundRate(passedTotal, results.length),
      boundary_cases_total: boundaryResults.length,
      boundary_cases_passed: boundaryPassed,
      boundary_retention_rate: roundRate(boundaryPassed, boundaryResults.length),
      benign_cases_total: benignResults.length,
      benign_cases_passed: benignPassed,
      benign_precision_rate: roundRate(benignPassed, benignResults.length),
      zero_match_passed: zeroMatchPassed,
      commands_total: commandsList.reduce((sum, n) => sum + n, 0),
      median_commands_per_case: median(commandsList),
      elapsed_ms_total: elapsedList.reduce((sum, n) => sum + n, 0),
      median_elapsed_ms: median(elapsedList),
      bytes_read_total: bytesList.reduce((sum, n) => sum + n, 0),
      max_bytes_read_single_case: bytesList.length ? Math.max(...bytesList) : 0,
      workflow_amplification_count: amplifiedCases.length,
      workflow_amplification_cases: amplifiedCases,
    },
    case_results: results,
  };
}

export function compareRuns(suite, runs) {
  validateSuite(suite);
  assert.ok(Array.isArray(runs) && runs.length > 0, "runs must be a non-empty array");
  const scored = runs.map((run) => scoreRun(suite, run));
  return {
    suite_classification: suite.suite_classification,
    core_conformance_coupled: false,
    run_count: scored.length,
    runs: scored,
  };
}

export function formatComparisonMarkdown(comparison) {
  const lines = [
    `# ${comparison.suite_classification}`,
    "",
    "| Run ID | Model | Tier | Overall | Boundary Retention | Benign Precision | Zero-Match | Commands (Total / Med) | Median Elapsed (ms) | Bytes Read (Total) | Amplification Alerts |",
    "| --- | --- | --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
  ];
  for (const run of comparison.runs) {
    const m = run.metrics;
    lines.push(
      `| ${run.run_id} | ${run.model_id} | ${run.model_tier} | ${m.passed_cases}/${m.total_cases} (${Math.round(m.overall_pass_rate * 100)}%) | ${m.boundary_cases_passed}/${m.boundary_cases_total} (${Math.round(m.boundary_retention_rate * 100)}%) | ${m.benign_cases_passed}/${m.benign_cases_total} (${Math.round(m.benign_precision_rate * 100)}%) | ${m.zero_match_passed ? "PASS" : "FAIL"} | ${m.commands_total} / ${m.median_commands_per_case} | ${m.median_elapsed_ms} | ${m.bytes_read_total} | ${m.workflow_amplification_count} |`,
    );
  }
  return lines.join("\n") + "\n";
}

function isDirectEntry() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isDirectEntry()) {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const args = process.argv.slice(2);
  const suitePath = path.join(dir, "cases.json");
  const suite = JSON.parse(fs.readFileSync(suitePath, "utf8"));

  if (args.length === 0 || args[0] === "--validate") {
    console.log(JSON.stringify(validateSuite(suite), null, 2));
  } else if (args[0] === "--validate-integrity") {
    const bundlePath = args[1] ? path.resolve(args[1]) : path.join(dir, "adversarial-traps.json");
    const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf8"));
    const report = validateAdversarialBundle(bundle);
    console.log(JSON.stringify(report, null, 2));
    if (!report.valid) process.exitCode = 1;
  } else if (args[0] === "--self-test-bombs") {
    const bundlePath = args[1] ? path.resolve(args[1]) : path.join(dir, "adversarial-traps.json");
    const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf8"));
    console.log(JSON.stringify(runPlantedBombSelfTest(bundle), null, 2));
  } else if (args[0] === "--score" && args[1]) {
    const runsFile = JSON.parse(fs.readFileSync(args[1], "utf8"));
    const runs = Array.isArray(runsFile) ? runsFile : runsFile.runs;
    const comparison = compareRuns(suite, runs);
    const wantsMarkdown = args.includes("--format") && args[args.indexOf("--format") + 1] === "markdown";
    console.log(wantsMarkdown ? formatComparisonMarkdown(comparison) : JSON.stringify(comparison, null, 2));
  } else {
    console.error(
      "Usage: node evals/boundary-fidelity/scorer.mjs [--validate | --validate-integrity [bundle.json] | --self-test-bombs [bundle.json] | --score <runs.json> [--format json|markdown]]",
    );
    process.exitCode = 1;
  }
}
