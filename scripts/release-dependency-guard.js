#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const PACKAGE_ROOT = path.join(ROOT, "mcp-server");
const CLI = "@aikdna/kdna-cli";
const CORE = "@aikdna/kdna-core";
const READ = "@aikdna/kdna-read";
const CBOR = "cbor-x";
const REGISTRY = "https://registry.npmjs.org/";
const DIRECT_REQUIRED = Object.freeze({
  [CLI]: "0.47.12",
});
const REQUIRED = Object.freeze({
  [CORE]: "0.37.18",
  [READ]: "0.13.12",
  "ajv": "8.20.0",
  "ajv-formats": "3.0.1",
  [CBOR]: "1.6.9",
  "fast-deep-equal": "3.1.3",
  "fast-uri": "3.1.9",
  "json-schema-traverse": "1.0.0",
  "@noble/hashes": "1.8.0",
  "pako": "2.1.0",
  "require-from-string": "2.0.2",
  [CLI]: "0.47.12",
});

function officialTarball(packageName, version) {
  const leaf = packageName.slice(packageName.lastIndexOf("/") + 1);
  return `${REGISTRY}${packageName}/-/${leaf}-${version}.tgz`;
}

function packedVendorTarball(packageName, version) {
  const slug = packageName.startsWith("@")
    ? packageName.slice(1).replace("/", "-")
    : packageName;
  return `file:vendor/${slug}-${version}.tgz`;
}

function validateLocalReleaseDependencies({ packageJson, lock }) {
  assert.deepEqual(packageJson.dependencies, DIRECT_REQUIRED);
  assert.deepEqual(lock.packages?.[""]?.dependencies, DIRECT_REQUIRED);

  const packedFiles = Array.isArray(packageJson.files) ? packageJson.files : [];
  assert.equal(
    packedFiles.some((entry) => String(entry).startsWith("vendor/") || entry === "vendor"),
    false,
    "published package files must not double-ship offline vendor/*.tgz archives",
  );
  const allowedVendorResolutions = new Set(
    Object.entries(REQUIRED).map(([name, version]) => packedVendorTarball(name, version)),
  );
  const cli = lock.packages?.[`node_modules/${CLI}`];
  assert.equal(cli?.version, REQUIRED[CLI]);
  assert.deepEqual(cli?.dependencies, {
    [CORE]: REQUIRED[CORE],
    [READ]: REQUIRED[READ],
  });

  const packages = [CLI, CORE, READ, CBOR].map((packageName) => {
    const locked = lock.packages?.[`node_modules/${packageName}`];
    const version = REQUIRED[packageName];
    assert.equal(locked?.version, version);
    const expectedRegistry = officialTarball(packageName, version);
    const expectedCheckoutVendor = packedVendorTarball(packageName, version);
    assert.ok(
      locked?.resolved === expectedRegistry || locked?.resolved === expectedCheckoutVendor,
      `${packageName} must resolve to the official registry or exact checkout vendor tarball`,
    );
    assert.match(locked?.integrity || "", /^sha512-[A-Za-z0-9+/]+={0,2}$/u);
    const copies = Object.keys(lock.packages || {}).filter((entry) =>
      entry.toLowerCase().endsWith(`node_modules/${packageName}`),
    );
    assert.deepEqual(
      copies,
      [`node_modules/${packageName}`],
      `release lock must contain one ${packageName} copy`,
    );
    return { package: packageName, version, integrity: locked.integrity };
  });

  for (const [entry, locked] of Object.entries(lock.packages || {})) {
    if (entry === "" || !locked?.resolved) continue;
    const okRegistry = locked.resolved.startsWith(REGISTRY);
    const okVendor = allowedVendorResolutions.has(locked.resolved);
    assert.ok(
      okRegistry || okVendor,
      `release lock contains an unverified resolution: ${entry}`,
    );
  }
  return packages;
}

function validateRegistryDependency(metadata, local) {
  assert.equal(metadata?.name, local.package);
  assert.equal(metadata?.version, local.version);
  assert.equal(metadata?.["dist.integrity"], local.integrity);
  assert.match(metadata?.["dist.shasum"] || "", /^[a-f0-9]{40}$/u);
  return {
    package: metadata.name,
    version: metadata.version,
    integrity: metadata["dist.integrity"],
    shasum: metadata["dist.shasum"],
  };
}

function registryLookup(packageName, version, spawn = spawnSync) {
  const result = spawn(
    "npm",
    [
      "view",
      `${packageName}@${version}`,
      "name",
      "version",
      "dist.integrity",
      "dist.shasum",
      "--json",
      "--ignore-scripts",
      `--registry=${REGISTRY}`,
    ],
    {
      cwd: PACKAGE_ROOT,
      encoding: "utf8",
      shell: false,
      timeout: 30_000,
      maxBuffer: 1024 * 1024,
    },
  );
  if (result.error || result.status !== 0) {
    throw new Error(
      `${packageName}@${version} is not available from the official registry`,
    );
  }
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error(`${packageName}@${version} registry metadata is invalid`);
  }
}

function guardReleaseDependency({
  packageJson,
  lock,
  lookup = registryLookup,
}) {
  const local = validateLocalReleaseDependencies({ packageJson, lock });
  return local.map((candidate) =>
    validateRegistryDependency(
      lookup(candidate.package, candidate.version),
      candidate,
    ),
  );
}

function main() {
  const packageJson = JSON.parse(
    fs.readFileSync(path.join(PACKAGE_ROOT, "package.json"), "utf8"),
  );
  const lock = JSON.parse(
    fs.readFileSync(path.join(PACKAGE_ROOT, "package-lock.json"), "utf8"),
  );
  try {
    const result = guardReleaseDependency({ packageJson, lock });
    console.log(
      `Release dependencies verified: ${result.map(({ package: name, version }) => `${name}@${version}`).join(", ")}`,
    );
  } catch (error) {
    console.error(`Release dependency rejected: ${error.message}`);
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = {
  CBOR,
  CLI,
  CORE,
  DIRECT_REQUIRED,
  READ,
  REGISTRY,
  REQUIRED,
  guardReleaseDependency,
  officialTarball,
  packedVendorTarball,
  registryLookup,
  validateLocalReleaseDependencies,
  validateRegistryDependency,
};
