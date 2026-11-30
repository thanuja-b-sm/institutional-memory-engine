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

function readEnvValue(key: string): string | undefined {
  const meta = import.meta as ImportMeta & {
    env?: Record<string, string | undefined>;
  };
  return meta.env?.[key];
}

export function resolveDataMode(explicitMode?: string): DataMode {
  const raw = (explicitMode ?? readEnvValue('VITE_DATA_MODE') ?? 'mock')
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
