#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { readCurrentReleaseBinding } = require('./current-release-binding');
const { lookupOfficialRegistry } = require('./registry-duplicate-guard');
const { evaluateRegistryResult } = require('./registry-duplicate-policy');
const { parseJsonDocument, validateEvidenceArtifact } = require('./release-evidence');

const NPM_VERSION = '11.17.0';

function fail(message) { throw new Error(message); }

async function publishCandidate({ evidence, tarball, bindCurrent, lookup, publish, token }) {
  bindCurrent(evidence);
  let manifest;
  validateEvidenceArtifact(evidence, tarball, (data) => {
    manifest = parseJsonDocument(data.toString('utf8'), 'packed package.json');
  });
  if (manifest?.name !== evidence.package.name || manifest.version !== evidence.package.version) {
    fail('packed manifest does not match the release package');
  }
  if (['dist', 'tag', 'publishConfig', 'gitHead', 'private'].some((field) => Object.hasOwn(manifest, field))) {
    fail('packed manifest contains conflicting publication metadata');
  }

  const decision = evaluateRegistryResult(lookup(`${manifest.name}@${manifest.version}`), evidence);
  if (!decision.shouldPublish) return decision;
  if (typeof token !== 'string' || token === '' || /[\r\n\0]/u.test(token)) {
    fail('publisher credential missing or invalid');
  }
  await publish({ ...manifest, gitHead: evidence.source.commit }, tarball, {
    '//registry.npmjs.org/:_authToken': token,
    access: 'public',
    algorithms: ['sha512'],
    defaultTag: 'latest',
    npmVersion: NPM_VERSION,
    provenance: true,
    registry: 'https://registry.npmjs.org/',
  });
  return decision;
}

function publishWithAuditedNpm(manifest, tarball, options) {
  const npmRoot = process.env.KDNA_RELEASE_NPM_ROOT;
  if (!npmRoot || !path.isAbsolute(npmRoot)) fail('audited npm installation is required');
  const npm = parseJsonDocument(fs.readFileSync(path.join(npmRoot, 'package.json'), 'utf8'), 'npm package.json');
  if (npm.name !== 'npm' || npm.version !== NPM_VERSION) fail('audited npm version mismatch');
  const { publish } = require(path.join(npmRoot, 'node_modules', 'libnpmpublish'));
  return publish(manifest, tarball, options);
}

async function main() {
  const token = process.env.NODE_AUTH_TOKEN;
  delete process.env.NODE_AUTH_TOKEN;
  const evidenceIndex = process.argv.indexOf('--evidence');
  const artifactIndex = process.argv.indexOf('--artifact');
  if (evidenceIndex < 0 || artifactIndex < 0 || !process.argv[evidenceIndex + 1] || !process.argv[artifactIndex + 1] || process.argv.length !== 6) {
    fail('usage: publish-verified-artifact.js --evidence <release-evidence.json> --artifact <verified.tgz>');
  }
  const evidencePath = path.resolve(process.argv[evidenceIndex + 1]);
  const artifactPath = path.resolve(process.argv[artifactIndex + 1]);
  const evidence = JSON.parse(fs.readFileSync(evidencePath, 'utf8'));
  const decision = await publishCandidate({
    evidence,
    tarball: fs.readFileSync(artifactPath),
    bindCurrent: (candidate) => readCurrentReleaseBinding({ root: path.resolve(__dirname, '..'), evidence: candidate }),
    lookup: lookupOfficialRegistry,
    publish: publishWithAuditedNpm,
    token,
  });
  console.log(`Verified MCP publication: ${decision.decision}`);
}

function formatPublisherFailure(error) {
  return {
    name: 'PublisherFailure',
    code: typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : null,
    statusCode: Number.isInteger(error?.statusCode) ? error.statusCode : null,
  };
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Verified MCP publisher rejected the request');
    console.error(JSON.stringify(formatPublisherFailure(error)));
    process.exitCode = 1;
  });
}

module.exports = { formatPublisherFailure, publishCandidate };
