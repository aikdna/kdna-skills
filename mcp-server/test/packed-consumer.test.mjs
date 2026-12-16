import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {createLocalConsumer} from "../scripts/create-local-consumer.mjs";
import {EXPECTED_GRAPH} from "../scripts/verify-runtime-candidates.mjs";
import {makeCanonicalTempRoot} from "./support/canonical-temp-root.mjs";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");

// The nested consumer suite runs every guide vector against a real stdio
// process. It takes about a minute on a local machine, but a shared CI runner
// measured 245s for the same suite - past the previous 240s cap, which turned a
// slow run into a failed one and truncated the child's TAP output at "ok 40"
// with no failing case inside it. The caps below are the outer test budget and
// the child budget. Projection and lifecycle unit tests are supplied by this
// source checkout, but resolve their tested modules beside KDNA_MCP_TEST_SERVER
// so that the same tests exercise the installed archive's implementation.
test("fresh packed consumer installs offline and runs the real stdio boundary suite", {timeout:900000}, t=>{
 const temporary=makeCanonicalTempRoot("mcp-packed-consumer-");
 t.after(()=>fs.rmSync(temporary,{recursive:true,force:true}));
 const consumer=path.join(temporary,"consumer");
 assert.equal(createLocalConsumer(consumer).archives,13);
 const env={...process.env,npm_config_cache:path.join(temporary,"empty-cache")};
 delete env.NODE_TEST_CONTEXT;
 const install=spawnSync("npm",["ci","--dry-run=false","--offline","--ignore-scripts","--omit=optional","--no-audit","--no-fund"],{cwd:consumer,env,encoding:"utf8",timeout:60000});
 assert.equal(install.status,0,install.stdout+install.stderr);
 for(const [name,value] of Object.entries(EXPECTED_GRAPH)) {
  const file=path.join(consumer,name,"package.json");
  if(value.optional) assert.equal(fs.existsSync(file),false,name);
  else assert.equal(JSON.parse(fs.readFileSync(file)).version,value.version,name);
 }
 const server=path.join(consumer,"node_modules/@aikdna/kdna-mcp-server/bin/kdna-mcp.mjs");
 for (const name of ["reading-views.mjs", "task-content.mjs"]) assert.ok(fs.statSync(path.join(path.dirname(server),name)).isFile(),name+" must be installed from the package");
 const suites=["test/mcp-protocol.test.mjs","test/stage02-slim-tools-and-protocol.test.mjs","test/release-093-compact-schema-help-passwords.test.mjs","test/reading-views.test.mjs","test/task-content.test.mjs"];
 const run=spawnSync(process.execPath,["--test","--test-reporter=tap",...suites],{cwd:root,env:{...env,KDNA_MCP_TEST_SERVER:server,KDNA_MCP_TEST_CLI:path.join(consumer,"node_modules/@aikdna/kdna-cli/src/cli.js")},encoding:"utf8",timeout:600000,maxBuffer:8*1024*1024});
 assert.equal(run.status,0,run.stdout+run.stderr);
 assert.match(run.stdout,/^# fail 0$/m); assert.match(run.stdout,/^# skipped 0$/m);
 assert.match(run.stdout,/operator/);
 assert.throws(()=>createLocalConsumer(consumer),/must not exist/);
 assert.ok(fs.existsSync(server),"refused recreation preserves the installed consumer");
});
