/**
 * @ghost-work/sdk — client for a Ghost Work API.
 *
 * Open core: the client is public, the server it talks to can be the open
 * `@ghost-work/server` or a private deployment with premium plugins. Either
 * way, the API key is sent as a Bearer token and never logged.
 *
 * Copyright (C) 2026 Alejandro Reyes
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
import type { AnalysisOptions, GhostReport, ProcessDefinition } from '@ghost-work/core';

export interface ClientOptions {
  /** e.g. http://127.0.0.1:4777 or https://ghostwork.example.com */
  baseUrl: string;
  apiKey?: string;
  timeoutMs?: number;
  /** Custom fetch (tests, proxies). Defaults to the global fetch. */
  fetch?: typeof fetch;
}

/** Options that may cross the network. Plugins are server-side only. */
export type RemoteAnalysisOptions = Omit<AnalysisOptions, 'plugins'>;

export interface AnalyzeRequest {
  /** CSV text, JSON text, or an array of event objects. */
  events: string | Record<string, unknown>[];
  process: ProcessDefinition;
  format?: 'csv' | 'json';
  options?: RemoteAnalysisOptions;
}

export interface HealthResponse {
  status: 'ok';
  version: string;
  authRequired: boolean;
  plugins: { name: string; version?: string; tier?: string }[];
}

export class GhostWorkApiError extends Error {
  readonly status: number;
  readonly details: unknown;
  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'GhostWorkApiError';
    this.status = status;
    this.details = details;
  }
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** API keys must never travel in clear text to a remote host. */
export function assertSafeBaseUrl(baseUrl: string): URL {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error(`Invalid Ghost Work API URL: ${baseUrl}`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('The Ghost Work API URL must use http or https.');
  }
  if (url.protocol === 'http:' && !LOCAL_HOSTS.has(url.hostname)) {
    throw new Error('Refusing to use plain http with a remote host. Use https.');
  }
  if (url.username || url.password) {
    throw new Error('Do not put credentials in the URL. Use the apiKey option.');
  }
  return url;
}

export class GhostWorkClient {
  readonly #base: URL;
  readonly #apiKey: string | undefined;
  readonly #timeoutMs: number;
  readonly #fetch: typeof fetch;

  constructor(options: ClientOptions) {
    this.#base = assertSafeBaseUrl(options.baseUrl);
    this.#apiKey = options.apiKey || undefined;
    this.#timeoutMs = options.timeoutMs ?? 60_000;
    this.#fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  async health(): Promise<HealthResponse> {
    return this.#request<HealthResponse>('GET', '/api/health');
  }

  async analyze(request: AnalyzeRequest): Promise<GhostReport> {
    return this.#request<GhostReport>('POST', '/api/analyze', request);
  }

  async #request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (this.#apiKey) headers.authorization = `Bearer ${this.#apiKey}`;

    const response = await this.#fetch(new URL(path, this.#base), {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(this.#timeoutMs),
      redirect: 'error',
    });

    const text = await response.text();
    let payload: unknown = undefined;
    try {
      payload = text ? JSON.parse(text) : undefined;
    } catch {
      payload = text;
    }
    if (!response.ok) {
      const message =
        typeof payload === 'object' && payload !== null && 'error' in payload
          ? String((payload as { error: unknown }).error)
          : `Request failed with status ${response.status}`;
      throw new GhostWorkApiError(message, response.status, payload);
    }
    return payload as T;
  }
}
