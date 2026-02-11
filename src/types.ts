import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/** Build a success result with JSON data */
export function successResult(data: unknown): CallToolResult {
  return {
    content: [
      {
        type: 'text' as const,
        text: typeof data === 'string' ? data : JSON.stringify(data, null, 2),
      },
    ],
  };
}

/** Build an error result */
export function errorResult(message: string): CallToolResult {
  return {
    content: [{ type: 'text' as const, text: `Error: ${message}` }],
    isError: true,
  };
}

// ============================================================================
// Trace-server response shapes
// ============================================================================

export interface BotListResponse {
  bots: string[];
}

export interface ChannelEntry {
  id: string;
  name: string;
}

export interface ChannelListResponse {
  channels: ChannelEntry[];
}

export interface TraceListEntry {
  traceId: string;
  timestamp: string;
  channelId: string;
  triggeringMessageId: string;
  botName?: string;
  channelName?: string;
  activationReason?: string;
  triggerPreview?: string;
  responsePreview?: string;
  isThread?: boolean;
  parentChannelId?: string;
  success: boolean;
  durationMs: number;
  llmCallCount: number;
  toolExecutionCount: number;
  totalTokens: number;
}

export interface TraceListResponse {
  traces: TraceListEntry[];
  total: number;
  offset: number;
  limit: number;
}

export interface SearchResult {
  traceId: string;
  timestamp: string;
  role: 'trigger' | 'context' | 'sent';
  position?: number;
  success: boolean;
  responsePreview?: string;
  botName?: string;
  channelName?: string;
}

export interface SearchResponse {
  messageId: string;
  results: SearchResult[];
}

// ============================================================================
// ActivationTrace (mirrors chapterx/src/trace/types.ts, JSON-parsed)
// ============================================================================

export interface ActivationTrace {
  traceId: string;
  timestamp: string;
  channelId: string;
  guildId?: string;
  triggeringMessageId: string;
  isThread?: boolean;
  parentChannelId?: string;
  botId: string;
  botUserId?: string;
  activation: ActivationInfo;
  rawDiscordMessages?: RawDiscordMessage[];
  contextBuild?: ContextBuildInfo;
  llmCalls: LLMCallInfo[];
  toolExecutions: ToolExecutionInfo[];
  outcome?: OutcomeInfo;
  logs: LogEntry[];
  durationMs?: number;
  config?: Record<string, unknown>;
}

export interface ActivationInfo {
  reason: string;
  triggerEvents: Array<{
    type: string;
    messageId?: string;
    authorId?: string;
    authorName?: string;
    contentPreview?: string;
  }>;
}

export interface RawDiscordMessage {
  id: string;
  author: {
    id: string;
    username: string;
    displayName: string;
    bot: boolean;
  };
  content: string;
  timestamp: string;
  attachments: Array<{
    url: string;
    contentType?: string;
    filename: string;
    size: number;
  }>;
  replyTo?: string;
}

export interface ContextBuildInfo {
  messagesConsidered: number;
  messagesIncluded: number;
  messages: ContextMessageInfo[];
  imagesIncluded: number;
  imageDetails: Array<{
    discordMessageId: string;
    url: string;
    tokenEstimate: number;
  }>;
  toolCacheEntries: number;
  toolCacheDetails: Array<{
    toolName: string;
    triggeringMessageId: string;
    tokenEstimate: number;
  }>;
  didTruncate: boolean;
  truncateReason?: string;
  messagesRolledOff?: number;
  cacheMarker?: string;
  previousCacheMarker?: string;
  stopSequences: string[];
  tokenEstimates: {
    system: number;
    messages: number;
    images: number;
    tools: number;
    total: number;
  };
  configSnapshot: {
    recencyWindow: number;
    rollingThreshold: number;
    maxImages: number;
  };
}

export interface ContextMessageInfo {
  position: number;
  discordMessageId: string | null;
  participant: string;
  contentPreview: string;
  contentLength: number;
  tokenEstimate: number;
  transformations: string[];
  isTrigger: boolean;
  hasImages: boolean;
  imageCount: number;
  hasCacheControl: boolean;
  discordTimestamp?: string;
}

export interface LLMCallInfo {
  callId: string;
  depth: number;
  startedAt: string;
  durationMs: number;
  model: string;
  request: {
    messageCount: number;
    systemPromptLength: number;
    hasTools: boolean;
    toolCount: number;
    temperature?: number;
    maxTokens?: number;
    stopSequences?: string[];
    apiBaseUrl?: string;
  };
  requestBodyRef?: string;
  requestBodyRefs?: string[];
  response: {
    stopReason: string;
    contentBlocks: number;
    textLength: number;
    toolUseCount: number;
  };
  responseBodyRef?: string;
  responseBodyRefs?: string[];
  membraneRequestRef?: string;
  membraneResponseRef?: string;
  tokenUsage: {
    inputTokens: number;
    outputTokens: number;
    cacheCreationTokens?: number;
    cacheReadTokens?: number;
  };
  error?: {
    message: string;
    code?: string;
    retryCount: number;
  };
}

export interface ToolExecutionInfo {
  llmCallId: string;
  toolCallId: string;
  toolName: string;
  input: Record<string, unknown>;
  output: string;
  outputTruncated: boolean;
  fullOutputLength: number;
  durationMs: number;
  sentToDiscord: boolean;
  imageCount?: number;
  error?: string;
}

export interface OutcomeInfo {
  success: boolean;
  responseText: string;
  responseLength: number;
  sentMessageIds: string[];
  messagesSent: number;
  maxToolDepth: number;
  hitMaxToolDepth: boolean;
  error?: {
    message: string;
    phase: string;
    stack?: string;
  };
  stateUpdates: {
    cacheMarkerUpdated: boolean;
    newCacheMarker?: string;
    messageCountReset: boolean;
    newMessageCount?: number;
  };
}

export interface LogEntry {
  offsetMs: number;
  level: string;
  message: string;
  data?: Record<string, unknown>;
}
