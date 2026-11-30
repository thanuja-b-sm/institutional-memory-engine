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
import { Sidebar } from '../../components/layout/Sidebar';
import { AskMemoryPage } from '../../pages/AskMemoryPage';
import { InsightsPage } from '../../pages/InsightsPage';
import { KnowledgeGraphPage } from '../../pages/KnowledgeGraphPage';
import { OverviewPage } from '../../pages/OverviewPage';
import { SettingsPage } from '../../pages/SettingsPage';
import { SourcesPage } from '../../pages/SourcesPage';
import { TimelinePage } from '../../pages/TimelinePage';
import { AuthController } from './authController';
import { ApiError, FetchLike } from './apiClient';
import { HttpMemoryApi } from './httpMemoryApi';
import { createMemoryApi } from './memoryApiFactory';
import {
  AuthUser,
  Entity,
  MemoryInsight,
  Organization,
  OrganizationalEvent,
  Relationship,
  SessionRecord,
  Source,
} from '../../types/memory';

const SAMPLE_ORG: Organization = {
  id: 'org-space-shuttle-case-study',
  name: 'Space Shuttle Safety Case Study',
  subtitle: 'Historical NASA Challenger & Columbia Organisational Safety Archive',
  disclaimer: 'Historical case study compiled solely from published NASA Commission and CAIB reports.',
  isEmpty: false,
  region: 'Historical Archive (1986-2003)',
};

const EMPTY_ORG: Organization = {
  id: 'org-empty-workspace',
  name: 'Empty Audit Workspace',
  subtitle: 'PostgreSQL',
  isEmpty: true,
  region: 'Global',
};

const SAMPLE_USER: AuthUser = {
  id: 'usr-case-owner',
  email: 'researcher@case.test',
  fullName: 'Case Researcher',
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
  assert.match(loadingHtml, /Verifying active session/);
  assert.doesNotMatch(loadingHtml, /Knowledge Graph/);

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
            value: 'CAIB Finding',
            sourceCode: 'CAIB-V1',
            sourceTitle: 'CAIB Report',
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
  assert.match(unauthHtml, /Sign In/);
  assert.doesNotMatch(unauthHtml, /Demonstration Data/);

  await assert.rejects(
    () => controller.login(SAMPLE_USER.email, 'wrong-password'),
    (err: unknown) => err instanceof ApiError && err.status === 401
  );

  const loggedIn = await controller.login(SAMPLE_USER.email, 'valid-secret-password');
  assert.equal(loggedIn.fullName, 'Case Researcher');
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
  assert.match(errorHtml, /API Connection Error/);
  assert.match(errorHtml, /Retry Connection/);
  assert.doesNotMatch(errorHtml, /Demonstration Data/);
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
    React.createElement(Sidebar, {
      activePage: 'overview',
      onNavigate: () => {},
      organizations: [SAMPLE_ORG],
      activeOrg: SAMPLE_ORG,
      onSelectOrg: () => {},
      openInsightCount: 4,
      mobileOpen: false,
      onCloseMobile: () => {},
      currentUser: SAMPLE_USER,
      activeUserRole: 'owner',
      showLogout: true,
      onLogout: () => {},
    })
  );
  assert.match(sidebarHtml, /Case Researcher/);
  assert.match(sidebarHtml, /Owner/);
  assert.doesNotMatch(sidebarHtml, /Demo Analyst/);

  const settingsHtml = renderToStaticMarkup(
    React.createElement(SettingsPage, {
      activeOrg: SAMPLE_ORG,
      isAuthEnabled: true,
      onListSessions: async () => sampleSessions,
      onRevokeSession: async () => {},
      onLogoutAll: async () => {},
    })
  );
  assert.match(settingsHtml, /Active Sessions &amp; Security/);
  assert.match(settingsHtml, /Log Out All Sessions/);
  assert.doesNotMatch(settingsHtml, /Reset Demo Data/);

  controller.dispose();
});

test('Empty workspace states render cleanly across all views without fabricated sample records', () => {
  const overviewHtml = renderToStaticMarkup(
    React.createElement(OverviewPage, {
      activeOrg: EMPTY_ORG,
      entities: [],
      relationships: [],
      sources: [],
      events: [],
      insights: [],
      onNavigate: () => {},
      onInspectEntityInGraph: () => {},
      onOpenAskWithQuestion: () => {},
    })
  );
  assert.match(overviewHtml, /has no indexed memory records yet/);

  const graphHtml = renderToStaticMarkup(
    React.createElement(KnowledgeGraphPage, {
      entities: [],
      relationships: [],
      selectedEntityId: null,
      selectedEdgeId: null,
      onSelectEntity: () => {},
      onSelectEdge: () => {},
      onOpenEvidence: () => {},
    })
  );
  assert.match(graphHtml, /No Entities Indexed Yet/);

  const sourcesHtml = renderToStaticMarkup(
    React.createElement(SourcesPage, {
      activeOrg: EMPTY_ORG,
      isUploadAvailable: false,
      canReprocess: false,
      sources: [],
      onUploadSource: async () => {
        throw new Error('disabled');
      },
      onRetrySource: async () => {
        throw new Error('disabled');
      },
      onInspectEntityInGraph: () => {},
    })
  );
  assert.match(sourcesHtml, /No source documents indexed in this workspace yet/);
  assert.doesNotMatch(sourcesHtml, /Simulate Sample Upload/);

  const timelineHtml = renderToStaticMarkup(
    React.createElement(TimelinePage, {
      events: [],
      entities: [],
      sources: [],
      onInspectEntityInGraph: () => {},
      onOpenEvidence: () => {},
    })
  );
  assert.match(timelineHtml, /No chronological events recorded in PostgreSQL yet/);

  const insightsHtml = renderToStaticMarkup(
    React.createElement(InsightsPage, {
      insights: [],
      sources: [],
      onToggleReviewed: () => {},
      onInspectEntityInGraph: () => {},
      onOpenEvidence: () => {},
    })
  );
  assert.match(insightsHtml, /No analytical insights recorded yet/);

  const askHtml = renderToStaticMarkup(
    React.createElement(AskMemoryPage, {
      activeOrg: EMPTY_ORG,
      isAskAvailable: false,
      entities: [],
      relationships: [],
      conversations: [],
      activeConversationId: '',
      pendingQuestion: null,
      onClearPendingQuestion: () => {},
      onSelectConversation: () => {},
      onUpdateConversations: () => {},
      onAskMemory: async () => {
        throw new Error('disabled');
      },
      onInspectEntityInGraph: () => {},
      onOpenEvidence: () => {},
      onNavigate: () => {},
    })
  );
  assert.match(askHtml, /has no indexed memory to query/);
});

test('Populated case study views render provenance URLs, SHA-256, chunks, and Analyst Synthesis badges', () => {
  const sampleEntity: Entity = {
    id: 'ENT-FIND-CAIB-5-1',
    code: 'FIND-CAIB-5.1',
    name: 'CAIB Sec. 5.1 Assessment of Post-Challenger Safety Authority',
    type: 'finding',
    department: 'External Investigation',
    description: 'HQ safety lacked direct authority over center safety units.',
    createdAt: '2003-08-26',
    updatedAt: '2003-08-26',
    metadata: {},
    evidenceRefs: [],
  };
  const sampleRel: Relationship = {
    id: 'REL-1',
    sourceId: 'ENT-FIND-CAIB-5-1',
    targetId: 'ENT-FIND-CAIB-5-1',
    type: 'DOCUMENTED_IN',
    label: 'Documented In',
    description: 'Page 100 finding.',
    verified: true,
    reviewStatus: 'verified',
    evidenceStatus: 'supported',
    confidence: null,
    createdAt: '2003-08-26',
  };
  const sampleSource: Source = {
    id: 'SRC-004',
    code: 'CAIB-V1',
    filename: 'CAIBreportv1.pdf',
    title: 'Columbia Accident Investigation Board Report, Volume I',
    fileType: 'PDF',
    fileSizeKb: 8036,
    department: 'External Investigation',
    uploadedBy: 'Official NASA Primary Archive',
    uploadedAt: '2003-08-26',
    status: 'completed',
    extractionSummary: 'Verified official report',
    sourceUrl: 'https://www.nasa.gov/wp-content/uploads/static/history/columbia/reports/CAIBreportv1.pdf',
    publisher: 'NASA / CAIB',
    publicationDate: '2003-08-26',
    checksumSha256: '2f1aca1' + '0'.repeat(57),
    extractedEntities: [],
    proposedRelationships: [],
    chunks: [
      {
        id: 8,
        chunkIndex: 1,
        pageNumber: 100,
        chapterSection: 'Chapter 5, Section 5.1',
        heading: 'The Shuttle Program After Return to Flight',
        content: 'NASA also established an Office of Safety, Reliability, and Quality Assurance...',
      },
    ],
    rawExcerpt: 'Verified excerpt',
  };
  const sampleEvent: OrganizationalEvent = {
    id: 'EVT-2003-08-26',
    timestamp: '2003-08-26T12:00:00Z',
    displayDate: 'Aug 26, 2003',
    displayTime: 'CAIB Vol I',
    title: 'CAIB Volume I Assesses Safety Authority',
    summary: 'Sec. 5.1 page 100 finding.',
    category: 'assumption',
    department: 'External Investigation',
    primaryEntityId: sampleEntity.id,
    relatedEntityIds: [],
  };
  const sampleInsight: MemoryInsight = {
    id: 'INS-001',
    code: 'SYN-001',
    title: 'Independent Safety Oversight Drift',
    category: 'Institutional Oversight Drift',
    evidenceClassification: 'analyst_synthesis',
    severity: 'high',
    status: 'open',
    detectedAt: 'Aug 2003',
    department: 'Safety Oversight',
    summary: 'Synthesis comparing 1986 implementation and 2003 CAIB assessment.',
    reasoning: 'Center reporting lines persisted.',
    originalAssumption: {
      label: '1986 Reform',
      value: 'HQ SRM&QA Established',
      sourceCode: 'RC-IMPL-REC4',
      sourceTitle: 'Implementation Report',
      date: 'Dec 1986',
      pageRef: 'p. 45',
    },
    newEvidence: {
      label: '2003 CAIB Finding',
      value: 'Lacked Direct Authority',
      sourceCode: 'CAIB-V1',
      sourceTitle: 'CAIB Volume I',
      date: 'Aug 2003',
      pageRef: 'Ch. 5 Sec. 5.1 p. 100',
    },
    relatedDecisionId: sampleEntity.id,
    affectedEntityIds: [sampleEntity.id],
    supportingSourceIds: [sampleSource.id],
    confidence: null,
  };

  const overviewHtml = renderToStaticMarkup(
    React.createElement(OverviewPage, {
      activeOrg: SAMPLE_ORG,
      entities: [sampleEntity],
      relationships: [sampleRel],
      sources: [sampleSource],
      events: [sampleEvent],
      insights: [sampleInsight],
      onNavigate: () => {},
      onInspectEntityInGraph: () => {},
      onOpenAskWithQuestion: () => {},
    })
  );
  assert.match(overviewHtml, /Historical NASA/);
  assert.match(overviewHtml, /Historical case study compiled solely from published NASA/);

  const sourcesHtml = renderToStaticMarkup(
    React.createElement(SourcesPage, {
      activeOrg: SAMPLE_ORG,
      isUploadAvailable: false,
      canReprocess: false,
      sources: [sampleSource],
      onUploadSource: async () => sampleSource,
      onRetrySource: async () => sampleSource,
      onInspectEntityInGraph: () => {},
    })
  );
  assert.match(sourcesHtml, /CAIBreportv1\.pdf/);
  assert.match(sourcesHtml, /Chapter 5, Section 5\.1/);
  assert.match(sourcesHtml, /Page 100/);

  const insightsHtml = renderToStaticMarkup(
    React.createElement(InsightsPage, {
      insights: [sampleInsight],
      sources: [sampleSource],
      onToggleReviewed: () => {},
      onInspectEntityInGraph: () => {},
      onOpenEvidence: () => {},
    })
  );
  assert.match(insightsHtml, /Analyst Synthesis/);

  const askHtml = renderToStaticMarkup(
    React.createElement(AskMemoryPage, {
      activeOrg: SAMPLE_ORG,
      isAskAvailable: false,
      entities: [sampleEntity],
      relationships: [sampleRel],
      conversations: [],
      activeConversationId: '',
      pendingQuestion: null,
      onClearPendingQuestion: () => {},
      onSelectConversation: () => {},
      onUpdateConversations: () => {},
      onAskMemory: async () => {
        throw new Error('disabled');
      },
      onInspectEntityInGraph: () => {},
      onOpenEvidence: () => {},
      onNavigate: () => {},
    })
  );
  assert.match(askHtml, /Natural-language synthesis endpoint is not active/);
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
    server: { middlewareMode: true, hmr: false },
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
