import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer, resolveConfig } from 'vite';
import App from '../../App';
import { AuthProvider } from '../../context/AuthContext';
import { WorkspaceHeader } from '../../components/layout/WorkspaceHeader';
import { OverviewPage } from '../../pages/OverviewPage';
import { SettingsPage } from '../../pages/SettingsPage';
import { SourcesPage } from '../../pages/SourcesPage';
import { SearchPage } from '../../pages/SearchPage';
import { loginHref, readWorkspaceRoute, workspaceHref, type WorkspaceRoute } from '../../utils/workspaceRoute';
import { AuthController } from './authController';
import { ApiError, FetchLike } from './apiClient';
import { HttpMemoryApi } from './httpMemoryApi';
import { createMemoryApi } from './memoryApiFactory';
import {
  AuthUser,
  MemoryInsight,
  Organization,
  SessionRecord,
  Source,
} from '../../types/memory';

const SAMPLE_ORG: Organization = {
  id: 'org-operations',
  name: 'Operations',
  subtitle: 'Team procedures',
  isEmpty: false,
  region: 'Colombo',
};

const EMPTY_ORG: Organization = {
  id: 'org-empty-workspace',
  name: 'Empty Audit Workspace',
  subtitle: 'PostgreSQL',
  isEmpty: true,
  region: 'Global',
};

const SAMPLE_USER: AuthUser = {
  id: 'usr-operations-owner',
  email: 'operator@operations.test',
  fullName: 'Morgan Lee',
  isActive: true,
  memberships: [
    {
      organizationId: SAMPLE_ORG.id,
      organizationName: SAMPLE_ORG.name,
      organizationSubtitle: SAMPLE_ORG.subtitle,
      disclaimer: SAMPLE_ORG.disclaimer,
      isEmpty: false,
      region: SAMPLE_ORG.region,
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

  const mockFetch: FetchLike = async () =>
    new Response(
      JSON.stringify({ user: SAMPLE_USER, csrfToken: 'csrf-restored-abc123' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  const controller = new AuthController({
    baseUrl: '/api/v1',
    fetchFn: mockFetch,
  });

  assert.equal(controller.getSnapshot().status, 'loading');
  const loadingHtml = renderToStaticMarkup(
    React.createElement(AuthProvider, {
      controller,
      children: React.createElement(App),
    })
  );
  assert.match(loadingHtml, /Signing you in/);

  const restored = await controller.restoreSession();
  assert.equal(restored?.email, SAMPLE_USER.email);
  assert.equal(controller.getSnapshot().status, 'authenticated');
  assert.equal(controller.apiClient.getCsrfToken(), 'csrf-restored-abc123');
  assert.equal(localStub.writes.length, 0);
  assert.equal(sessionStub.writes.length, 0);

  controller.dispose();
});

test('AuthController rejects login cleanly, enforces CSRF header, and blocks mock fallback on network errors', async () => {
  let authed = false;
  let capturedPatchHeaders: Record<string, string> = {};

  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();

    if (url.endsWith('/auth/me')) {
      return new Response(
        JSON.stringify(
          authed
            ? { user: SAMPLE_USER, csrfToken: 'csrf-from-login-999' }
            : { detail: 'Authentication required.' }
        ),
        { status: authed ? 200 : 401, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.endsWith('/auth/login') && method === 'POST') {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as {
        email?: string;
        password?: string;
      };
      if (parsed.password !== 'valid-secret-password') {
        return new Response(
          JSON.stringify({ detail: 'Invalid email or password.' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }
      authed = true;
      return new Response(
        JSON.stringify({ user: SAMPLE_USER, csrfToken: 'csrf-from-login-999' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.includes('/insights/INS-001') && method === 'PATCH') {
      capturedPatchHeaders = (init?.headers ?? {}) as Record<string, string>;
      return new Response(
        JSON.stringify({
          id: 'INS-001',
          code: 'SYN-001',
          title: 'Test insight',
          category: 'Institutional Oversight Drift',
          evidenceClassification: 'analyst_synthesis',
          severity: 'high',
          status: 'reviewed',
          detectedAt: 'Aug 2003',
          department: 'Safety Oversight',
          summary: 'Updated',
          reasoning: 'Reviewed',
          originalAssumption: {
            label: 'Initial',
            value: 'Initial value',
            sourceCode: 'RC-IMPL-REC4',
            sourceTitle: 'Implementation Report',
            date: 'Dec 1986',
          },
          newEvidence: {
            label: 'Assessment',
            value: 'Closing check',
            sourceCode: 'OPS-01',
            sourceTitle: 'Shift handover checklist',
            date: 'Aug 2003',
          },
          relatedDecisionId: 'ENT-IMPL-SRM-QA',
          affectedEntityIds: [],
          supportingSourceIds: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const controller = new AuthController({
    baseUrl: '/api/v1',
    fetchFn: mockFetch,
  });

  await controller.restoreSession();
  assert.equal(controller.getSnapshot().status, 'unauthenticated');

  const unauthHtml = renderToStaticMarkup(
    React.createElement(AuthProvider, {
      controller,
      children: React.createElement(App),
    })
  );
  assert.match(unauthHtml, /Sign in/i);

  await assert.rejects(
    () => controller.login(SAMPLE_USER.email, 'wrong-password'),
    (err: unknown) => err instanceof ApiError && err.status === 401
  );

  const loggedIn = await controller.login(SAMPLE_USER.email, 'valid-secret-password');
  assert.equal(loggedIn.fullName, 'Morgan Lee');
  await controller.memoryApi.updateInsightStatus('INS-001', { status: 'reviewed' });
  assert.equal(capturedPatchHeaders['X-CSRF-Token'], 'csrf-from-login-999');

  controller.dispose();

  // API network error renders error card cleanly, never mock fallback
  const failingController = new AuthController({
    fetchFn: async () => {
      throw new TypeError('connect ECONNREFUSED 127.0.0.1:8000');
    },
  });
  await failingController.restoreSession();
  assert.equal(failingController.getSnapshot().status, 'connection_error');
  const errorHtml = renderToStaticMarkup(
    React.createElement(AuthProvider, {
      controller: failingController,
      children: React.createElement(App),
    })
  );
  assert.match(errorHtml, /Couldn’t connect to the app/);
  assert.match(errorHtml, /Try again/);
  failingController.dispose();
});

test('AuthController session management, Sidebar identity, and SettingsPage controls', async () => {
  const sampleSessions: SessionRecord[] = [
    {
      id: 'sess-current',
      createdAt: '2026-11-30T08:00:00Z',
      lastSeenAt: '2026-11-30T09:00:00Z',
      idleExpiresAt: '2026-11-30T21:00:00Z',
      absoluteExpiresAt: '2026-12-07T08:00:00Z',
      userAgent: 'Chrome/131',
      isCurrent: true,
    },
    {
      id: 'sess-other',
      createdAt: '2026-11-29T08:00:00Z',
      lastSeenAt: '2026-11-29T10:00:00Z',
      idleExpiresAt: '2026-11-29T22:00:00Z',
      absoluteExpiresAt: '2026-12-06T08:00:00Z',
      userAgent: 'Firefox/132',
      isCurrent: false,
    },
  ];

  const calls: Array<{ url: string; method: string }> = [];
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

  const controller = new AuthController({ baseUrl: '/api/v1', fetchFn: mockFetch });
  await controller.login(SAMPLE_USER.email, 'valid-secret-password');
  const sessions = await controller.listSessions();
  assert.equal(sessions.length, 2);

  await controller.revokeSession('sess-other');
  assert.deepEqual(calls[calls.length - 1], {
    url: '/api/v1/auth/sessions/sess-other',
    method: 'DELETE',
  });

  await controller.logout();
  assert.equal(controller.getSnapshot().status, 'unauthenticated');

  const sidebarHtml = renderToStaticMarkup(
    React.createElement(WorkspaceHeader, {
      route: { page: 'overview' },
      organizations: [SAMPLE_ORG],
      activeOrg: SAMPLE_ORG,
      name: SAMPLE_USER.fullName,
      onLogout: () => {},
    })
  );
  assert.match(sidebarHtml, /Morgan Lee/);
  assert.match(sidebarHtml, /Documents/);
  assert.match(sidebarHtml, /Sign out/);

  const settingsHtml = renderToStaticMarkup(
    React.createElement(SettingsPage, {
      onListSessions: async () => sampleSessions,
      onRevokeSession: async () => {},
      onLogoutAll: async () => {},
    })
  );
  assert.match(settingsHtml, /Where you’re signed in/);
  assert.match(settingsHtml, /Sign out everywhere/);

  controller.dispose();
});

test('Empty workspace states render cleanly across all views without fabricated sample records', () => {
  const landingHtml = renderToStaticMarkup(
    React.createElement(OverviewPage, {
      api: { listDecisions: async () => [] },
      organization: EMPTY_ORG,
      findings: [],
      sources: [],
      canReview: false,
      onReview: () => {},
      onOpenEvidence: () => {},
    })
  );
  assert.match(landingHtml, /Add a document|Open documents/);
  assert.match(landingHtml, /There are no saved findings to review/);

  const sourcesHtml = renderToStaticMarkup(
    React.createElement(SourcesPage, {
      activeOrg: EMPTY_ORG,
      isUploadAvailable: false,
      sources: [],
      onUploadSource: async () => { throw new Error('disabled'); },
      onCreateNote: async () => { throw new Error('disabled'); },
      sourceApi: {
        getSourceLibrary: async () => { throw new Error('No sources'); },
        getSource: async () => { throw new Error('No sources'); },
        getPassage: async () => { throw new Error('No sources'); },
        getSourceDownloadUrl: () => '',
      },
    })
  );
  assert.match(sourcesHtml, /Loading documents/);
  assert.doesNotMatch(sourcesHtml, /Add evidence/);

  const searchHtml = renderToStaticMarkup(
    React.createElement(SearchPage, {
      workspace: EMPTY_ORG.id,
      sources: [],
      api: { searchEvidence: async () => ({ passages: [] }) },
      onOpenEvidence: () => {},
    })
  );
  assert.match(searchHtml, /No searchable documents yet/);
  assert.match(searchHtml, /<textarea[^>]+rows="1"/);
});

test('Finding evidence retains its source locator and search link', () => {
  const document: Source = {
    id: 'SRC-004',
    code: 'OPS-01',
    filename: 'handover.pdf',
    title: 'Shift handover checklist',
    fileType: 'PDF',
    fileSizeKb: 12,
    department: 'Operations',
    uploadedBy: 'Operations team',
    uploadedAt: '2026-11-30',
    status: 'completed',
    extractionSummary: '',
    hasOriginal: true,
    rawExcerpt: '',
    chunks: [{
      id: 42,
      chunkIndex: 0,
      pageNumber: 2,
      chapterSection: 'Closing checks',
      content: 'Sign the dispatch log before handing over the shift.',
    }],
  };
  const finding: MemoryInsight = {
    id: 'INS-001',
    code: 'FIND-01',
    title: 'Confirm sign-off at shift handover',
    category: 'Finding',
    severity: 'low',
    status: 'open',
    detectedAt: '2026-11-30',
    department: 'Operations',
    summary: 'The closing checklist requires a signed dispatch log.',
    reasoning: '',
    originalAssumption: { label: '', value: '', sourceCode: '', sourceTitle: '', date: '' },
    newEvidence: { label: '', value: '', sourceCode: '', sourceTitle: '', date: '' },
    relatedDecisionId: '',
    affectedEntityIds: [],
    supportingSourceIds: [document.id],
    confidence: null,
    evidence: [{
      sourceId: document.id,
      sourceChunkId: 42,
      evidenceRole: 'supports',
      pageNumber: 2,
      excerpt: 'Sign the dispatch log before handing over the shift.',
    }],
  };
  const props = {
    api: { listDecisions: async () => [] },
    organization: SAMPLE_ORG,
    findings: [finding],
    sources: [document],
    canReview: false,
    onReview: () => {},
    onOpenEvidence: () => {},
  };
  const landingHtml = renderToStaticMarkup(React.createElement(OverviewPage, props));
  assert.match(landingHtml, /Ask Memory/);
  assert.match(landingHtml, /Needs review/);

  const legacyFinding = { ...finding, id: 'INS-LEGACY', title: 'Legacy date finding', detectedAt: 'Imported from the original report' };
  const legacyLanding = renderToStaticMarkup(React.createElement(OverviewPage, { ...props, findings: [legacyFinding, finding] }));
  assert.match(legacyLanding, /Legacy date finding/);
  assert.match(legacyLanding, /Date unavailable/);

  const findingHtml = renderToStaticMarkup(React.createElement(OverviewPage, { ...props, selectedId: finding.id }));
  assert.match(findingHtml, /Shift handover checklist/);
  assert.match(findingHtml, /Page 2/);
  assert.match(findingHtml, /\/workspaces\/org-operations\/search\?finding=INS-001/);
  assert.doesNotMatch(findingHtml, /Mark as reviewed/);

  const sourcesHtml = renderToStaticMarkup(
    React.createElement(SourcesPage, {
      activeOrg: SAMPLE_ORG,
      isUploadAvailable: false,
      sources: [document],
      selectedId: document.id,
      onUploadSource: async () => ({ ...document, intakeOutcome: 'created' as const }),
      onCreateNote: async () => ({ ...document, intakeOutcome: 'created' as const }),
      sourceApi: {
        getSourceLibrary: async () => { throw new Error('Source detail only'); },
        getSource: async () => document,
        getPassage: async () => { throw new Error('Source detail only'); },
        getSourceDownloadUrl: () => '/api/v1/sources/SRC-004/original',
      },
    })
  );
  assert.match(sourcesHtml, /handover\.pdf/);
  assert.doesNotMatch(sourcesHtml, /Closing checks/);
  assert.match(sourcesHtml, /Download original/);
  assert.match(sourcesHtml, /Search in this source/);
});

test('Vite dev config resolves root envDir and always instantiates HttpMemoryApi', async () => {
  const frontendRoot = path.resolve(import.meta.dirname, '../../..');
  const repoRoot = path.resolve(frontendRoot, '..');
  const resolved = await resolveConfig({ root: frontendRoot }, 'serve', 'development');
  assert.ok(typeof resolved.envDir === 'string');
  assert.equal(path.resolve(resolved.envDir), repoRoot);
  assert.equal(resolved.envPrefix, 'VITE_');

  const apiInstance = createMemoryApi();
  assert.ok(apiInstance instanceof HttpMemoryApi);

  const tempEnvDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ime-vite-env-'));
  fs.writeFileSync(path.join(tempEnvDir, '.env'), 'VITE_API_BASE_URL=/api/v1\n', 'utf8');

  const server = await createServer({
    root: frontendRoot,
    envDir: tempEnvDir,
    envPrefix: 'VITE_',
    configFile: false,
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
  });

  try {
    const clientTransform = await server.transformRequest('/src/services/api/apiClient.ts');
    assert.ok(clientTransform);
    assert.match(clientTransform.code, /import\.meta\.env\s*=/);
    assert.match(clientTransform.code, /"VITE_API_BASE_URL":\s*"\/api\/v1"/);
  } finally {
    await server.close();
    fs.rmSync(tempEnvDir, { recursive: true, force: true });
  }
});

test('workspace links round-trip through direct navigation and sign-in', () => {
  const workspace = 'org-library';
  const routes: [WorkspaceRoute, string][] = [
    [{ page: 'overview', workspace }, '/workspaces/org-library'],
    [{ page: 'overview', workspace, finding: 'policy/2026' }, '/workspaces/org-library/findings/policy%2F2026'],
    [{ page: 'documents', workspace, document: 'policy.pdf' }, '/workspaces/org-library/documents/policy.pdf'],
    [{ page: 'search', workspace, document: 'policy.pdf' }, '/workspaces/org-library/search?document=policy.pdf'],
    [{ page: 'account', workspace }, '/workspaces/org-library/account'],
  ];
  for (const [route, href] of routes) {
    assert.equal(workspaceHref(route), href);
    assert.equal(workspaceHref(readWorkspaceRoute(href)), href);
    assert.equal(workspaceHref(readWorkspaceRoute(loginHref(route))), href);
  }
  const oldLink = '/#view=case&workspace=org-library&finding=policy%2F2026';
  assert.equal(workspaceHref(readWorkspaceRoute(oldLink)), routes[1][1]);
  assert.equal(workspaceHref(readWorkspaceRoute('/login?next=https%3A%2F%2Fexample.com')), '/');
  assert.equal(workspaceHref(readWorkspaceRoute('/workspaces/%')), '/');
});
