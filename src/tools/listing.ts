import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { listTraces, searchMessage, TraceServerError } from '../client.js';
import { successResult, errorResult } from '../types.js';

export function registerListingTools(server: McpServer): void {
  server.tool(
    'list_traces',
    'List activation traces with pagination and filters. Returns compact summaries (not full traces). Use get_trace to inspect a specific trace.',
    {
      bot: z.string().optional().describe('Filter by bot name'),
      channel: z.string().optional().describe('Filter by channel ID'),
      failed: z.boolean().optional().describe('Only show failed traces'),
      limit: z
        .number()
        .min(1)
        .max(100)
        .optional()
        .default(20)
        .describe('Number of traces to return (default: 20, max: 100)'),
      offset: z
        .number()
        .min(0)
        .optional()
        .default(0)
        .describe('Pagination offset (default: 0)'),
    },
    async ({ bot, channel, failed, limit, offset }) => {
      try {
        const data = await listTraces({ bot, channel, failed, limit, offset });

        const hasMore = (data.offset + data.traces.length) < data.total;
        return successResult({
          traces: data.traces,
          total: data.total,
          showing: `${data.offset + 1}-${data.offset + data.traces.length} of ${data.total}`,
          hasMore,
          ...(hasMore ? { nextOffset: data.offset + data.traces.length } : {}),
        });
      } catch (err) {
        if (err instanceof TraceServerError) return errorResult(err.message);
        return errorResult((err as Error).message);
      }
    },
  );

  server.tool(
    'search_message',
    'Find traces related to a Discord message ID or message URL. Shows whether the message was a trigger, part of context, or a sent response.',
    {
      query: z
        .string()
        .describe('Discord message ID or full message URL (e.g., https://discord.com/channels/guild/channel/messageId)'),
      bot: z.string().optional().describe('Filter results to a specific bot'),
    },
    async ({ query, bot }) => {
      try {
        const data = await searchMessage(query, bot);

        if (data.results.length === 0) {
          return successResult({
            messageId: data.messageId,
            results: [],
            note: 'No traces found involving this message. It may not have been in any activation context.',
          });
        }

        return successResult({
          messageId: data.messageId,
          results: data.results,
          count: data.results.length,
        });
      } catch (err) {
        if (err instanceof TraceServerError) return errorResult(err.message);
        return errorResult((err as Error).message);
      }
    },
  );
}
