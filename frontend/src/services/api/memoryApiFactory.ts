import { DataMode } from '../../types/memory';
import { ApiClient, FetchLike } from './apiClient';
import { HttpMemoryApi } from './httpMemoryApi';
import { MemoryApi } from './MemoryApi';
import { MockMemoryApi, MockMemoryApiOptions } from './mockMemoryApi';

export interface MemoryApiFactoryOptions {
  mode?: string;
  baseUrl?: string;
  fetchFn?: FetchLike;
  client?: ApiClient;
  mockOptions?: MockMemoryApiOptions;
}

function readViteDataMode(): string | undefined {
  // Use direct static `import.meta.env.VITE_DATA_MODE` so Vite injects/replaces it
  // in both dev and production builds, with safe fallback for Node test execution.
  const viteValue = import.meta.env?.VITE_DATA_MODE;
  if (viteValue !== undefined) {
    return viteValue;
  }
  const maybeProcess = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process;
  return maybeProcess?.env?.VITE_DATA_MODE;
}

export function resolveDataMode(explicitMode?: string): DataMode {
  const raw = (explicitMode ?? readViteDataMode() ?? 'mock')
    .trim()
    .toLowerCase();

  if (raw === '' || raw === 'mock') {
    return 'mock';
  }
  if (raw === 'api') {
    return 'api';
  }

  throw new Error(
    `Unsupported VITE_DATA_MODE "${raw}". Expected "mock" or "api".`
  );
}

export function createMemoryApi(options: MemoryApiFactoryOptions = {}): MemoryApi {
  const mode = resolveDataMode(options.mode);
  if (mode === 'api') {
    const client =
      options.client ??
      new ApiClient({
        baseUrl: options.baseUrl,
        fetchFn: options.fetchFn,
      });
    return new HttpMemoryApi(client);
  }

  return new MockMemoryApi(options.mockOptions);
}
