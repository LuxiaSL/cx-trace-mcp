import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  getRequestBody,
  getResponseBody,
  getMembraneRequest,
  getMembraneResponse,
  TraceServerError,
} from '../client.js';
import { successResult, errorResult } from '../types.js';

const bodyTypeSchema = z
  .enum(['request', 'response', 'membrane_request', 'membrane_response'])
  .describe(
    'Which body to retrieve: request (raw LLM API request), response (raw LLM API response), membrane_request (membrane-normalized request), membrane_response (membrane-normalized response)',
  );

export function registerLlmBodyTools(server: McpServer): void {
  server.tool(
    'get_llm_call_body',
    'Retrieve the full raw body of an LLM request or response by its ref. Use get_trace with section=llm_calls first to find body refs. WARNING: these can be very large.',
    {
      ref: z.string().describe('Body reference string from an LLM call (e.g., from requestBodyRef or responseBodyRef)'),
      type: bodyTypeSchema,
    },
    async ({ ref, type }) => {
      try {
        let body: unknown;

        switch (type) {
          case 'request':
            body = await getRequestBody(ref);
            break;
          case 'response':
            body = await getResponseBody(ref);
            break;
          case 'membrane_request':
            body = await getMembraneRequest(ref);
            break;
          case 'membrane_response':
            body = await getMembraneResponse(ref);
            break;
        }

        return successResult(body);
      } catch (err) {
        if (err instanceof TraceServerError) {
          if (err.statusCode === 404) {
            return errorResult(
              `Body ref "${ref}" not found (type: ${type}). The body file may have been cleaned up or the ref may be invalid.`,
            );
          }
          return errorResult(err.message);
        }
        return errorResult((err as Error).message);
      }
    },
  );
}
