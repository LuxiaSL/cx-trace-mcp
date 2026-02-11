import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getTrace, listTraces, TraceServerError } from '../client.js';
import { successResult, errorResult } from '../types.js';
import { TRACE_SECTIONS, extractSection, type TraceSection } from '../sections.js';

const sectionSchema = z
  .enum(TRACE_SECTIONS as unknown as [string, ...string[]])
  .default('summary')
  .describe(
    'Section to return: summary (default, compact overview), activation, context, llm_calls, tool_executions, logs, raw_messages, config, outcome, or full (entire trace — WARNING: large)',
  );

export function registerInspectionTools(server: McpServer): void {
  server.tool(
    'get_trace',
    'Inspect a specific trace by ID. Returns a compact summary by default — use the section parameter to drill into specific areas. Start with summary, then request specific sections as needed.',
    {
      trace_id: z.string().describe('The trace ID to inspect'),
      section: sectionSchema,
    },
    async ({ trace_id, section }) => {
      try {
        const trace = await getTrace(trace_id);
        const result = extractSection(trace, section as TraceSection);
        return successResult(result);
      } catch (err) {
        if (err instanceof TraceServerError) {
          if (err.statusCode === 404) {
            return errorResult(`Trace "${trace_id}" not found. Use list_traces to find valid trace IDs.`);
          }
          return errorResult(err.message);
        }
        return errorResult((err as Error).message);
      }
    },
  );

  server.tool(
    'get_latest_trace',
    'Get the most recent trace for a bot, optionally filtered by channel. Convenience wrapper around list_traces + get_trace. Returns summary by default.',
    {
      bot: z.string().describe('Bot name to get latest trace for'),
      channel: z.string().optional().describe('Filter to traces from this channel ID'),
      section: sectionSchema,
    },
    async ({ bot, channel, section }) => {
      try {
        // Fetch the most recent trace for this bot/channel
        const listing = await listTraces({ bot, channel, limit: 1 });

        if (listing.traces.length === 0) {
          return errorResult(
            `No traces found for bot "${bot}"${channel ? ` in channel ${channel}` : ''}. Use list_bots to see available bots.`,
          );
        }

        const latest = listing.traces[0]!;
        const trace = await getTrace(latest.traceId);
        const result = extractSection(trace, section as TraceSection);
        return successResult(result);
      } catch (err) {
        if (err instanceof TraceServerError) return errorResult(err.message);
        return errorResult((err as Error).message);
      }
    },
  );
}
