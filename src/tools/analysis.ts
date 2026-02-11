import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getTrace, TraceServerError } from '../client.js';
import { successResult, errorResult } from '../types.js';
import type { ActivationTrace, LLMCallInfo, ToolExecutionInfo, LogEntry } from '../types.js';
import type { TraceSection } from '../sections.js';

// ============================================================================
// Diagnostic issue types
// ============================================================================

interface DiagnosticIssue {
  severity: 'error' | 'warning' | 'info';
  category: string;
  message: string;
  details?: Record<string, unknown>;
}

// ============================================================================
// diagnose_trace
// ============================================================================

function diagnoseTrace(trace: ActivationTrace): {
  issues: DiagnosticIssue[];
  overview: Record<string, unknown>;
  errorLogs: LogEntry[];
  suggestedSections: TraceSection[];
} {
  const issues: DiagnosticIssue[] = [];
  const suggestedSections = new Set<TraceSection>();

  // 1. Outcome — failed? which phase? error message
  const outcome = trace.outcome;
  if (outcome) {
    if (!outcome.success) {
      issues.push({
        severity: 'error',
        category: 'outcome',
        message: `Activation failed${outcome.error ? ` in ${outcome.error.phase} phase: ${outcome.error.message}` : ''}`,
        details: outcome.error ? { phase: outcome.error.phase } : undefined,
      });
      suggestedSections.add('outcome');
    }
  } else {
    issues.push({
      severity: 'warning',
      category: 'outcome',
      message: 'No outcome data recorded — activation may have crashed before completing',
    });
  }

  // 2. Duration — >30s flagged as slow
  if (trace.durationMs !== undefined && trace.durationMs > 30000) {
    issues.push({
      severity: 'warning',
      category: 'performance',
      message: `Slow activation: ${(trace.durationMs / 1000).toFixed(1)}s total duration`,
      details: { durationMs: trace.durationMs },
    });
  }

  // 3. Context — truncated? how many messages rolled off?
  const ctx = trace.contextBuild;
  if (ctx) {
    if (ctx.didTruncate) {
      issues.push({
        severity: 'warning',
        category: 'context',
        message: `Context truncated: ${ctx.messagesRolledOff ?? '?'} messages rolled off${ctx.truncateReason ? ` (${ctx.truncateReason})` : ''}`,
        details: {
          messagesConsidered: ctx.messagesConsidered,
          messagesIncluded: ctx.messagesIncluded,
          messagesRolledOff: ctx.messagesRolledOff,
        },
      });
      suggestedSections.add('context');
    }

    // Check for very high token usage
    if (ctx.tokenEstimates?.total > 150000) {
      issues.push({
        severity: 'warning',
        category: 'context',
        message: `Very large context: ~${Math.round(ctx.tokenEstimates.total / 1000)}k tokens estimated`,
        details: { tokenEstimates: ctx.tokenEstimates },
      });
      suggestedSections.add('context');
    }
  }

  // 4. LLM calls — errors? hit max_tokens? no cache hits on large inputs?
  for (const call of trace.llmCalls ?? []) {
    if (call.error) {
      issues.push({
        severity: 'error',
        category: 'llm',
        message: `LLM call ${call.callId} error: ${call.error.message}${call.error.retryCount > 0 ? ` (${call.error.retryCount} retries)` : ''}`,
        details: { callId: call.callId, model: call.model, error: call.error },
      });
      suggestedSections.add('llm_calls');
    }

    if (call.response?.stopReason === 'max_tokens') {
      issues.push({
        severity: 'warning',
        category: 'llm',
        message: `LLM call ${call.callId} hit max_tokens — response was truncated`,
        details: { callId: call.callId, model: call.model, outputTokens: call.tokenUsage?.outputTokens },
      });
      suggestedSections.add('llm_calls');
    }

    // Slow individual LLM call (>20s)
    if (call.durationMs > 20000) {
      issues.push({
        severity: 'warning',
        category: 'performance',
        message: `Slow LLM call ${call.callId}: ${(call.durationMs / 1000).toFixed(1)}s`,
        details: { callId: call.callId, model: call.model, durationMs: call.durationMs },
      });
    }

    // No cache hits on large input
    if (
      call.tokenUsage?.inputTokens > 10000 &&
      (!call.tokenUsage.cacheReadTokens || call.tokenUsage.cacheReadTokens === 0)
    ) {
      issues.push({
        severity: 'info',
        category: 'caching',
        message: `LLM call ${call.callId}: ${call.tokenUsage.inputTokens} input tokens with no cache hits`,
        details: {
          callId: call.callId,
          inputTokens: call.tokenUsage.inputTokens,
          cacheReadTokens: call.tokenUsage.cacheReadTokens ?? 0,
        },
      });
    }
  }

  // 5. Tool executions — failures? slow (>10s)?
  for (const tool of trace.toolExecutions ?? []) {
    if (tool.error) {
      issues.push({
        severity: 'error',
        category: 'tools',
        message: `Tool "${tool.toolName}" failed: ${tool.error}`,
        details: { toolName: tool.toolName, toolCallId: tool.toolCallId },
      });
      suggestedSections.add('tool_executions');
    }

    if (tool.durationMs > 10000) {
      issues.push({
        severity: 'warning',
        category: 'performance',
        message: `Slow tool "${tool.toolName}": ${(tool.durationMs / 1000).toFixed(1)}s`,
        details: { toolName: tool.toolName, durationMs: tool.durationMs },
      });
      suggestedSections.add('tool_executions');
    }
  }

  // 6. Logs — error/warning counts, first error message
  const errorLogs: LogEntry[] = [];
  let warningCount = 0;
  for (const log of trace.logs ?? []) {
    if (log.level === 'error' || log.level === 'fatal') {
      errorLogs.push(log);
    }
    if (log.level === 'warn') {
      warningCount++;
    }
  }

  if (errorLogs.length > 0) {
    issues.push({
      severity: 'error',
      category: 'logs',
      message: `${errorLogs.length} error log(s) found. First: ${errorLogs[0]!.message}`,
      details: { errorCount: errorLogs.length, firstError: errorLogs[0]!.message },
    });
    suggestedSections.add('logs');
  }

  if (warningCount > 5) {
    issues.push({
      severity: 'info',
      category: 'logs',
      message: `${warningCount} warning logs found`,
    });
  }

  // 7. Tool depth — hit max tool depth?
  if (outcome?.hitMaxToolDepth) {
    issues.push({
      severity: 'warning',
      category: 'tools',
      message: `Hit max tool depth (${outcome.maxToolDepth}) — response may be incomplete`,
      details: { maxToolDepth: outcome.maxToolDepth },
    });
    suggestedSections.add('tool_executions');
    suggestedSections.add('llm_calls');
  }

  // Build overview
  const overview = {
    traceId: trace.traceId,
    timestamp: trace.timestamp,
    botId: trace.botId,
    channelId: trace.channelId,
    durationMs: trace.durationMs ?? null,
    success: outcome?.success ?? null,
    llmCalls: (trace.llmCalls ?? []).length,
    toolExecutions: (trace.toolExecutions ?? []).length,
    logEntries: (trace.logs ?? []).length,
  };

  return {
    issues,
    overview,
    errorLogs: errorLogs.slice(0, 5), // Cap at 5 to keep output manageable
    suggestedSections: Array.from(suggestedSections),
  };
}

// ============================================================================
// compare_traces
// ============================================================================

function compareTraces(
  traceA: ActivationTrace,
  traceB: ActivationTrace,
): Record<string, unknown> {
  const ctxA = traceA.contextBuild;
  const ctxB = traceB.contextBuild;

  // Context window overlap — which Discord message IDs appear in both
  const contextIdsA = new Set(
    (ctxA?.messages ?? []).map((m) => m.discordMessageId).filter(Boolean) as string[],
  );
  const contextIdsB = new Set(
    (ctxB?.messages ?? []).map((m) => m.discordMessageId).filter(Boolean) as string[],
  );
  const contextOverlap = [...contextIdsA].filter((id) => contextIdsB.has(id));

  // Token usage aggregation
  function aggregateTokens(trace: ActivationTrace) {
    let input = 0, output = 0, cacheRead = 0, cacheCreate = 0;
    for (const call of trace.llmCalls ?? []) {
      input += call.tokenUsage?.inputTokens ?? 0;
      output += call.tokenUsage?.outputTokens ?? 0;
      cacheRead += call.tokenUsage?.cacheReadTokens ?? 0;
      cacheCreate += call.tokenUsage?.cacheCreationTokens ?? 0;
    }
    return { input, output, cacheRead, cacheCreate, total: input + output };
  }

  const tokensA = aggregateTokens(traceA);
  const tokensB = aggregateTokens(traceB);

  // Config diff (shallow key comparison)
  const configA = traceA.config ?? {};
  const configB = traceB.config ?? {};
  const allConfigKeys = new Set([...Object.keys(configA), ...Object.keys(configB)]);
  const configDiffs: Record<string, { a: unknown; b: unknown }> = {};
  for (const key of allConfigKeys) {
    const valA = configA[key];
    const valB = configB[key];
    if (JSON.stringify(valA) !== JSON.stringify(valB)) {
      configDiffs[key] = { a: valA, b: valB };
    }
  }

  // Models used
  const modelsA = [...new Set((traceA.llmCalls ?? []).map((c) => c.model))];
  const modelsB = [...new Set((traceB.llmCalls ?? []).map((c) => c.model))];

  return {
    traceA: {
      traceId: traceA.traceId,
      timestamp: traceA.timestamp,
      botId: traceA.botId,
      channelId: traceA.channelId,
    },
    traceB: {
      traceId: traceB.traceId,
      timestamp: traceB.timestamp,
      botId: traceB.botId,
      channelId: traceB.channelId,
    },
    duration: {
      a: traceA.durationMs ?? null,
      b: traceB.durationMs ?? null,
      deltaMs:
        traceA.durationMs !== undefined && traceB.durationMs !== undefined
          ? traceB.durationMs - traceA.durationMs
          : null,
    },
    outcome: {
      a: {
        success: traceA.outcome?.success ?? null,
        error: traceA.outcome?.error?.message ?? null,
      },
      b: {
        success: traceB.outcome?.success ?? null,
        error: traceB.outcome?.error?.message ?? null,
      },
    },
    context: {
      a: {
        messagesIncluded: ctxA?.messagesIncluded ?? null,
        didTruncate: ctxA?.didTruncate ?? false,
        estimatedTokens: ctxA?.tokenEstimates?.total ?? null,
      },
      b: {
        messagesIncluded: ctxB?.messagesIncluded ?? null,
        didTruncate: ctxB?.didTruncate ?? false,
        estimatedTokens: ctxB?.tokenEstimates?.total ?? null,
      },
      overlapMessageCount: contextOverlap.length,
      uniqueToA: contextIdsA.size - contextOverlap.length,
      uniqueToB: contextIdsB.size - contextOverlap.length,
    },
    tokens: {
      a: tokensA,
      b: tokensB,
      delta: {
        input: tokensB.input - tokensA.input,
        output: tokensB.output - tokensA.output,
        total: tokensB.total - tokensA.total,
      },
    },
    models: {
      a: modelsA,
      b: modelsB,
      same: JSON.stringify(modelsA) === JSON.stringify(modelsB),
    },
    llmCalls: {
      a: (traceA.llmCalls ?? []).length,
      b: (traceB.llmCalls ?? []).length,
    },
    toolExecutions: {
      a: (traceA.toolExecutions ?? []).length,
      b: (traceB.toolExecutions ?? []).length,
    },
    configDifferences: Object.keys(configDiffs).length > 0 ? configDiffs : 'no differences',
  };
}

// ============================================================================
// Registration
// ============================================================================

export function registerAnalysisTools(server: McpServer): void {
  server.tool(
    'diagnose_trace',
    'Automated diagnostic for a trace: flags issues (failures, slow calls, truncation, cache misses, max_tokens, tool errors), provides an overview, and suggests which sections to inspect next.',
    {
      trace_id: z.string().describe('The trace ID to diagnose'),
    },
    async ({ trace_id }) => {
      try {
        const trace = await getTrace(trace_id);
        const result = diagnoseTrace(trace);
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
    'compare_traces',
    'Side-by-side comparison of two traces: context window overlap, token usage delta, config differences, outcome comparison, model changes.',
    {
      trace_id_a: z.string().describe('First trace ID (baseline)'),
      trace_id_b: z.string().describe('Second trace ID (comparison)'),
    },
    async ({ trace_id_a, trace_id_b }) => {
      try {
        const [traceA, traceB] = await Promise.all([
          getTrace(trace_id_a),
          getTrace(trace_id_b),
        ]);
        const result = compareTraces(traceA, traceB);
        return successResult(result);
      } catch (err) {
        if (err instanceof TraceServerError) {
          if (err.statusCode === 404) {
            return errorResult(`One or both traces not found. Verify the trace IDs with list_traces.`);
          }
          return errorResult(err.message);
        }
        return errorResult((err as Error).message);
      }
    },
  );
}
