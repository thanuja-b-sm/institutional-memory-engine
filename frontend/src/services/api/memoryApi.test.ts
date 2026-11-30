import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiClient, ApiError, FetchLike } from './apiClient';
import { HttpMemoryApi } from './httpMemoryApi';
import { createMemoryApi, resolveDataMode } from './memoryApiFactory';
import { MockMemoryApi } from './mockMemoryApi';

test('MockMemoryApi returns Nexora organization, overview, graph, sources, timeline, and insights', async () => {
  const api = new MockMemoryApi({ simulateAsyncIngestion: false });
  try {
    const org = await api.getOrganization();
    assert.equal(org.name, 'Nexora Trading & Distribution');

    const overview = await api.getOverview();
    assert.equal(overview.entities.length, 31);
    assert.equal(overview.relationships.length, 42);
    assert.equal(overview.sources.length, 7);
    assert.equal(overview.events.length, 8);
    assert.equal(overview.insights.length, 3);
    assert.equal(overview.conversations.length, 2);
    assert.equal(overview.notifications.length, 3);

    const graph = await api.getGraph();
    assert.equal(graph.entities.length, 31);
    assert.equal(graph.relationships.length, 42);

    const emptyOverview = await api.getOverview('org-nexora-eu');
    assert.equal(emptyOverview.organization.isEmpty, true);
    assert.equal(emptyOverview.entities.length, 0);
    assert.equal(emptyOverview.relationships.length, 0);
  } finally {
    api.dispose();
  }
});

test('MockMemoryApi local graph retrieval returns focal entity and neighborhood', async () => {
  const api = new MockMemoryApi({ simulateAsyncIngestion: false });
  try {
    const detail = await api.getEntity('D-014');
    assert.equal(detail.entity.code, 'D-014');
    assert.ok(detail.connectedEntities.some((c) => c.entity.id === 'SUP-A'));

    const neighborhood = await api.getEntityNeighborhood('D-014');
    const ids = new Set(neighborhood.entities.map((e) => e.id));
    assert.ok(ids.has('D-014'));
    assert.ok(ids.has('SUP-A'));
    assert.ok(ids.has('MTG-012'));
    assert.ok(neighborhood.entities.length < 31);
  } finally {
    api.dispose();
  }
});

test('MockMemoryApi askMemory returns deterministic responses for all 4 key scenarios', async () => {
  const api = new MockMemoryApi({ simulateAsyncIngestion: false });
  try {
    const q1 = await api.askMemory({ question: 'Why was Supplier A selected?' });
    assert.ok(q1.message.entityIds?.includes('SUP-A'));
    assert.ok(q1.message.entityIds?.includes('D-014'));

    const q2 = await api.askMemory({ question: 'Why is Order #1042 at risk?' });
    assert.ok(q2.message.entityIds?.includes('ORD-1042'));
    assert.ok(q2.message.entityIds?.includes('REP-009'));

    const q3 = await api.askMemory({ question: 'Which decisions affected this order?' });
    assert.ok(q3.message.entityIds?.includes('D-014'));
    assert.ok(q3.message.entityIds?.includes('D-015'));
    assert.ok(q3.message.entityIds?.includes('D-011'));

    const q4 = await api.askMemory({
      question: 'What new evidence challenges the original assumption?',
    });
    assert.ok(q4.message.entityIds?.includes('ASM-004'));
    assert.ok(q4.message.entityIds?.includes('REP-009'));
  } finally {
    api.dispose();
  }
});

test('MockMemoryApi uploadSource creates valid mock source and enforces size/format checks', async () => {
  const api = new MockMemoryApi({ simulateAsyncIngestion: false });
  try {
    const uploaded = await api.uploadSource({
      filename: 'Backup_Supplier_Memo.pdf',
      fileSizeBytes: 256 * 1024,
      department: 'Procurement',
    });
    assert.equal(uploaded.fileType, 'PDF');
    assert.equal(uploaded.status, 'pending');
    assert.equal(uploaded.department, 'Procurement');
    assert.match(uploaded.rawExcerpt, /no real file parsing executed/i);

    const sources = await api.getSources();
    assert.equal(sources[0].id, uploaded.id);

    await assert.rejects(
      () =>
        api.uploadSource({
          filename: 'malware.exe',
          fileSizeBytes: 1024,
          department: 'Procurement',
        }),
      /Unsupported file format/
    );

    await assert.rejects(
      () =>
        api.uploadSource({
          filename: 'huge.pdf',
          fileSizeBytes: 26 * 1024 * 1024,
          department: 'Procurement',
        }),
      /25 MB upload limit/
    );
  } finally {
    api.dispose();
  }
});

test('memoryApiFactory selects MockMemoryApi by default and HttpMemoryApi when configured', () => {
  assert.equal(resolveDataMode(undefined), 'mock');
  assert.equal(resolveDataMode('mock'), 'mock');
  assert.equal(resolveDataMode('api'), 'api');
  assert.throws(() => resolveDataMode('invalid'), /Unsupported VITE_DATA_MODE/);

  const defaultApi = createMemoryApi();
  assert.ok(defaultApi instanceof MockMemoryApi);
  assert.deepEqual(defaultApi.capabilities, {
    askMemory: true,
    uploadSource: true,
    reprocessSource: true,
    resetDemoState: true,
  });
  defaultApi.dispose();

  const httpApi = createMemoryApi({ mode: 'api', baseUrl: '/api/v1' });
  assert.ok(httpApi instanceof HttpMemoryApi);
  assert.deepEqual(httpApi.capabilities, {
    askMemory: false,
    uploadSource: false,
    reprocessSource: false,
    resetDemoState: false,
  });
});

test('ApiClient handles non-200 HTTP errors and network errors cleanly', async () => {
  const failingHttpFetch: FetchLike = async () =>
    new Response(JSON.stringify({ detail: 'Insight not found' }), {
      status: 404,
      statusText: 'Not Found',
      headers: { 'Content-Type': 'application/json' },
    });

  const client404 = new ApiClient({ baseUrl: '/api/v1', fetchFn: failingHttpFetch });
  await assert.rejects(
    () => client404.requestJson('/insights/INS-999'),
    (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 404);
      assert.equal(err.isNetworkError, false);
      assert.match(err.message, /HTTP 404: Insight not found/);
      return true;
    }
  );

  const networkFailFetch: FetchLike = async () => {
    throw new TypeError('Failed to fetch');
  };

  const clientNetwork = new ApiClient({ baseUrl: '/api/v1', fetchFn: networkFailFetch });
  await assert.rejects(
    () => clientNetwork.requestJson('/graph'),
    (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 0);
      assert.equal(err.isNetworkError, true);
      assert.match(err.message, /Network error while contacting \/api\/v1\/graph/);
      return true;
    }
  );
});

test('HttpMemoryApi routes requests to /api/v1 endpoints and omits manual multipart Content-Type', async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];

  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    calls.push({ url, init });

    if (url.endsWith('/sources/upload')) {
      return new Response(
        JSON.stringify({
          id: 'SRC-API-1',
          code: 'DOC-100',
          filename: 'note.txt',
          title: 'note',
          fileType: 'TXT',
          fileSizeKb: 12,
          department: 'Procurement',
          uploadedBy: 'Alex Morgan',
          uploadedAt: '2026-11-30',
          status: 'pending',
          extractionSummary: 'Queued on FastAPI',
          extractedEntities: [],
          proposedRelationships: [],
          rawExcerpt: 'Sample',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.endsWith('/memory/ask')) {
      return new Response(
        JSON.stringify({
          message: {
            id: 'msg-1',
            role: 'assistant',
            timestamp: 'Just now',
            content: 'Backend response',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({ entities: [], relationships: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const api = new HttpMemoryApi(new ApiClient({ baseUrl: '/api/v1', fetchFn: mockFetch }));

  await api.getGraph();
  assert.equal(calls[0].url, '/api/v1/graph');

  await api.getEntityNeighborhood('D-014');
  assert.equal(calls[1].url, '/api/v1/graph/D-014/neighborhood');

  const file = new File(['hello'], 'note.txt', { type: 'text/plain' });
  const uploaded = await api.uploadSource({
    file,
    filename: 'note.txt',
    fileSizeBytes: 5,
    department: 'Procurement',
  });
  assert.equal(uploaded.id, 'SRC-API-1');
  assert.equal(calls[2].url, '/api/v1/sources/upload');
  const uploadHeaders = (calls[2].init?.headers ?? {}) as Record<string, string>;
  assert.equal(uploadHeaders['Content-Type'], undefined);
  assert.ok(calls[2].init?.body instanceof FormData);

  const askRes = await api.askMemory({ question: 'Why is Order #1042 delayed?' });
  assert.equal(askRes.message.content, 'Backend response');
  assert.equal(calls[3].url, '/api/v1/memory/ask');
});

test('MockMemoryApi consumes canonical Nexora JSON fixtures including unavailable evidence and blank failed excerpt', async () => {
  const mockApi = new MockMemoryApi();
  try {
    const overview = await mockApi.getOverview('org-nexora');
    assert.equal(overview.entities.length, 31);
    assert.equal(overview.relationships.length, 42);
    assert.equal(overview.sources.length, 7);
    assert.equal(overview.events.length, 8);
    assert.equal(overview.insights.length, 3);
    const supportedRels = overview.relationships.filter(
      (r) => r.evidenceStatus === 'supported'
    );
    assert.equal(supportedRels.length, 14);

    const rel28 = overview.relationships.find((r) => r.id === 'REL-028');
    assert.ok(rel28);
    assert.equal(rel28.evidenceStatus, 'unavailable');
    assert.equal(rel28.evidenceRef, undefined);
    assert.equal(rel28.confidence, 0.97);

    const src7 = overview.sources.find((s) => s.id === 'SRC-007');
    assert.ok(src7);
    assert.equal(src7.status, 'failed');
    assert.equal(src7.rawExcerpt, '');

    const ins3 = overview.insights.find((i) => i.id === 'INS-003');
    assert.ok(ins3);
    assert.equal(ins3.newEvidence.sourceCode, 'REP-009');
    assert.equal(ins3.supportingSourceIds[0], 'SRC-002');
  } finally {
    mockApi.dispose();
  }
});
