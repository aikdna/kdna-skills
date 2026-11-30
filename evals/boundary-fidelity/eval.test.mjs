import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  EXPECTED_CLASSIFICATION,
  validateSuite,
  scoreCase,
  scoreRun,
  compareRuns,
  formatComparisonMarkdown,
} from "./scorer.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const SUITE_PATH = path.join(DIR, "cases.json");
const SAMPLE_RUNS_PATH = path.join(DIR, "sample-runs.json");
const SCORER_PATH = path.join(DIR, "scorer.mjs");

const suite = JSON.parse(fs.readFileSync(SUITE_PATH, "utf8"));
const sampleRuns = JSON.parse(fs.readFileSync(SAMPLE_RUNS_PATH, "utf8"));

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

test("benchmark directory stays strictly free of private paths or non-public tokens", () => {
  for (const name of fs.readdirSync(DIR)) {
    const content = fs.readFileSync(path.join(DIR, name), "utf8");
    assert.doesNotMatch(content, /\/Users\/|\/home\/|\/private\/tmp\//, `${name} contains local machine path`);
  }
});
