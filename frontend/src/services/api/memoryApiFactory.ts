import { ApiClient, FetchLike } from './apiClient';
import { HttpMemoryApi } from './httpMemoryApi';
import { MemoryApi } from './MemoryApi';

export interface MemoryApiFactoryOptions {
  baseUrl?: string;
  fetchFn?: FetchLike;
  client?: ApiClient;
}

/**
 * Create the API-only MemoryApi provider backed by FastAPI + PostgreSQL.
 */
export function createMemoryApi(options: MemoryApiFactoryOptions = {}): MemoryApi {
  const client =
    options.client ??
    new ApiClient({
      baseUrl: options.baseUrl,
      fetchFn: options.fetchFn,
    });
  return new HttpMemoryApi(client);
}
