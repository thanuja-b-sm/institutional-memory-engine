import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiClient, ApiError, FetchLike } from './apiClient';
import { HttpMemoryApi } from './httpMemoryApi';
import { createMemoryApi } from './memoryApiFactory';

test('createMemoryApi always returns API-backed HttpMemoryApi with zero client mock fallback', () => {
  const api = createMemoryApi({ baseUrl: '/api/v1' });
  assert.ok(api instanceof HttpMemoryApi);
  assert.equal(api.capabilities.uploadSource, true);
  assert.equal(api.capabilities.askMemory, false);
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

test('HttpMemoryApi routes requests to /api/v1 endpoints and preserves provenance fields', async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];

  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    calls.push({ url, init });

    if (url.endsWith('/sources')) {
      return new Response(
        JSON.stringify([
          {
            id: 'SRC-004',
            code: 'CAIB-V1',
            filename: 'CAIBreportv1.pdf',
            title: 'Columbia Accident Investigation Board Report, Volume I',
            fileType: 'PDF',
            fileSizeKb: 8036,
            department: 'External Investigation',
            uploadedBy: 'Official NASA Primary Archive',
            uploadedAt: '2003-08-26T12:00:00Z',
            status: 'completed',
            extractionSummary: 'Verified official CAIB report',
            sourceUrl: 'https://www.nasa.gov/wp-content/uploads/static/history/columbia/reports/CAIBreportv1.pdf',
            publisher: 'Columbia Accident Investigation Board / NASA',
            publicationDate: '2003-08-26',
            checksumSha256: '2f1aca1' + '0'.repeat(57),
            retrievedAt: '2026-11-30T12:00:00Z',
            pageCount: 248,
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
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.endsWith('/sources/upload')) {
      return new Response(
        JSON.stringify({ id: 'uploaded-note', status: 'completed', hasOriginal: true }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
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

  await api.getEntityNeighborhood('ENT-FIND-CAIB-5-1');
  assert.equal(calls[1].url, '/api/v1/graph/ENT-FIND-CAIB-5-1/neighborhood');

  const sources = await api.getSources();
  assert.equal(sources.length, 1);
  assert.equal(sources[0].chunks?.[0].pageNumber, 100);
  assert.ok(sources[0].sourceUrl?.endsWith('CAIBreportv1.pdf'));

  const file = new File(['hello'], 'note.txt', { type: 'text/plain' });
  const uploaded = await api.uploadSource({
    file,
    department: 'Safety Oversight',
    organizationId: 'demo-org',
  });
  assert.equal(uploaded.id, 'uploaded-note');
  assert.equal(uploaded.hasOriginal, true);
  const uploadHeaders = (calls[3].init?.headers ?? {}) as Record<string, string>;
  assert.equal(uploadHeaders['Content-Type'], undefined);
  const uploadBody = calls[3].init?.body;
  assert.ok(uploadBody instanceof FormData);
  assert.equal(uploadBody.get('organizationId'), 'demo-org');
  assert.equal(uploadBody.get('department'), 'Safety Oversight');
  const uploadedFile = uploadBody.get('file');
  assert.ok(uploadedFile instanceof File);
  assert.equal(uploadedFile.name, 'note.txt');
  assert.equal(api.getSourceDownloadUrl('uploaded-note', 'demo-org'), '/api/v1/sources/uploaded-note/original?organizationId=demo-org');
});
