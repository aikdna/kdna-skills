#!/usr/bin/env node
'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const { devNull } = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { readCurrentReleaseBinding } = require('./current-release-binding');
const { evaluateRegistryResult } = require('./registry-duplicate-policy');
const { validateEvidenceArtifact } = require('./release-evidence');

function fail(message) { throw new Error(message); }

function guardCandidate({ evidence, tarball, bindCurrent, lookup }) {
  bindCurrent(evidence);
  validateEvidenceArtifact(evidence, tarball);
  return evaluateRegistryResult(lookup(`${evidence.package.name}@${evidence.package.version}`), evidence);
}

function lookupOfficialRegistry(spec) {
  return spawnSync('npm', [
    'view', spec, 'name', 'version', 'gitHead', 'dist.integrity', 'dist.shasum', '--json',
    '--prefer-online', '--loglevel=silent', `--userconfig=${devNull}`, '--registry=https://registry.npmjs.org/',
  ], { encoding: 'utf8', maxBuffer: 1024 * 1024, shell: false, timeout: 30_000 });
}

async function main() {
  const args = process.argv.slice(2);
  const requirePublished = args[4] === '--require-published';
  const evidenceIndex = args.indexOf('--evidence');
  const artifactIndex = args.indexOf('--artifact');
  if (
    args.length !== (requirePublished ? 5 : 4) ||
    evidenceIndex < 0 || artifactIndex < 0 || !args[evidenceIndex + 1] || !args[artifactIndex + 1]
  ) {
    fail('usage: registry-duplicate-guard.js --evidence <release-evidence.json> --artifact <verified.tgz> [--require-published]');
  }
  const candidate = {
    evidence: JSON.parse(fs.readFileSync(path.resolve(args[evidenceIndex + 1]), 'utf8')),
    tarball: fs.readFileSync(path.resolve(args[artifactIndex + 1])),
    bindCurrent: (candidate) => readCurrentReleaseBinding({ root: path.resolve(__dirname, '..'), evidence: candidate }),
    lookup: lookupOfficialRegistry,
  };
  let decision = guardCandidate(candidate);
  if (requirePublished) {
    for (const delay of [1_000, 2_000, 4_000]) {
      if (!decision.shouldPublish) break;
      await wait(delay);
      decision = guardCandidate(candidate);
    }
    if (decision.shouldPublish) fail('the exact published package is not visible on the official registry');
  }
  if (!requirePublished && process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `should_publish=${decision.shouldPublish ? 'true' : 'false'}\ndecision=${decision.decision}\n`);
  }
  console.log(`Registry duplicate policy: ${decision.decision}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Registry duplicate policy rejected: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { guardCandidate, lookupOfficialRegistry };
