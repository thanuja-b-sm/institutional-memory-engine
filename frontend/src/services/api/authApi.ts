import {
  AuthSessionPayload,
  LogoutResponse,
  SessionListResponse,
  SessionRecord,
} from '../../types/memory';
import { ApiClient } from './apiClient';

/**
 * Authentication and session management client built on top of the shared ApiClient.
 * Keeps CSRF tokens strictly in memory on the shared ApiClient instance.
 */
export class AuthApi {
  private readonly client: ApiClient;

  constructor(client: ApiClient) {
    this.client = client;
  }

  public async getMe(): Promise<AuthSessionPayload> {
    const payload = await this.client.requestJson<AuthSessionPayload>('/auth/me', {
      skipUnauthorizedHandler: true,
    });
    this.client.setCsrfToken(payload.csrfToken);
    return payload;
  }

  public async login(email: string, password: string): Promise<AuthSessionPayload> {
    const payload = await this.client.requestJson<AuthSessionPayload>('/auth/login', {
      method: 'POST',
      body: { email, password },
      skipUnauthorizedHandler: true,
      omitCsrfToken: true,
    });
    this.client.setCsrfToken(payload.csrfToken);
    return payload;
  }

  public async logout(): Promise<LogoutResponse> {
    try {
      return await this.client.requestJson<LogoutResponse>('/auth/logout', {
        method: 'POST',
        skipUnauthorizedHandler: true,
      });
    } finally {
      this.client.setCsrfToken(null);
    }
  }

  public async listSessions(): Promise<SessionRecord[]> {
    const payload = await this.client.requestJson<SessionListResponse>('/auth/sessions');
    return payload.sessions;
  }

  public async revokeSession(sessionId: string): Promise<LogoutResponse> {
    return this.client.requestJson<LogoutResponse>(
      `/auth/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE' }
    );
  }

  public async logoutAll(): Promise<LogoutResponse> {
    try {
      return await this.client.requestJson<LogoutResponse>('/auth/logout-all', {
        method: 'POST',
        skipUnauthorizedHandler: true,
      });
    } finally {
      this.client.setCsrfToken(null);
    }
  }
}
