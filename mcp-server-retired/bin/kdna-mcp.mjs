#!/usr/bin/env node
// This npm coordinate is retired. The only behavior this bin may ever have is
// to print the approved retirement notice and exit non-zero: it never reads
// inputs, files, stdin, or the network.
const RETIREMENT = "This legacy directory (mcp-server-retired/) is retired and preserved only for historical 0.5.1 retirement-notice provenance. The active KDNA MCP server (@aikdna/kdna-mcp-server) is published to npm from the mcp-server/ directory of aikdna/kdna-skills. Do not install or publish from mcp-server-retired/; use @aikdna/kdna-mcp-server from npm or the mcp-server/ directory instead.";
process.stderr.write(RETIREMENT + "\n");
process.exitCode = 1;
