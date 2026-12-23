# KDNA with Claude Desktop

Runtime coordinates: `@aikdna/kdna-mcp-server@0.10.0` / `@aikdna/kdna-cli@0.48.0` / Core `0.38.0` / Read `0.14.0` (contract `kdna.read/0.7.0-candidate`). Claude Desktop GUI MCP sessions remain unassessed in [`docs/agent-support-matrix.json`](../../docs/agent-support-matrix.json).

Claude Desktop connects to local `.kdna` judgment works through the operator-bound stdio MCP server (`@aikdna/kdna-mcp-server@0.10.0`), requiring **Node.js >= 22** and zero online account sign-in.

## 1. Configure `claude_desktop_config.json`

Edit Claude Desktop's config file and restart Claude Desktop after saving:

- **macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows**: `%APPDATA%\Claude\claude_desktop_config.json`

### macOS (via `npx`, no repo clone required)

```json
{
  "mcpServers": {
    "kdna": {
      "command": "npx",
      "args": [
        "-y",
        "@aikdna/kdna-mcp-server@0.10.0",
        "--asset",
        "/absolute/path/to/selected.kdna",
        "--allow-read"
      ]
    }
  }
}
```

### Windows (using `npx.cmd` and JSON-escaped `C:\\...` paths)

```json
{
  "mcpServers": {
    "kdna": {
      "command": "npx.cmd",
      "args": [
        "-y",
        "@aikdna/kdna-mcp-server@0.10.0",
        "--asset",
        "C:\\Users\\<you>\\Documents\\selected.kdna",
        "--allow-read"
      ]
    }
  }
}
```

### Offline Checkout Option (`bash install-cli.sh`)

When using a local `kdna-skills` checkout after `bash install-cli.sh`, point directly at `node` and `mcp-server/bin/kdna-mcp.mjs`:

```json
{
  "mcpServers": {
    "kdna": {
      "command": "/absolute/path/to/node",
      "args": [
        "/absolute/installed/mcp-server/bin/kdna-mcp.mjs",
        "--asset",
        "/absolute/path/to/selected.kdna",
        "--allow-read"
      ]
    }
  }
}
```

## 2. Multiple & Password-Protected `.kdna` Files

- Repeat `--asset <abs-path>` (up to 16 explicit files; zero directory scanning).
- For a single password-protected `0.6.0` file, append `--password-keychain <service[:account]>`, `--password-cmd <cmd>`, `--password-file <0600-path>`, or `--password-fd <n>` (`n >= 3`) — zero plaintext temp files are written to disk, and never use `--password-file /dev/stdin`.
- When mixing multiple files, place `--asset-password-keychain`, `--asset-password-cmd`, `--asset-password-file`, or `--asset-password-fd` (plus optional `--asset-slot-index <0-15>`) immediately after its matching `--asset`.

## 3. Reading Behavior & Boundaries

- Default `tools/list` exposes 4 lean core tools (`kdna.catalog`, `kdna.read`, `kdna.diff`, `kdna.propose`; `3,070` B, strictly `< 3,200` B).
- **Small taste files (`<= 25` judgments and `<= 32 KiB`)**: Claude Desktop can read the whole file in 1 turn via `kdna.read({ all: true })` (fails closed with `KDNA_READ_ALL_TOO_LARGE` when either ceiling is exceeded).
- **Larger works (such as *AIKDNA Whitepaper* `2.2.1` with 44 judgments)**: call `kdna.catalog` first, then batch the 1–5 relevant `judgment_ids` in one `kdna.read` call.
- When `presentation` is omitted, `kdna.read` returns the `compact` view (`kdna.read.compact/1.2.0`, preserving `Reality > File`, boundaries, conditional exceptions, conflict brakes, and expansion handles; pass `presentation: "body"`, `"full"`, or `"raw"` to opt out), while `kdna.catalog` returns the `body` view.
- Operator startup `argv` is the sole file-selection and read-permission channel (`action_authorized: false`). Model tool calls cannot bind, widen, or scan directories; switching to a different `.kdna` file requires updating `claude_desktop_config.json` and restarting Claude Desktop.
