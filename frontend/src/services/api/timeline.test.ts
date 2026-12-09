import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryApi } from './memoryApiFactory';
import { readWorkspaceRoute, workspaceHref } from '../../utils/workspaceRoute';
import {
  computeBarGeometry,
  formatDateWithPrecision,
  getPeriodBounds,
  groupEntriesByWorkstream,
  shiftPeriod,
} from '../../pages/timelineModel';
import type { TimelineEntry } from '../../types/timeline';

test('timeline route round-trips cleanly within workspace navigation', () => {
  const route = { page: 'timeline' as const, workspace: 'org-tea' };
  const href = '/workspaces/org-tea/timeline';
  assert.equal(workspaceHref(route), href);
  assert.deepEqual(readWorkspaceRoute(href), route);
});

test('HttpMemoryApi sends timeline filters, initiatives, assignments, dependencies, reviews, and AI extraction', async () => {
  const calls: Array<{ url: string; method?: string; body?: unknown }> = [];
  const api = createMemoryApi({
    baseUrl: '/api/v1',
    fetchFn: async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return Response.json({
        overview: {
          upcoming: 0,
          inProgress: 0,
          overdue: 0,
          atRisk: 0,
          completed: 0,
          pendingReview: 0,
          historicalEvents: 0,
          totalInitiatives: 0,
        },
        patterns: [],
        entries: [],
        initiatives: [],
        dependencies: [],
        members: [],
        totalEntries: 0,
        truncated: false,
      });
    },
  });

  const controller = new AbortController();
  await api.getTimelineFeed(
    'org-tea',
    {
      side: 'execution',
      summaryFilter: 'overdue',
      initiativeId: 'init-1',
      q: 'humidity',
    },
    controller.signal,
  );
  assert.equal(
    calls[0].url,
    '/api/v1/workspaces/org-tea/timeline?side=execution&summaryFilter=overdue&initiativeId=init-1&q=humidity',
  );

  await api.createInitiative('org-tea', { title: 'Warehouse Improvement', priority: 'high' });
  assert.equal(calls[1].url, '/api/v1/workspaces/org-tea/timeline/initiatives');
  assert.equal(calls[1].method, 'POST');

  await api.createTimelineItem('org-tea', { title: 'Inspect dehumidifier', itemKind: 'activity' });
  assert.equal(calls[2].url, '/api/v1/workspaces/org-tea/timeline/items');

  await api.reviewTimelineSuggestion('org-tea', 'tli-1', { decision: 'approve', note: 'Verified' });
  assert.equal(calls[3].url, '/api/v1/workspaces/org-tea/timeline/items/tli-1/review');

  await api.replaceTimelineAssignment('org-tea', 'tli-1', { role: 'accountable_owner', assigneeUserId: 'usr-1' });
  assert.equal(calls[4].url, '/api/v1/workspaces/org-tea/timeline/items/tli-1/assignments');

  await api.addTimelineDependency('org-tea', 'tli-1', { targetItemId: 'tli-2', dependencyType: 'depends_on' });
  assert.equal(calls[5].url, '/api/v1/workspaces/org-tea/timeline/items/tli-1/dependencies');

  await api.extractTimelineSuggestions('org-tea', { sourceId: 'src-1' });
  assert.equal(calls[6].url, '/api/v1/workspaces/org-tea/timeline/extract');
  assert.deepEqual(calls[6].body, { sourceId: 'src-1' });
});

test('timelineModel formats partial dates honestly and computes deterministic bar geometry', () => {
  assert.equal(formatDateWithPrecision('2025-02-01T00:00:00Z', 'month'), 'Feb 2025');
  assert.equal(formatDateWithPrecision('2025-04-01T00:00:00Z', 'quarter', 'Q2 2025'), 'Q2 2025');
  assert.equal(formatDateWithPrecision('2024-01-01T00:00:00Z', 'year'), '2024');
  assert.equal(formatDateWithPrecision(null, 'unknown'), 'Unscheduled');

  const anchor = new Date(Date.UTC(2026, 0, 15));
  const qBounds = getPeriodBounds('quarter', anchor);
  assert.equal(qBounds.title, 'Q1 2026');
  assert.equal(qBounds.buckets.length, 3);
  const nextQ = getPeriodBounds('quarter', shiftPeriod('quarter', anchor, 1));
  assert.equal(nextQ.title, 'Q2 2026');

  const activity: TimelineEntry = {
    id: 'tli-1',
    side: 'execution',
    entryKind: 'activity',
    title: 'Inspect dehumidifier',
    description: '',
    status: 'in_progress',
    reviewState: 'approved',
    origin: 'human',
    plannedStart: '2026-01-10T00:00:00Z',
    plannedEnd: '2026-02-10T00:00:00Z',
    displayStart: '2026-01-10T00:00:00Z',
    displayEnd: '2026-02-10T00:00:00Z',
    datePrecision: 'exact',
    isOverdue: false,
    workstream: 'Quality',
    assignments: [],
    dependencies: [],
    evidenceRefs: [],
    history: [],
  };
  const bar = computeBarGeometry(activity, qBounds.start, qBounds.end);
  assert.equal(bar.inWindow, true);
  assert.equal(bar.isPoint, false);
  assert.ok(bar.widthPct > 20 && bar.leftPct > 5);

  const milestone: TimelineEntry = {
    ...activity,
    id: 'tli-2',
    entryKind: 'milestone',
    displayStart: '2026-02-15T00:00:00Z',
    displayEnd: '2026-02-15T00:00:00Z',
    workstream: 'Quality',
  };
  const mGeom = computeBarGeometry(milestone, qBounds.start, qBounds.end);
  assert.equal(mGeom.isPoint, true);

  const historyIncident: TimelineEntry = {
    ...milestone,
    id: 'hist-inc:1',
    side: 'history',
    entryKind: 'incident',
    workstream: 'Historical Incidents',
  };
  const lanes = groupEntriesByWorkstream([historyIncident, activity, milestone]);
  assert.deepEqual(
    lanes.map((l) => `${l.side}:${l.label}`),
    ['execution:Quality', 'history:Historical Incidents'],
  );
});
