import type { ActivationTrace } from './types.js';

export const TRACE_SECTIONS = [
  'summary',
  'activation',
  'context',
  'llm_calls',
  'tool_executions',
  'logs',
  'raw_messages',
  'config',
  'outcome',
  'full',
] as const;

export type TraceSection = (typeof TRACE_SECTIONS)[number];

/**
 * Extract a specific section from a full trace.
 * The goal is to never dump the entire trace unless explicitly asked —
 * agents start with `summary`, then drill into specific sections.
 */
export function extractSection(trace: ActivationTrace, section: TraceSection): unknown {
  switch (section) {
    case 'full':
      return trace;

    case 'activation':
      return trace.activation ?? null;

    case 'context':
      return extractContext(trace);

    case 'llm_calls':
      return extractLlmCalls(trace);

    case 'tool_executions':
      return extractToolExecutions(trace);

    case 'logs':
      return trace.logs ?? [];

    case 'raw_messages':
      return extractRawMessages(trace);

    case 'config':
      return trace.config ?? {};

    case 'outcome':
      return extractOutcome(trace);

    case 'summary':
    default:
      return extractSummary(trace);
  }
}

// ============================================================================
// Summary — compact overview (~200-400 tokens)
// ============================================================================

function extractSummary(trace: ActivationTrace): unknown {
  const firstTrigger = trace.activation?.triggerEvents?.[0];
  const outcome = trace.outcome;
  const responsePreview = outcome?.responseText
    ? outcome.responseText.length > 200
      ? outcome.responseText.substring(0, 200) + '...'
      : outcome.responseText
    : null;

  // Aggregate LLM stats
  const models: string[] = [];
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalCacheRead = 0;
  let totalCacheCreate = 0;

  for (const call of trace.llmCalls ?? []) {
    if (call.model && !models.includes(call.model)) models.push(call.model);
    totalInputTokens += call.tokenUsage?.inputTokens ?? 0;
    totalOutputTokens += call.tokenUsage?.outputTokens ?? 0;
    totalCacheRead += call.tokenUsage?.cacheReadTokens ?? 0;
    totalCacheCreate += call.tokenUsage?.cacheCreationTokens ?? 0;
  }

  // Log level counts
  const logCounts: Record<string, number> = {};
  for (const log of trace.logs ?? []) {
    logCounts[log.level] = (logCounts[log.level] ?? 0) + 1;
  }

  // Tool error count
  const toolErrors = (trace.toolExecutions ?? []).filter((t) => t.error).length;

  return {
    traceId: trace.traceId,
    timestamp: trace.timestamp,
    botId: trace.botId,
    channelId: trace.channelId,
    isThread: trace.isThread ?? false,
    parentChannelId: trace.parentChannelId ?? null,
    durationMs: trace.durationMs ?? null,
    activation: {
      reason: trace.activation?.reason ?? null,
      triggerAuthor: firstTrigger?.authorName ?? null,
      triggerPreview: firstTrigger?.contentPreview ?? null,
    },
    outcome: {
      success: outcome?.success ?? null,
      error: outcome?.error
        ? { message: outcome.error.message, phase: outcome.error.phase }
        : null,
      responsePreview,
      messagesSent: outcome?.messagesSent ?? 0,
    },
    context: {
      messagesConsidered: trace.contextBuild?.messagesConsidered ?? null,
      messagesIncluded: trace.contextBuild?.messagesIncluded ?? null,
      didTruncate: trace.contextBuild?.didTruncate ?? false,
      messagesRolledOff: trace.contextBuild?.messagesRolledOff ?? 0,
      tokenEstimates: trace.contextBuild?.tokenEstimates ?? null,
    },
    llm: {
      calls: (trace.llmCalls ?? []).length,
      models,
      tokens: {
        input: totalInputTokens,
        output: totalOutputTokens,
        cacheRead: totalCacheRead,
        cacheCreate: totalCacheCreate,
      },
    },
    tools: {
      executions: (trace.toolExecutions ?? []).length,
      errors: toolErrors,
      maxDepth: outcome?.maxToolDepth ?? null,
      hitMaxDepth: outcome?.hitMaxToolDepth ?? false,
    },
    logCounts,
  };
}

// ============================================================================
// Context — messages summarized with previews
// ============================================================================

function extractContext(trace: ActivationTrace): unknown {
  const cb = trace.contextBuild;
  if (!cb) return { error: 'No contextBuild data in this trace' };

  return {
    messagesConsidered: cb.messagesConsidered,
    messagesIncluded: cb.messagesIncluded,
    didTruncate: cb.didTruncate,
    truncateReason: cb.truncateReason ?? null,
    messagesRolledOff: cb.messagesRolledOff ?? 0,
    tokenEstimates: cb.tokenEstimates,
    configSnapshot: cb.configSnapshot,
    cacheMarker: cb.cacheMarker ?? null,
    previousCacheMarker: cb.previousCacheMarker ?? null,
    stopSequences: cb.stopSequences,
    imagesIncluded: cb.imagesIncluded,
    imageDetails: cb.imageDetails,
    toolCacheEntries: cb.toolCacheEntries,
    toolCacheDetails: cb.toolCacheDetails,
    messages: (cb.messages ?? []).map((m) => ({
      position: m.position,
      participant: m.participant,
      contentPreview:
        m.contentPreview.length > 100
          ? m.contentPreview.substring(0, 100) + '...'
          : m.contentPreview,
      tokenEstimate: m.tokenEstimate,
      isTrigger: m.isTrigger,
      hasImages: m.hasImages,
      hasCacheControl: m.hasCacheControl,
      discordMessageId: m.discordMessageId,
      transformations: m.transformations.length > 0 ? m.transformations : undefined,
    })),
  };
}

// ============================================================================
// LLM Calls — metadata only, body refs kept as refs
// ============================================================================

function extractLlmCalls(trace: ActivationTrace): unknown {
  return (trace.llmCalls ?? []).map((call) => ({
    callId: call.callId,
    depth: call.depth,
    startedAt: call.startedAt,
    durationMs: call.durationMs,
    model: call.model,
    request: call.request,
    response: call.response,
    tokenUsage: call.tokenUsage,
    error: call.error ?? null,
    // Body references — not resolved, use get_llm_call_body to fetch
    bodyRefs: {
      requestBodyRef: call.requestBodyRef ?? null,
      requestBodyRefs: call.requestBodyRefs ?? null,
      responseBodyRef: call.responseBodyRef ?? null,
      responseBodyRefs: call.responseBodyRefs ?? null,
      membraneRequestRef: call.membraneRequestRef ?? null,
      membraneResponseRef: call.membraneResponseRef ?? null,
    },
  }));
}

// ============================================================================
// Tool Executions — truncated input/output
// ============================================================================

function extractToolExecutions(trace: ActivationTrace): unknown {
  return (trace.toolExecutions ?? []).map((t) => ({
    llmCallId: t.llmCallId,
    toolCallId: t.toolCallId,
    toolName: t.toolName,
    durationMs: t.durationMs,
    input: truncateObject(t.input, 200),
    output:
      t.output.length > 300
        ? t.output.substring(0, 300) + `... (${t.fullOutputLength} chars total)`
        : t.output,
    outputTruncated: t.outputTruncated,
    sentToDiscord: t.sentToDiscord,
    imageCount: t.imageCount ?? 0,
    error: t.error ?? null,
  }));
}

// ============================================================================
// Raw Messages — content truncated
// ============================================================================

function extractRawMessages(trace: ActivationTrace): unknown {
  return (trace.rawDiscordMessages ?? []).map((m) => ({
    id: m.id,
    author: m.author,
    content:
      m.content.length > 300
        ? m.content.substring(0, 300) + '...'
        : m.content,
    timestamp: m.timestamp,
    attachments: m.attachments,
    replyTo: m.replyTo ?? null,
  }));
}

// ============================================================================
// Outcome — response truncated
// ============================================================================

function extractOutcome(trace: ActivationTrace): unknown {
  const o = trace.outcome;
  if (!o) return { error: 'No outcome data in this trace' };

  return {
    success: o.success,
    responseText:
      o.responseText.length > 500
        ? o.responseText.substring(0, 500) + `... (${o.responseLength} chars total)`
        : o.responseText,
    responseLength: o.responseLength,
    sentMessageIds: o.sentMessageIds,
    messagesSent: o.messagesSent,
    maxToolDepth: o.maxToolDepth,
    hitMaxToolDepth: o.hitMaxToolDepth,
    error: o.error ?? null,
    stateUpdates: o.stateUpdates,
  };
}

// ============================================================================
// Helpers
// ============================================================================

/** Truncate string values in an object for compact display */
function truncateObject(obj: Record<string, unknown>, maxLen: number): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'string' && value.length > maxLen) {
      result[key] = value.substring(0, maxLen) + '...';
    } else {
      result[key] = value;
    }
  }
  return result;
}
