import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { listBots, listChannels, TraceServerError } from '../client.js';
import { successResult, errorResult } from '../types.js';

export function registerDiscoveryTools(server: McpServer): void {
  server.tool(
    'list_bots',
    'Discover available bots that have trace data on the trace server.',
    {},
    async () => {
      try {
        const data = await listBots();
        if (data.bots.length === 0) {
          return successResult('No bots found. The trace server may not have any trace data yet.');
        }
        return successResult({ bots: data.bots, count: data.bots.length });
      } catch (err) {
        if (err instanceof TraceServerError) return errorResult(err.message);
        return errorResult((err as Error).message);
      }
    },
  );

  server.tool(
    'list_channels',
    'List Discord channels that have known trace activity. Channel names are resolved from trace data.',
    {
      name_filter: z
        .string()
        .optional()
        .describe('Case-insensitive substring to filter channel names by'),
      limit: z
        .number()
        .min(1)
        .max(500)
        .optional()
        .default(50)
        .describe('Maximum channels to return (default: 50)'),
    },
    async ({ name_filter, limit }) => {
      try {
        const data = await listChannels();

        let channels = data.channels;

        if (name_filter) {
          const lower = name_filter.toLowerCase();
          channels = channels.filter((c) => c.name.toLowerCase().includes(lower));
        }

        const total = channels.length;
        channels = channels.slice(0, limit);

        if (channels.length === 0) {
          return successResult(
            name_filter
              ? `No channels matching "${name_filter}". Try a broader filter or omit name_filter to see all.`
              : 'No channels found. Channel names are populated from trace activity.',
          );
        }

        return successResult({
          channels,
          showing: channels.length,
          total,
          ...(total > channels.length
            ? { note: `Showing ${channels.length} of ${total}. Use name_filter to narrow results or increase limit.` }
            : {}),
        });
      } catch (err) {
        if (err instanceof TraceServerError) return errorResult(err.message);
        return errorResult((err as Error).message);
      }
    },
  );

  server.tool(
    'server_status',
    'Check trace-server connectivity and basic stats. Use this to verify the connection is working.',
    {},
    async () => {
      try {
        const [bots, channels] = await Promise.all([listBots(), listChannels()]);
        return successResult({
          status: 'connected',
          bots: bots.bots.length,
          channels: channels.channels.length,
        });
      } catch (err) {
        if (err instanceof TraceServerError) {
          return errorResult(
            `Cannot reach trace server: ${err.message}${err.statusCode === 401 ? ' (check TRACE_SERVER_TOKEN)' : ''}`,
          );
        }
        return errorResult(`Cannot reach trace server: ${(err as Error).message}`);
      }
    },
  );
}
