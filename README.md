# cx-trace-mcp

MCP server for trace inspection — wraps the [chapterx](https://github.com/antra-tess/chapterx) trace-server REST API, making trace debugging a native tool in any Claude Code session.

## Why

The chapterx trace-server exposes a full REST API for activation trace data, but accessing it from an agent requires knowing URLs, auth tokens, and manually constructing requests. This MCP server eliminates that friction — no SSH into the VPS, no locating trace files among thousands, no manual API calls.

## Tools (11)

### Discovery
| Tool | Description |
|------|-------------|
| `server_status` | Check trace-server connectivity and basic stats |
| `list_bots` | Discover available bots with trace data |
| `list_channels` | List channels with trace activity (filterable by name, with limit) |

### Listing & Search
| Tool | Description |
|------|-------------|
| `list_traces` | Paginated listing with filters (bot, channel, failed) |
| `search_message` | Find traces by Discord message ID or URL |

### Inspection
| Tool | Description |
|------|-------------|
| `get_trace` | Inspect a trace by ID with section-based output |
| `get_latest_trace` | Most recent trace for a bot, optionally filtered by channel |
| `get_llm_call_body` | Retrieve raw LLM request/response bodies by ref |

### Analysis
| Tool | Description |
|------|-------------|
| `diagnose_trace` | Automated diagnostic — flags failures, slow calls, truncation, cache misses, tool errors |
| `compare_traces` | Side-by-side diff of two traces — context overlap, token deltas, config differences |

## Section System

Core design principle: **never dump a full trace unless explicitly asked**. Agents start with `summary`, then drill into specific sections.

| Section | What it returns |
|---------|----------------|
| `summary` | Compact overview: IDs, timing, activation reason, outcome, context stats, LLM stats, tool stats, log counts |
| `activation` | Why the bot activated and trigger events |
| `context` | Context build with message previews, token breakdown, truncation info |
| `llm_calls` | LLM call metadata (model, duration, tokens, stop reason) — body refs kept as refs |
| `tool_executions` | Tool runs with truncated input/output |
| `logs` | Full log array |
| `raw_messages` | Discord messages with truncated content |
| `config` | Bot config snapshot |
| `outcome` | Success/error details, response text, sent message IDs |
| `full` | Entire trace, unmodified (WARNING: large) |

## Setup

```bash
npm install
npm run build
```

### Environment

| Variable | Default | Required |
|----------|---------|----------|
| `TRACE_SERVER_URL` | `http://localhost:3847` | No |
| `TRACE_SERVER_TOKEN` | — | Yes |
| `REQUEST_TIMEOUT_MS` | `15000` | No |

Copy `.env.example` to `.env` and fill in `TRACE_SERVER_TOKEN`.

### Claude Code

Add to your project's `.mcp.json`:

```json
{
  "mcpServers": {
    "trace-mcp": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/trace-mcp/dist/index.js"],
      "env": {
        "TRACE_SERVER_URL": "https://your-server:3848",
        "TRACE_SERVER_TOKEN": "your-token"
      }
    }
  }
}
```

## Typical Workflow

```
server_status          → verify connection
list_bots              → find bot names
list_traces(bot=opus46)→ scan recent activations
get_trace(id, summary) → quick overview
get_trace(id, llm_calls)→ drill into LLM details
diagnose_trace(id)     → automated issue detection
compare_traces(a, b)   → diff two activations
```

## Architecture

```
src/
  index.ts          — Entry point, MCP server setup, stdio transport
  config.ts         — Zod-validated env config
  client.ts         — Typed HTTP client wrapping trace-server endpoints
  types.ts          — Response interfaces, successResult/errorResult helpers
  sections.ts       — Section extraction from full traces
  tools/
    discovery.ts    — list_bots, list_channels, server_status
    listing.ts      — list_traces, search_message
    inspection.ts   — get_trace, get_latest_trace
    llm-bodies.ts   — get_llm_call_body
    analysis.ts     — diagnose_trace, compare_traces
```

**Transport:** stdio
**Backend:** HTTP proxy to trace-server (Node 20+ fetch, no HTTP library deps)
**Dependencies:** `@modelcontextprotocol/sdk`, `zod`, `dotenv`
