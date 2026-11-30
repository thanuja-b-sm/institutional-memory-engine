import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer, loadEnv, resolveConfig } from 'vite';
import App from '../../App';
import { AuthProvider } from '../../context/AuthContext';
import { Sidebar } from '../../components/layout/Sidebar';
import { SettingsPage } from '../../pages/SettingsPage';
import { AuthController } from './authController';
import { ApiError, FetchLike } from './apiClient';
import { HttpMemoryApi } from './httpMemoryApi';
import { createMemoryApi, resolveDataMode } from './memoryApiFactory';
import { MockMemoryApi } from './mockMemoryApi';
import { AuthUser, SessionRecord } from '../../types/memory';

const SAMPLE_USER: AuthUser = {
  id: 'usr-owner',
  email: 'owner@nexora.local',
  fullName: 'Jordan Hayes',
  isActive: true,
  memberships: [
    {
      organizationId: 'org-nexora',
      organizationName: 'Nexora Trading & Distribution',
      organizationSubtitle: 'Mid-Sized B2B Distribution · PostgreSQL',
      isDemo: false,
      region: 'Austin, TX',
      role: 'owner',
    },
  ],
};

function createMemoryStorageStub(): {
  storage: Storage;
  writes: Array<{ key: string; value: string }>;
} {
  const map = new Map<string, string>();
  const writes: Array<{ key: string; value: string }> = [];
  const storage = {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (idx: number) => Array.from(map.keys())[idx] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      writes.push({ key: k, value: v });
      map.set(k, v);
    },
  } as Storage;
  return { storage, writes };
}

test('AuthController session restoration, loading gate, and zero browser storage persistence', async () => {
  const localStub = createMemoryStorageStub();
  const sessionStub = createMemoryStorageStub();
  Object.defineProperty(globalThis, 'localStorage', {
    value: localStub.storage,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'sessionStorage', {
    value: sessionStub.storage,
    configurable: true,
  });

  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    calls.push({ url, init });
    return new Response(
      JSON.stringify({ user: SAMPLE_USER, csrfToken: 'csrf-restored-abc123' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const controller = new AuthController({
    mode: 'api',
    baseUrl: '/api/v1',
    fetchFn: mockFetch,
  });

  // Initial loading state does NOT render protected workspace pages
  assert.equal(controller.getSnapshot().status, 'loading');
  const loadingHtml = renderToStaticMarkup(
    React.createElement(AuthProvider, {
      controller,
      children: React.createElement(App),
    })
  );
  assert.match(loadingHtml, /Verifying active session/);
  assert.doesNotMatch(loadingHtml, /Knowledge Graph/);

  const restored = await controller.restoreSession();
  assert.equal(restored?.email, 'owner@nexora.local');
  assert.equal(controller.getSnapshot().status, 'authenticated');
  assert.equal(controller.apiClient.getCsrfToken(), 'csrf-restored-abc123');
  assert.equal(calls[0].init?.credentials, 'include');

  // Verify no session or CSRF tokens were written to localStorage or sessionStorage
  assert.equal(localStub.writes.length, 0);
  assert.equal(sessionStub.writes.length, 0);

  controller.dispose();
});

test('Login valid/invalid, anonymous LoginPage gate, CSRF attachment, 401 clears auth, 403 preserves auth', async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  let nextStatus = 401;

  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    calls.push({ url, init });

    if (url.endsWith('/auth/me')) {
      return new Response(JSON.stringify({ detail: 'Authentication required.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.endsWith('/auth/login')) {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as {
        email: string;
        password: string;
      };
      if (parsed.password === 'valid-secret-password') {
        return new Response(
          JSON.stringify({ user: SAMPLE_USER, csrfToken: 'csrf-login-xyz' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ detail: 'Invalid email or password.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.includes('/insights/INS-001')) {
      if (nextStatus === 403) {
        return new Response(
          JSON.stringify({ detail: 'You do not have permission to perform this action.' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (nextStatus === 401) {
        return new Response(JSON.stringify({ detail: 'Session expired.' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ id: 'INS-001', status: 'reviewed' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ status: 'ok', revokedCount: 1 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const controller = new AuthController({
    mode: 'api',
    baseUrl: '/api/v1',
    fetchFn: mockFetch,
  });

  // Unauthenticated session probe exposes LoginPage and NOT protected workspace
  await controller.restoreSession();
  assert.equal(controller.getSnapshot().status, 'unauthenticated');
  const anonHtml = renderToStaticMarkup(
    React.createElement(AuthProvider, {
      controller,
      children: React.createElement(App),
    })
  );
  assert.match(anonHtml, /Sign in to access your organizational workspace/);
  assert.doesNotMatch(anonHtml, /Knowledge Graph/);

  // Invalid login preserves unauthenticated state and surfaces error
  await assert.rejects(
    () => controller.login('owner@nexora.local', 'bad-pass'),
    (err: unknown) => err instanceof ApiError && err.status === 401
  );
  assert.equal(controller.getSnapshot().status, 'unauthenticated');
  assert.equal(controller.getSnapshot().authError, 'Invalid email or password.');

  // Valid login restores authenticated user + in-memory CSRF token
  await controller.login('owner@nexora.local', 'valid-secret-password');
  assert.equal(controller.getSnapshot().status, 'authenticated');
  assert.equal(controller.apiClient.getCsrfToken(), 'csrf-login-xyz');

  // 403 on business mutation throws ApiError WITHOUT clearing auth state
  nextStatus = 403;
  await assert.rejects(
    () =>
      controller.memoryApi.updateInsightStatus('INS-001', {
        status: 'reviewed',
        organizationId: 'org-nexora',
      }),
    (err: unknown) => err instanceof ApiError && err.status === 403
  );
  const patchCall = calls[calls.length - 1];
  const patchHeaders = patchCall.init?.headers as Record<string, string>;
  assert.equal(patchHeaders['X-CSRF-Token'], 'csrf-login-xyz');
  assert.equal(controller.getSnapshot().status, 'authenticated');
  assert.equal(controller.apiClient.getCsrfToken(), 'csrf-login-xyz');

  // 401 on protected endpoint clears auth state and CSRF token centrally
  nextStatus = 401;
  await assert.rejects(
    () =>
      controller.memoryApi.updateInsightStatus('INS-001', {
        status: 'reviewed',
        organizationId: 'org-nexora',
      }),
    (err: unknown) => err instanceof ApiError && err.status === 401
  );
  assert.equal(controller.getSnapshot().status, 'unauthenticated');
  assert.equal(controller.apiClient.getCsrfToken(), null);

  controller.dispose();
});

test('Logout, session listing, individual revocation, logout-all, and authenticated UI rendering', async () => {
  const calls: Array<{ url: string; method: string }> = [];
  const sampleSessions: SessionRecord[] = [
    {
      id: 'sess-current',
      createdAt: '2026-11-30T10:00:00Z',
      lastSeenAt: '2026-11-30T12:00:00Z',
      idleExpiresAt: '2026-12-01T00:00:00Z',
      absoluteExpiresAt: '2026-12-07T10:00:00Z',
      userAgent: 'Mozilla/5.0 Chrome/131',
      isCurrent: true,
    },
    {
      id: 'sess-other',
      createdAt: '2026-11-29T08:00:00Z',
      lastSeenAt: '2026-11-30T07:00:00Z',
      idleExpiresAt: '2026-11-30T19:00:00Z',
      absoluteExpiresAt: '2026-12-06T08:00:00Z',
      userAgent: 'Firefox/132',
      isCurrent: false,
    },
  ];

  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ url, method });

    if (url.endsWith('/auth/login')) {
      return new Response(
        JSON.stringify({ user: SAMPLE_USER, csrfToken: 'csrf-sess-1' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.endsWith('/auth/sessions')) {
      return new Response(JSON.stringify({ sessions: sampleSessions }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ status: 'ok', revokedCount: 1 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const controller = new AuthController({
    mode: 'api',
    baseUrl: '/api/v1',
    fetchFn: mockFetch,
  });

  await controller.login('owner@nexora.local', 'valid-secret-password');
  const sessions = await controller.listSessions();
  assert.equal(sessions.length, 2);
  assert.equal(sessions[0].isCurrent, true);

  await controller.revokeSession('sess-other');
  assert.deepEqual(calls[calls.length - 1], {
    url: '/api/v1/auth/sessions/sess-other',
    method: 'DELETE',
  });

  await controller.logout();
  assert.equal(controller.getSnapshot().status, 'unauthenticated');
  assert.equal(controller.apiClient.getCsrfToken(), null);

  await controller.login('owner@nexora.local', 'valid-secret-password');
  await controller.logoutAll();
  assert.equal(controller.getSnapshot().status, 'unauthenticated');
  assert.equal(controller.apiClient.getCsrfToken(), null);

  // Sidebar displays authenticated user rather than hardcoded Alex Morgan
  const sidebarHtml = renderToStaticMarkup(
    React.createElement(Sidebar, {
      activePage: 'overview',
      onNavigate: () => {},
      organizations: [
        {
          id: 'org-nexora',
          name: 'Nexora Trading & Distribution',
          subtitle: 'PostgreSQL',
          isDemo: false,
          region: 'Austin, TX',
        },
      ],
      activeOrg: {
        id: 'org-nexora',
        name: 'Nexora Trading & Distribution',
        subtitle: 'PostgreSQL',
        isDemo: false,
        region: 'Austin, TX',
      },
      onSelectOrg: () => {},
      openInsightCount: 2,
      mobileOpen: false,
      onCloseMobile: () => {},
      currentUser: SAMPLE_USER,
      activeUserRole: 'owner',
      showLogout: true,
      onLogout: () => {},
    })
  );
  assert.match(sidebarHtml, /Jordan Hayes/);
  assert.match(sidebarHtml, /Owner/);
  assert.doesNotMatch(sidebarHtml, /Alex Morgan/);

  // SettingsPage renders Active Sessions & Security block cleanly when auth enabled
  const settingsHtml = renderToStaticMarkup(
    React.createElement(SettingsPage, {
      activeOrg: {
        id: 'org-nexora',
        name: 'Nexora Trading & Distribution',
        subtitle: 'PostgreSQL',
        isDemo: false,
        region: 'Austin, TX',
      },
      canResetDemo: false,
      onResetDemoState: () => {},
      isAuthEnabled: true,
      onListSessions: async () => sampleSessions,
      onRevokeSession: async () => {},
      onLogoutAll: async () => {},
    })
  );
  assert.match(settingsHtml, /Active Sessions &amp; Security/);
  assert.match(settingsHtml, /Log Out All Sessions/);

  controller.dispose();
});

test('Vite dev transform injects VITE_DATA_MODE=api from envDir into memoryApiFactory and apiClient', async () => {
  const frontendRoot = path.resolve(import.meta.dirname, '../../..');
  const repoRoot = path.resolve(frontendRoot, '..');
  const resolved = await resolveConfig({ root: frontendRoot }, 'serve', 'development');
  assert.ok(typeof resolved.envDir === 'string');
  assert.equal(path.resolve(resolved.envDir), repoRoot);
  assert.equal(resolved.envPrefix, 'VITE_');

  if (fs.existsSync(path.join(repoRoot, '.env'))) {
    const repoEnv = loadEnv('development', repoRoot, 'VITE_');
    assert.ok('VITE_DATA_MODE' in repoEnv);
  }

  // Create an isolated temp envDir with VITE_DATA_MODE=api to verify Vite's real AST/env transform
  const tempEnvDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ime-vite-env-'));
  fs.writeFileSync(
    path.join(tempEnvDir, '.env'),
    'VITE_DATA_MODE=api\nVITE_API_BASE_URL=/api/v1\n',
    'utf8'
  );

  const server = await createServer({
    root: frontendRoot,
    envDir: tempEnvDir,
    envPrefix: 'VITE_',
    configFile: false,
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true },
  });

  try {
    const factoryTransform = await server.transformRequest('/src/services/api/memoryApiFactory.ts');
    assert.ok(factoryTransform);
    assert.match(factoryTransform.code, /import\.meta\.env\s*=/);
    assert.match(factoryTransform.code, /"VITE_DATA_MODE":\s*"api"/);

    const clientTransform = await server.transformRequest('/src/services/api/apiClient.ts');
    assert.ok(clientTransform);
    assert.match(clientTransform.code, /import\.meta\.env\s*=/);
    assert.match(clientTransform.code, /"VITE_API_BASE_URL":\s*"\/api\/v1"/);
  } finally {
    await server.close();
    fs.rmSync(tempEnvDir, { recursive: true, force: true });
  }
});

test('Environment-driven mode selection, API connection-error gate, mock preservation, and invalid-mode failure', async () => {
  const prevMode = process.env.VITE_DATA_MODE;
  try {
    // 1. Env-driven API mode (without explicit mode argument)
    process.env.VITE_DATA_MODE = 'api';
    assert.equal(resolveDataMode(), 'api');
    const apiInstance = createMemoryApi();
    assert.ok(apiInstance instanceof HttpMemoryApi);

    const apiController = new AuthController({
      fetchFn: async () => {
        throw new TypeError('connect ECONNREFUSED 127.0.0.1:8000');
      },
    });
    assert.equal(apiController.dataMode, 'api');
    assert.equal(apiController.getSnapshot().status, 'loading');
    assert.ok(apiController.memoryApi instanceof HttpMemoryApi);

    // Network failure -> connection_error with Retry button, NEVER mock fallback
    await apiController.restoreSession();
    assert.equal(apiController.getSnapshot().status, 'connection_error');
    const errorHtml = renderToStaticMarkup(
      React.createElement(AuthProvider, {
        controller: apiController,
        children: React.createElement(App),
      })
    );
    assert.match(errorHtml, /API Connection Error/);
    assert.match(errorHtml, /Retry Connection/);
    assert.doesNotMatch(errorHtml, /Nexora Demo Analyst/);
    assert.doesNotMatch(errorHtml, /Demonstration Data/);
    apiController.dispose();

    // 2. Explicit mock mode preserves demonstration mode cleanly
    process.env.VITE_DATA_MODE = 'mock';
    assert.equal(resolveDataMode(), 'mock');
    const mockController = new AuthController();
    assert.equal(mockController.dataMode, 'mock');
    assert.equal(mockController.getSnapshot().status, 'authenticated');
    assert.equal(mockController.getSnapshot().user?.fullName, 'Nexora Demo Analyst');
    assert.ok(mockController.memoryApi instanceof MockMemoryApi);
    mockController.dispose();

    // 3. Invalid mode throws clearly and AuthProvider renders configuration error instead of mock fallback
    process.env.VITE_DATA_MODE = 'invalid-mode';
    assert.throws(() => resolveDataMode(), /Unsupported VITE_DATA_MODE "invalid-mode"/);
    const invalidConfigHtml = renderToStaticMarkup(
      React.createElement(AuthProvider, {
        children: React.createElement(App),
      })
    );
    assert.match(invalidConfigHtml, /Invalid Application Configuration/);
    assert.match(invalidConfigHtml, /Unsupported VITE_DATA_MODE/);
    assert.doesNotMatch(invalidConfigHtml, /Nexora Demo Analyst/);
  } finally {
    if (prevMode === undefined) {
      delete process.env.VITE_DATA_MODE;
    } else {
      process.env.VITE_DATA_MODE = prevMode;
    }
  }
});
