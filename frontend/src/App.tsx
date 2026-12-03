import { RouteLink } from './components/common/RouteLink';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthUser, DocumentUpdate, EvidenceReference, FindingWrite, MemoryInsight, UploadSourceInput } from './types/memory';
import { useAuth } from './context/AuthContext';
import { WorkspaceHeader } from './components/layout/WorkspaceHeader';
import { EvidenceModal } from './components/common/EvidenceModal';
import { OverviewPage } from './pages/OverviewPage';
import { ComparePage } from './pages/ComparePage';
import { PageState } from './components/common/PageHeading';
import { LoginPage } from './pages/LoginPage';
import { SettingsPage } from './pages/SettingsPage';
import { SourcesPage } from './pages/SourcesPage';
import { TimelinePage } from './pages/TimelinePage';
import ConnectionsPage from './pages/ConnectionsPage';
import { loginHref, navigate, readWorkspaceRoute, useWorkspaceLocation, workspaceHref, type WorkspaceRoute } from './utils/workspaceRoute';
import { useRequest } from './services/useRequest';
import type { MemoryApi } from './services/api/MemoryApi';
export default function App() {
  const auth = useAuth();
  const href = useWorkspaceLocation();
  const route = readWorkspaceRoute(href);
  const organizationId = route.workspace ?? auth.user?.memberships[0]?.organizationId;
  const canonical = auth.status === 'unauthenticated'
    ? loginHref(route)
    : auth.status === 'authenticated' && organizationId ? workspaceHref({ ...route, workspace: organizationId }) : href;
  useEffect(() => {
    if (href !== canonical) navigate(canonical, true);
  }, [canonical, href]);
  if (auth.configError || auth.status === 'connection_error') {
    return <PageState error retry={auth.configError ? undefined : () => void auth.refreshSession()}>
      Couldn’t connect to the app.
    </PageState>;
  }
  if (auth.status === 'loading') return <PageState>Signing you in…</PageState>;
  if (auth.status === 'unauthenticated' || !auth.user) {
    return <LoginPage initialError={auth.authError} onLogin={auth.login} />;
  }

  if (!organizationId || !auth.user.memberships.some((item) => item.organizationId === organizationId)) {
    return <PageState error>
      You don’t have access to this workspace.
      <RouteLink href={workspaceHref({ page: 'overview' })} className="mt-3 block text-link underline">Return to my workspace</RouteLink>
    </PageState>;
  }

  return <Workspace key={organizationId} organizationId={organizationId} route={route} auth={auth} user={auth.user} />;
}

function Workspace({ organizationId, route, auth, user }: {
  organizationId: string;
  route: WorkspaceRoute;
  auth: ReturnType<typeof useAuth>;
  user: AuthUser;
}) {
  const { memoryApi } = auth;
  const load = useCallback((signal: AbortSignal) => memoryApi.getWorkspace(organizationId, signal), [memoryApi, organizationId]);
  const { data, failed, retry, update } = useRequest(load);
  const [evidence, setEvidence] = useState<EvidenceReference>();
  const [reviewing, setReviewing] = useState(false);
  const [actionError, setActionError] = useState('');
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    main.current?.scrollTo(0, 0);
    setEvidence(undefined);
  }, [route.page, route.finding]);

  if (failed) return <PageState error retry={retry}>Couldn’t load the workspace.</PageState>;
  if (!data) return <PageState>Loading the workspace…</PageState>;
  const { organization, organizations, insights, sources } = data;
  const role = user.memberships.find((member) => member.organizationId === organizationId)?.role;
  const canEdit = role === 'owner' || role === 'admin' || role === 'member';
  const canCreateWorkspace = user.memberships.some(({ role }) => role === 'owner' || role === 'admin');
  const createWorkspace = async (name: string) => {
    const workspace = await memoryApi.createWorkspace(name);
    if (await auth.refreshSession()) {
      navigate(workspaceHref({ page: 'overview', workspace: workspace.id }));
    }
  };

  const onUpload = async (input: UploadSourceInput) => {
    const source = await memoryApi.uploadSource({ ...input, organizationId });
    update((current) => current.sources.some(({ id }) => id === source.id)
      ? current
      : { ...current, sources: [source, ...current.sources] });
    return source;
  };

  const changeDocument = async (id: string, changes: DocumentUpdate) => {
    const document = changes.archived
      ? await memoryApi.archiveDocument(organizationId, id)
      : await memoryApi.updateDocument(organizationId, id, changes);
    update((current) => ({ ...current, sources: current.sources.map((item) => item.id === id ? document : item) }));
  };

  const updateFinding = (finding: MemoryInsight) => update((current) => ({
    ...current,
    insights: current.insights.some(({ id }) => id === finding.id)
      ? current.insights.map((item) => item.id === finding.id ? finding : item)
      : [finding, ...current.insights],
  }));

  const saveFinding = async (input: FindingWrite, id?: string) => {
    const finding = await memoryApi.writeFinding(organizationId, input, id);
    updateFinding(finding);
    navigate(workspaceHref({ page: 'overview', workspace: organizationId, finding: finding.id }));
  };

  const changeFindingArchive = async (id: string, archived: boolean) => {
    updateFinding(await memoryApi.setFindingArchived(organizationId, id, archived));
  };

  const reviewFinding = async (id: string) => {
    const finding = insights.find((item) => item.id === id);
    if (!finding || reviewing) return;
    setReviewing(true);
    setActionError('');
    try {
      const updated = await memoryApi.updateInsightStatus(id, {
        status: finding.status === 'reviewed' ? 'open' : 'reviewed',
        organizationId,
      });
      updateFinding(updated);
    } catch {
      setActionError('Couldn’t update the review. Please try again.');
    } finally {
      setReviewing(false);
    }
  };

  return (
    <div className="flex h-dvh min-w-0 flex-col overflow-hidden">
      <WorkspaceHeader route={route} organizations={organizations} activeOrg={organization} name={user.fullName} onLogout={() => void auth.logout()}
        onCreateWorkspace={canCreateWorkspace ? createWorkspace : undefined} />
      {actionError && <p role="alert" className="px-5 pt-3 text-sm text-feedback">{actionError}</p>}
      <main ref={main} className="min-h-0 flex-1 overflow-y-auto">
        {route.page === 'overview' && (
          <OverviewPage organization={organization} findings={insights} sources={sources}
            selectedId={route.finding} canReview={canEdit} reviewing={reviewing}
            onReview={(id) => void reviewFinding(id)} onOpenEvidence={setEvidence}
            onSaveFinding={canEdit ? saveFinding : undefined} onArchiveFinding={canEdit ? changeFindingArchive : undefined}
          />
        )}
        {route.page === 'timeline' && (
          <WorkspaceTimeline api={memoryApi} organizationId={organizationId} sources={sources} onOpenEvidence={setEvidence} />
        )}
        {route.page === 'documents' && (
          <SourcesPage activeOrg={organization} isUploadAvailable={canEdit} sourceApi={memoryApi}
            sources={sources} selectedId={route.document} onUploadSource={onUpload}
            onChangeDocument={canEdit ? changeDocument : undefined}
          />
        )}
        {route.page === 'connections' && (
          <ConnectionsPage organizationId={organizationId} record={route.record} api={memoryApi} onOpenEvidence={setEvidence} />
        )}
        {route.page === 'compare' && (
          <ComparePage key={route.document ?? route.finding ?? ''} documentId={route.document} workspace={organizationId} sources={sources} api={memoryApi}
            finding={insights.find(({ id }) => id === route.finding)} onOpenEvidence={setEvidence}
            onSaveFinding={canEdit ? saveFinding : undefined} />
        )}
        {route.page === 'account' && (
          <SettingsPage onListSessions={auth.listSessions}
            onRevokeSession={async (id) => { await auth.revokeSession(id); }}
            onLogoutAll={async () => { await auth.logoutAll(); }}
          />
        )}
      </main>
      {evidence && <EvidenceModal evidence={evidence} source={sources.find(({ id }) => id === evidence.sourceId)} onClose={() => setEvidence(undefined)} />}
    </div>
  );
}

function WorkspaceTimeline({ api, organizationId, sources, onOpenEvidence }: {
  api: MemoryApi;
  organizationId: string;
  sources: React.ComponentProps<typeof TimelinePage>['sources'];
  onOpenEvidence: (reference: EvidenceReference) => void;
}) {
  const load = useCallback((signal: AbortSignal) => api.getTimeline({ organizationId }, signal), [api, organizationId]);
  const { data, failed, retry } = useRequest(load);
  if (failed) return <PageState error retry={retry}>Couldn’t load the timeline.</PageState>;
  if (!data) return <PageState>Loading the timeline…</PageState>;
  return <TimelinePage workspace={organizationId} events={data} sources={sources} onOpenEvidence={onOpenEvidence} />;
}
