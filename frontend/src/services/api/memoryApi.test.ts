import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiClient, ApiError, FetchLike } from './apiClient';
import { HttpMemoryApi } from './httpMemoryApi';
import { createMemoryApi } from './memoryApiFactory';
import { loginHref, readWorkspaceRoute, workspaceHref } from '../../utils/workspaceRoute';
import { externalOriginalUrl } from '../../utils/evidenceDisplay';

test('createMemoryApi always returns API-backed HttpMemoryApi with zero client mock fallback', () => {
  const api = createMemoryApi({ baseUrl: '/api/v1' });
  assert.ok(api instanceof HttpMemoryApi);
});

test('citation links round-trip through sign-in and use an explicit workspace on the API', async () => {
  const route = { page: 'documents' as const, workspace: 'org-a', document: 'procedure 4', passage: '72' };
  const href = '/workspaces/org-a/documents/procedure%204?passage=72';
  assert.equal(workspaceHref(route), href);
  assert.deepEqual(readWorkspaceRoute(href), route);
  assert.deepEqual(readWorkspaceRoute(loginHref(route)), route);
  assert.equal(workspaceHref({ ...route, passage: undefined }), '/workspaces/org-a/documents/procedure%204');
  assert.equal(externalOriginalUrl('javascript:alert(1)'), undefined);
  assert.equal(externalOriginalUrl('https://example.test/report.pdf#top', 2), 'https://example.test/report.pdf#page=2');

  const controller = new AbortController();
  const api = createMemoryApi({ baseUrl: '/api/v1', fetchFn: async (input, init) => {
    assert.equal(input, '/api/v1/sources/procedure%204/passages/72?organizationId=org-a');
    assert.equal(init?.signal, controller.signal);
    assert.equal(init?.credentials, 'include');
    return Response.json({ passage: { sourceChunkId: 72 } });
  } });
  assert.equal((await api.getPassage('procedure 4', '72', 'org-a', controller.signal)).passage.sourceChunkId, 72);
});

test('ApiClient passes credentials=include, Origin/CSRF headers in memory, and normalizes failures', async () => {
  const seenRequests: Array<{ url: string; init?: RequestInit }> = [];

  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    seenRequests.push({ url, init });
    return new Response(
      JSON.stringify({ id: 'INS-001', status: 'reviewed', evidenceClassification: 'analyst_synthesis' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const client = new ApiClient({ baseUrl: '/api/v1', fetchFn: mockFetch });
  client.setCsrfToken('csrf-in-memory-token');

  const updated = await client.requestJson<{ status: string }>('/insights/INS-001', {
    method: 'PATCH',
    body: { status: 'reviewed' },
  });
  assert.equal(updated.status, 'reviewed');
  assert.equal(seenRequests[0].init?.credentials, 'include');
  const headers = (seenRequests[0].init?.headers ?? {}) as Record<string, string>;
  assert.equal(headers['X-CSRF-Token'], 'csrf-in-memory-token');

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
    () => clientNetwork.requestJson('/sources'),
    (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 0);
      assert.equal(err.isNetworkError, true);
      assert.match(err.message, /Network error while contacting \/api\/v1\/sources/);
      return true;
    }
  );
});

test('HttpMemoryApi scopes search and preserves passage locators', async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const passage = {
    id: 'chunk-8',
    sourceId: 'SRC-004',
    sourceChunkId: 8,
    documentTitle: 'Shift handover checklist',
    documentCode: 'OPS-01',
    pageNumber: 2,
    pdfPage: 2,
    excerpt: 'Sign the dispatch log.',
    capturedAt: '2026-11-30T12:00:00Z',
  };
  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    calls.push({ url, init });
    if (url.endsWith('/memory/search')) {
      return Response.json({ passages: [passage] });
    }
    if (url.startsWith('/api/v1/sources/upload?')) {
      return Response.json({ id: 'uploaded-note', status: 'completed', hasOriginal: true }, { status: 201 });
    }
    throw new Error(`Unexpected request to ${url}`);
  };

  const client = new ApiClient({ baseUrl: '/api/v1', fetchFn: mockFetch });
  client.setCsrfToken('csrf-token');
  const api = new HttpMemoryApi(client);
  const payload = { organizationId: 'org-operations', question: 'dispatch log', sourceIds: ['SRC-004'] };
  const controller = new AbortController();

  const results = await api.searchEvidence(payload, controller.signal);
  assert.deepEqual(results, { passages: [passage] });
  assert.equal(calls[0].url, '/api/v1/memory/search');
  assert.equal(calls[0].init?.method, 'POST');
  assert.equal(calls[0].init?.signal, controller.signal);
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), payload);

  const file = new File(['hello'], 'note.txt', { type: 'text/plain' });
  const uploaded = await api.uploadSource({
    file,
    department: 'Operations',
    organizationId: 'org-operations',
  });
  assert.equal(uploaded.id, 'uploaded-note');
  assert.equal(uploaded.hasOriginal, true);
  const uploadHeaders = (calls[1].init?.headers ?? {}) as Record<string, string>;
  assert.equal(uploadHeaders['Content-Type'], undefined);
  const uploadBody = calls[1].init?.body;
  assert.ok(uploadBody instanceof FormData);
  assert.equal(calls[1].url, '/api/v1/sources/upload?organizationId=org-operations');
  assert.equal(uploadBody.get('department'), 'Operations');
  const uploadedFile = uploadBody.get('file');
  assert.ok(uploadedFile instanceof File);
  assert.equal(uploadedFile.name, 'note.txt');
  assert.equal(api.getSourceDownloadUrl('uploaded-note', 'org-operations'), '/api/v1/sources/uploaded-note/original?organizationId=org-operations');
});

test('Ask Memory record citations survive sign-in and preview sends only the chosen keys', async () => {
  const decision = '/workspaces/org-a/decisions/d%201?version=v%2F1&field=expected_outcome';
  const incident = '/workspaces/org-a/incidents/i1?field=description';
  for (const href of [decision, incident, '/workspaces/org-a/ask']) {
    const route = readWorkspaceRoute(href);
    assert.equal(workspaceHref(route), href);
    assert.deepEqual(readWorkspaceRoute(loginHref(route)), route);
  }

  const client = new ApiClient({ baseUrl: '/api/v1', fetchFn: async (input, init) => {
    assert.equal(input, '/api/v1/workspaces/org-a/memory/ask/preview');
    assert.equal(init?.method, 'POST');
    assert.equal(new Headers(init?.headers).get('x-csrf-token'), 'test-csrf');
    assert.deepEqual(JSON.parse(String(init?.body)), {
      question: 'Why was this policy approved?',
      evidence: [{ kind: 'decision', versionId: 'v/1', field: 'expected_outcome' }],
    });
    return Response.json({ requestId: 'test-preview' });
  } });
  client.setCsrfToken('test-csrf');
  const api = new HttpMemoryApi(client);
  const preview = await api.askPreview('org-a', 'Why was this policy approved?', [
    { kind: 'decision', versionId: 'v/1', field: 'expected_outcome' },
  ]);
  assert.equal(preview.requestId, 'test-preview');
});

test('HttpMemoryApi exports decision audit packets in Markdown and JSON with credentials', async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    requests.push({ url, init });
    return new Response('# Audit Packet', {
      status: 200,
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': "attachment; filename*=UTF-8''seal-review-audit-packet.md",
      },
    });
  };
  const api = new HttpMemoryApi(new ApiClient({ baseUrl: '/api/v1', fetchFn: mockFetch }));
  assert.equal(
    api.getDecisionAuditPacketUrl('org-a', 'dec 1', 'json'),
    '/api/v1/workspaces/org-a/decisions/dec%201/audit-packet?format=json'
  );
  const result = await api.downloadDecisionAuditPacket('org-a', 'dec 1', 'markdown');
  assert.equal(requests[0].url, '/api/v1/workspaces/org-a/decisions/dec%201/audit-packet?format=markdown');
  assert.equal(requests[0].init?.credentials, 'include');
  assert.equal(result.filename, 'seal-review-audit-packet.md');
  assert.equal(await result.blob.text(), '# Audit Packet');
});
