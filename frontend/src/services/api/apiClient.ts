export type FetchLike = typeof fetch;

export class ApiError extends Error {
  public readonly status: number;
  public readonly detail?: unknown;
  public readonly isNetworkError: boolean;
  public readonly requestId?: string;

  constructor(
    message: string,
    options: { status: number; detail?: unknown; isNetworkError?: boolean; requestId?: string | null }
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = options.status;
    this.detail = options.detail;
    this.isNetworkError = Boolean(options.isNetworkError);
    this.requestId = options.requestId ?? undefined;
  }
}

export function apiFeedback(failure: unknown, fallback: string): string {
  if (!(failure instanceof ApiError)) return fallback;
  const detail = failure.detail as { detail?: unknown } | undefined;
  const message = typeof detail?.detail === 'string' ? detail.detail : fallback;
  return failure.requestId ? `${message} (Request ${failure.requestId})` : message;
}

export interface ApiClientConfig {
  baseUrl?: string;
  fetchFn?: FetchLike;
  onUnauthorized?: () => void;
}

const MUTATION_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

function readEnvBaseUrl(): string | undefined {
  // Direct static access ensures Vite injects `import.meta.env` in dev and build.
  const viteValue = import.meta.env?.VITE_API_BASE_URL;
  if (viteValue !== undefined) {
    return viteValue;
  }
  const maybeProcess = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process;
  return maybeProcess?.env?.VITE_API_BASE_URL;
}

function normalizeBaseUrl(raw?: string): string {
  const fallback = '/api/v1';
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  return trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed;
}

async function parseErrorBody(
  response: Response
): Promise<{ message: string; detail: unknown }> {
  const contentType = response.headers.get('content-type') ?? '';
  try {
    if (contentType.includes('application/json')) {
      const json = (await response.json()) as Record<string, unknown>;
      const extracted =
        typeof json.detail === 'string'
          ? json.detail
          : typeof json.message === 'string'
          ? json.message
          : typeof json.error === 'string'
          ? json.error
          : JSON.stringify(json);
      return { message: extracted, detail: json };
    }
    const text = (await response.text()).trim();
    return {
      message:
        text ||
        response.statusText ||
        `Request failed with status ${response.status}`,
      detail: text || undefined,
    };
  } catch {
    return {
      message:
        response.statusText || `Request failed with status ${response.status}`,
      detail: undefined,
    };
  }
}

function uploadRequest(url: string, init: RequestInit, progress: (ratio: number) => void): Promise<Response> {
  return new Promise((resolve, reject) => {
    const signal = init.signal;
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const request = new XMLHttpRequest();
    const stop = () => request.abort();
    request.open(init.method ?? 'POST', url);
    request.withCredentials = true;
    Object.entries(init.headers ?? {}).forEach(([key, value]) => request.setRequestHeader(key, value));
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) progress(event.loaded / event.total);
    };
    request.upload.onload = () => progress(1);
    request.onload = () => resolve(new Response(request.responseText, {
      status: request.status,
      headers: {
        'Content-Type': request.getResponseHeader('Content-Type') ?? 'text/plain',
        'X-Request-ID': request.getResponseHeader('X-Request-ID') ?? '',
      },
    }));
    request.onerror = () => reject(new Error('The upload connection was interrupted.'));
    request.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
    request.onloadend = () => signal?.removeEventListener('abort', stop);
    signal?.addEventListener('abort', stop, { once: true });
    request.send(init.body as FormData);
  });
}

export class ApiClient {
  public readonly baseUrl: string;
  private readonly fetchFn: FetchLike;
  private csrfToken: string | null = null;
  private onUnauthorized?: () => void;

  constructor(config: ApiClientConfig = {}) {
    this.baseUrl = normalizeBaseUrl(config.baseUrl ?? readEnvBaseUrl());
    this.fetchFn = config.fetchFn ?? ((...args) => fetch(...args));
    this.onUnauthorized = config.onUnauthorized;
  }

  public setCsrfToken(token: string | null): void {
    this.csrfToken = token ? token.trim() : null;
  }

  public getCsrfToken(): string | null {
    return this.csrfToken;
  }

  public setOnUnauthorized(handler?: (() => void) | null): void {
    this.onUnauthorized = handler ?? undefined;
  }

  public buildUrl(
    path: string,
    query?: Record<string, string | undefined>
  ): string {
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const url = `${this.baseUrl}${normalizedPath}`;
    if (!query) return url;

    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value.trim() !== '') {
        params.set(key, value);
      }
    }
    const qs = params.toString();
    return qs ? `${url}?${qs}` : url;
  }

  public async requestJson<T>(
    path: string,
    options: {
      method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
      body?: unknown;
      query?: Record<string, string | undefined>;
      headers?: Record<string, string>;
      signal?: AbortSignal;
      skipUnauthorizedHandler?: boolean;
      omitCsrfToken?: boolean;
      onUploadProgress?: (ratio: number) => void;
    } = {}
  ): Promise<T> {
    const method = (options.method ?? 'GET').toUpperCase();
    const url = this.buildUrl(path, options.query);
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...options.headers,
    };

    if (
      !options.omitCsrfToken &&
      MUTATION_METHODS.has(method) &&
      this.csrfToken
    ) {
      headers['X-CSRF-Token'] = this.csrfToken;
    }

    let body: BodyInit | undefined;
    if (options.body instanceof FormData) {
      body = options.body;
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }

    return this.execute<T>(
      url,
      {
        method,
        headers,
        body,
        credentials: 'include',
        signal: options.signal,
      },
      { skipUnauthorizedHandler: options.skipUnauthorizedHandler, onUploadProgress: options.onUploadProgress }
    );
  }

  public async requestBlob(
    path: string,
    options: {
      query?: Record<string, string | undefined>;
      accept?: string;
      signal?: AbortSignal;
      fallbackFilename?: string;
    } = {}
  ): Promise<{ blob: Blob; filename: string }> {
    const url = this.buildUrl(path, options.query);
    const response = await this.sendRequest(url, {
      method: 'GET',
      headers: options.accept ? { Accept: options.accept } : {},
      credentials: 'include',
      signal: options.signal,
    });
    const disposition = response.headers.get('content-disposition') ?? '';
    const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
    const plainMatch = /filename="?([^";]+)"?/i.exec(disposition);
    let filename = options.fallbackFilename ?? 'download';
    if (utf8Match?.[1]) {
      try {
        filename = decodeURIComponent(utf8Match[1].trim());
      } catch {
        filename = utf8Match[1].trim();
      }
    } else if (plainMatch?.[1]) {
      filename = plainMatch[1].trim();
    }
    return { blob: await response.blob(), filename };
  }

  private async sendRequest(
    url: string,
    init: RequestInit,
    options: { skipUnauthorizedHandler?: boolean; onUploadProgress?: (ratio: number) => void } = {}
  ): Promise<Response> {
    let response: Response;
    try {
      response = options.onUploadProgress && typeof XMLHttpRequest !== 'undefined'
        ? await uploadRequest(url, init, options.onUploadProgress)
        : await this.fetchFn(url, init);
    } catch (err) {
      const reason =
        err instanceof Error ? err.message : 'Unknown network failure';
      throw new ApiError(`Network error while contacting ${url}: ${reason}`, {
        status: 0,
        detail: err,
        isNetworkError: true,
      });
    }

    if (!response.ok) {
      if (response.status === 401 && !options.skipUnauthorizedHandler) {
        this.csrfToken = null;
        this.onUnauthorized?.();
      }
      const { message, detail } = await parseErrorBody(response);
      throw new ApiError(`HTTP ${response.status}: ${message}`, {
        status: response.status,
        detail,
        isNetworkError: false,
        requestId: response.headers.get('X-Request-ID'),
      });
    }

    return response;
  }

  private async execute<T>(
    url: string,
    init: RequestInit,
    options: { skipUnauthorizedHandler?: boolean; onUploadProgress?: (ratio: number) => void } = {}
  ): Promise<T> {
    const response = await this.sendRequest(url, init, options);

    if (response.status === 204) {
      return undefined as T;
    }

    try {
      return (await response.json()) as T;
    } catch (err) {
      throw new ApiError(`Invalid JSON response from ${url}`, {
        status: response.status,
        detail: err,
        isNetworkError: false,
        requestId: response.headers.get('X-Request-ID'),
      });
    }
  }
}
