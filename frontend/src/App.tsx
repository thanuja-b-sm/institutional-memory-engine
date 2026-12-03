import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { AuthUser, EvidenceReference, UploadSourceInput } from './types/memory';
import { useAuth } from './context/AuthContext';
import { WorkspaceHeader } from './components/layout/WorkspaceHeader';
import { EvidenceModal } from './components/common/EvidenceModal';
import { CasePage } from './pages/CasePage';
import { LoginPage } from './pages/LoginPage';
import { SettingsPage } from './pages/SettingsPage';
import { SourcesPage } from './pages/SourcesPage';
import { TimelinePage } from './pages/TimelinePage';
import { useWorkspaceRoute, workspaceHref, type WorkspaceRoute } from './utils/workspaceRoute';
import { useRequest } from './services/useRequest';
import type { MemoryApi } from './services/api/MemoryApi';

const ConnectionsPage = lazy(() => import('./pages/ConnectionsPage'));

export default function App() {
  const auth = useAuth();
  const route = useWorkspaceRoute();
  if (auth.configError || auth.status === 'connection_error') {
    return <Message error retry={auth.configError ? undefined : () => void auth.refreshSession()}>
      Couldn’t connect to the app.
    </Message>;
  }
  if (auth.status === 'loading') return <Message>Signing you in…</Message>;
  if (auth.status === 'unauthenticated' || !auth.user) {
    return <LoginPage initialError={auth.authError} onLogin={auth.login} />;
  }

  const organizationId = route.workspace ?? auth.user.memberships[0]?.organizationId;
  if (!organizationId || !auth.user.memberships.some((item) => item.organizationId === organizationId)) {
    return <Message error>
      You don’t have access to this workspace.
      <a href={workspaceHref({ page: 'case' })} className="mt-3 block text-[#A9C1FF] underline">Return to my workspace</a>
    </Message>;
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
  }, [route.page, route.finding, route.record]);

  if (failed) return <Message error retry={retry}>Couldn’t load the workspace.</Message>;
  if (!data) return <Message>Loading the workspace…</Message>;
  const { organization, organizations, insights, sources } = data;
  const role = user.memberships.find((member) => member.organizationId === organizationId)?.role;
  const canEdit = role === 'owner' || role === 'admin' || role === 'member';
  const openConnections = (record: string) => {
    window.location.hash = workspaceHref({ page: 'connections', workspace: organizationId, record });
  };

  const onUpload = async (input: UploadSourceInput) => {
    const source = await memoryApi.uploadSource({ ...input, organizationId });
    update((current) => current.sources.some(({ id }) => id === source.id)
      ? current
      : { ...current, sources: [source, ...current.sources] });
    return source;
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
      update((current) => ({ ...current, insights: current.insights.map((item) => item.id === id ? updated : item) }));
    } catch {
      setActionError('Couldn’t update the review. Please try again.');
    } finally {
      setReviewing(false);
    }
  };

  return (
    <div className="flex h-dvh min-w-0 flex-col overflow-hidden">
      <WorkspaceHeader route={route} organizations={organizations} activeOrg={organization} name={user.fullName} onLogout={() => void auth.logout()} />
      {actionError && <p role="alert" className="px-5 pt-3 text-sm text-[#F28289]">{actionError}</p>}
      <main ref={main} className="min-h-0 flex-1 overflow-y-auto">
        {route.page === 'case' && (
          <CasePage organization={organization} findings={insights} sources={sources}
            selectedId={route.finding} canReview={canEdit} reviewing={reviewing}
            onReview={(id) => void reviewFinding(id)} onOpenEvidence={setEvidence}
          />
        )}
        {route.page === 'timeline' && (
          <WorkspaceTimeline api={memoryApi} organizationId={organizationId} sources={sources} onOpenEvidence={setEvidence} />
        )}
        {route.page === 'documents' && (
          <SourcesPage activeOrg={organization} isUploadAvailable={canEdit} sourceApi={memoryApi}
            sources={sources} onUploadSource={onUpload} onInspectEntityInGraph={openConnections}
          />
        )}
        {route.page === 'connections' && (
          <Suspense fallback={<Message>Loading connections…</Message>}>
            <ConnectionsPage organizationId={organizationId} record={route.record} api={memoryApi} onOpenEvidence={setEvidence} />
          </Suspense>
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
  if (failed) return <Message error retry={retry}>Couldn’t load the timeline.</Message>;
  if (!data) return <Message>Loading the timeline…</Message>;
  return <TimelinePage workspace={organizationId} events={data} sources={sources} onOpenEvidence={onOpenEvidence} />;
}

function Message({ children, error, retry }: {
  children: React.ReactNode;
  error?: boolean;
  retry?: () => void;
}) {
  return <div className="mx-auto max-w-4xl px-5 py-10 text-[#BCC8D8]" role={error ? 'alert' : 'status'}>
    {children}
    {retry && <button type="button" onClick={retry} className="mt-3 block text-[#A9C1FF] underline">Try again</button>}
  </div>;
}
