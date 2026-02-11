import { getConfig } from './config.js';
import type {
  ActivationTrace,
  BotListResponse,
  ChannelListResponse,
  SearchResponse,
  TraceListResponse,
} from './types.js';

// ============================================================================
// Error type
// ============================================================================

export class TraceServerError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly endpoint: string,
  ) {
    super(message);
    this.name = 'TraceServerError';
  }
}

// ============================================================================
// Internal fetch helper
// ============================================================================

async function request<T>(path: string, description: string): Promise<T> {
  const config = getConfig();
  const url = `${config.TRACE_SERVER_URL}${path}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${config.TRACE_SERVER_TOKEN}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      let detail = body;
      try {
        const parsed = JSON.parse(body);
        detail = parsed.error ?? body;
      } catch { /* use raw body */ }
      throw new TraceServerError(
        `${description} failed (${res.status}): ${detail}`,
        res.status,
        path,
      );
    }

    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof TraceServerError) throw err;
    if ((err as Error).name === 'AbortError') {
      throw new TraceServerError(
        `${description} timed out after ${config.REQUEST_TIMEOUT_MS}ms`,
        0,
        path,
      );
    }
    throw new TraceServerError(
      `${description} failed: ${(err as Error).message}`,
      0,
      path,
    );
  } finally {
    clearTimeout(timeout);
  }
}

// ============================================================================
// Public API
// ============================================================================

export async function listBots(): Promise<BotListResponse> {
  return request<BotListResponse>('/api/bots', 'List bots');
}

export async function listChannels(): Promise<ChannelListResponse> {
  return request<ChannelListResponse>('/api/channels', 'List channels');
}

export interface ListTracesParams {
  limit?: number;
  offset?: number;
  channel?: string;
  failed?: boolean;
  bot?: string;
}

export async function listTraces(params: ListTracesParams = {}): Promise<TraceListResponse> {
  const qs = new URLSearchParams();
  if (params.limit !== undefined) qs.set('limit', String(params.limit));
  if (params.offset !== undefined) qs.set('offset', String(params.offset));
  if (params.channel) qs.set('channel', params.channel);
  if (params.failed) qs.set('failed', 'true');
  if (params.bot) qs.set('bot', params.bot);
  const query = qs.toString();
  return request<TraceListResponse>(
    `/api/traces${query ? `?${query}` : ''}`,
    'List traces',
  );
}

export async function getTrace(traceId: string): Promise<ActivationTrace> {
  return request<ActivationTrace>(`/api/trace/${encodeURIComponent(traceId)}`, `Get trace ${traceId}`);
}

export async function searchMessage(query: string, bot?: string): Promise<SearchResponse> {
  const qs = new URLSearchParams({ q: query });
  if (bot) qs.set('bot', bot);
  return request<SearchResponse>(`/api/search?${qs}`, 'Search message');
}

export async function getRequestBody(ref: string): Promise<unknown> {
  return request<unknown>(`/api/request/${encodeURIComponent(ref)}`, `Get request body ${ref}`);
}

export async function getResponseBody(ref: string): Promise<unknown> {
  return request<unknown>(`/api/response/${encodeURIComponent(ref)}`, `Get response body ${ref}`);
}

export async function getMembraneRequest(ref: string): Promise<unknown> {
  return request<unknown>(`/api/membrane-request/${encodeURIComponent(ref)}`, `Get membrane request ${ref}`);
}

export async function getMembraneResponse(ref: string): Promise<unknown> {
  return request<unknown>(`/api/membrane-response/${encodeURIComponent(ref)}`, `Get membrane response ${ref}`);
}
