import {
  AuthUser,
  DataMode,
  LogoutResponse,
  SessionRecord,
} from '../../types/memory';
import { ApiClient, ApiError, FetchLike } from './apiClient';
import { AuthApi } from './authApi';
import { MemoryApi } from './MemoryApi';
import { createMemoryApi, resolveDataMode } from './memoryApiFactory';
import { MockMemoryApi } from './mockMemoryApi';

export type AuthStatus =
  | 'loading'
  | 'authenticated'
  | 'unauthenticated'
  | 'connection_error';

export interface AuthStateSnapshot {
  status: AuthStatus;
  user: AuthUser | null;
  authError: string | null;
  dataMode: DataMode;
}

export interface AuthControllerOptions {
  mode?: string;
  baseUrl?: string;
  fetchFn?: FetchLike;
}

const MOCK_DEMO_USER: AuthUser = {
  id: 'demo-user',
  email: 'demo@nexora.local',
  fullName: 'Nexora Demo Analyst',
  isActive: true,
  memberships: [
    {
      organizationId: 'org-nexora',
      organizationName: 'Nexora Trading & Distribution',
      organizationSubtitle: 'Mid-Sized B2B Distribution · Demonstration Data',
      isDemo: true,
      region: 'Austin, TX',
      role: 'owner',
    },
  ],
};

/**
 * Pure framework-agnostic authentication & session controller backed by ApiClient + AuthApi.
 * Holds CSRF tokens only in ApiClient memory and cleanly resets auth state on 401/logout.
 */
export class AuthController {
  public readonly dataMode: DataMode;
  public readonly apiClient: ApiClient;
  public readonly authApi: AuthApi;
  public readonly memoryApi: MemoryApi;

  private state: AuthStateSnapshot;
  private listeners: Set<(snapshot: AuthStateSnapshot) => void> = new Set();

  constructor(options: AuthControllerOptions = {}) {
    this.dataMode = resolveDataMode(options.mode);
    this.apiClient = new ApiClient({
      baseUrl: options.baseUrl,
      fetchFn: options.fetchFn,
    });
    this.authApi = new AuthApi(this.apiClient);
    this.memoryApi = createMemoryApi({
      mode: this.dataMode,
      client: this.apiClient,
    });

    this.apiClient.setOnUnauthorized(() => {
      if (this.dataMode === 'api') {
        this.updateState({
          status: 'unauthenticated',
          user: null,
          authError: 'Your session has expired. Please sign in again.',
        });
      }
    });

    this.state =
      this.dataMode === 'mock'
        ? {
            status: 'authenticated',
            user: MOCK_DEMO_USER,
            authError: null,
            dataMode: 'mock',
          }
        : {
            status: 'loading',
            user: null,
            authError: null,
            dataMode: 'api',
          };
  }

  public getSnapshot(): AuthStateSnapshot {
    return this.state;
  }

  public subscribe(listener: (snapshot: AuthStateSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private updateState(partial: Partial<AuthStateSnapshot>): void {
    this.state = { ...this.state, ...partial };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  public async restoreSession(): Promise<AuthUser | null> {
    if (this.dataMode === 'mock') {
      this.updateState({
        status: 'authenticated',
        user: MOCK_DEMO_USER,
        authError: null,
      });
      return MOCK_DEMO_USER;
    }

    this.updateState({ status: 'loading', authError: null });
    try {
      const payload = await this.authApi.getMe();
      this.updateState({
        status: 'authenticated',
        user: payload.user,
        authError: null,
      });
      return payload.user;
    } catch (err) {
      this.apiClient.setCsrfToken(null);
      if (err instanceof ApiError && err.status === 401) {
        this.updateState({
          status: 'unauthenticated',
          user: null,
          authError: null,
        });
        return null;
      }
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to reach authentication service.';
      this.updateState({
        status: 'connection_error',
        user: null,
        authError: message,
      });
      return null;
    }
  }

  public async login(email: string, password: string): Promise<AuthUser> {
    if (this.dataMode === 'mock') {
      this.updateState({
        status: 'authenticated',
        user: MOCK_DEMO_USER,
        authError: null,
      });
      return MOCK_DEMO_USER;
    }

    this.updateState({ authError: null });
    try {
      const payload = await this.authApi.login(email, password);
      this.updateState({
        status: 'authenticated',
        user: payload.user,
        authError: null,
      });
      return payload.user;
    } catch (err) {
      const message =
        err instanceof ApiError && err.detail && typeof err.detail === 'object' && 'detail' in err.detail
          ? String((err.detail as { detail: unknown }).detail)
          : err instanceof Error
          ? err.message
          : 'Sign in failed. Please check your credentials.';
      this.updateState({
        status: 'unauthenticated',
        user: null,
        authError: message,
      });
      throw err;
    }
  }

  public async logout(): Promise<void> {
    if (this.dataMode === 'api') {
      try {
        await this.authApi.logout();
      } catch {
        // Always clear local auth state even if session already expired
      }
      this.updateState({
        status: 'unauthenticated',
        user: null,
        authError: null,
      });
    }
  }

  public async logoutAll(): Promise<LogoutResponse> {
    if (this.dataMode !== 'api') {
      return { status: 'ok', revokedCount: 0 };
    }
    try {
      return await this.authApi.logoutAll();
    } finally {
      this.updateState({
        status: 'unauthenticated',
        user: null,
        authError: null,
      });
    }
  }

  public async listSessions(): Promise<SessionRecord[]> {
    if (this.dataMode !== 'api') {
      return [];
    }
    return this.authApi.listSessions();
  }

  public async revokeSession(sessionId: string): Promise<LogoutResponse> {
    if (this.dataMode !== 'api') {
      return { status: 'ok', revokedCount: 0 };
    }
    return this.authApi.revokeSession(sessionId);
  }

  public dispose(): void {
    this.apiClient.setOnUnauthorized(null);
    this.apiClient.setCsrfToken(null);
    if (this.memoryApi instanceof MockMemoryApi) {
      this.memoryApi.dispose();
    }
  }
}
