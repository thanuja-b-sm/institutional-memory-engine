import { RouteLink } from './components/common/RouteLink';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthUser, DocumentUpdate, EvidenceReference, FindingWrite, MemoryInsight, NoteSourceInput, UploadSourceInput, Source } from './types/memory';
import { useAuth } from './context/AuthContext';
import { WorkspaceHeader } from './components/layout/WorkspaceHeader';
import { EvidenceModal } from './components/common/EvidenceModal';
import { OverviewPage } from './pages/OverviewPage';
import { SearchPage } from './pages/SearchPage';
import { PageState } from './components/common/PageHeading';
import { LoginPage } from './pages/LoginPage';
import { WorkspaceSettingsPage } from './pages/WorkspaceSettingsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SourcesPage } from './pages/SourcesPage';
import { loginHref, navigate, readWorkspaceRoute, useWorkspaceLocation, workspaceHref, type WorkspaceRoute } from './utils/workspaceRoute';
import { useRequest } from './services/useRequest';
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

  if (auth.user.memberships.length === 0) {
    return <PageState>
      You don’t have access to any workspaces. Ask a workspace owner to add your account.
      <button className="action mt-4" onClick={() => void auth.refreshSession()}>Refresh access</button>
      <button className="action mt-4" onClick={() => void auth.logout()}>Sign out</button>
    </PageState>;
  }

  if (!organizationId || !auth.user.memberships.some((item) => item.organizationId === organizationId)) {
    return <PageState error>
      You don’t have access to this workspace.
      <button className="action mt-4" onClick={() => void auth.refreshSession()}>Refresh access</button>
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
  }, [route.page, route.finding, route.document, Boolean(route.intake)]);

  if (failed) return <PageState error retry={() => void auth.refreshSession().then(retry)}>Couldn’t load the workspace.</PageState>;
  if (!data) return <PageState>Loading the workspace…</PageState>;
  const { organization, organizations, insights, sources } = data;
  const role = user.memberships.find((member) => member.organizationId === organizationId)?.role;
  const canManage = role === 'owner' || role === 'admin';
  const canEdit = role === 'owner' || role === 'admin' || role === 'member';
  const canCreateWorkspace = user.memberships.some(({ role }) => role === 'owner' || role === 'admin');
  const createWorkspace = async (name: string) => {
    const workspace = await memoryApi.createWorkspace(name);
    if (await auth.refreshSession()) {
      navigate(workspaceHref({ page: 'overview', workspace: workspace.id }));
    }
  };

  const rememberSource = <T extends Source,>(source: T) => {
    update((current) => current.sources.some(({ id }) => id === source.id)
      ? { ...current, sources: current.sources.map((item) => item.id === source.id ? source : item) }
      : { ...current, sources: [source, ...current.sources] });
    return source;
  };

  const onUpload = async (input: UploadSourceInput) => rememberSource(
    await memoryApi.uploadSource({ ...input, organizationId }),
  );
  const onNote = async (input: NoteSourceInput) => rememberSource(
    await memoryApi.createNote({ ...input, organizationId }),
  );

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
        canManage={canManage} onCreateWorkspace={canCreateWorkspace ? createWorkspace : undefined} />
      {actionError && <p role="alert" className="px-5 pt-3 text-sm text-feedback">{actionError}</p>}
      <main ref={main} className="min-h-0 flex-1 overflow-y-auto">
        {route.page === 'overview' && (
          <OverviewPage organization={organization} findings={insights} sources={sources}
            selectedId={route.finding} canReview={canEdit} reviewing={reviewing}
            onReview={(id) => void reviewFinding(id)} onOpenEvidence={setEvidence}
            onSaveFinding={canEdit ? saveFinding : undefined} onArchiveFinding={canEdit ? changeFindingArchive : undefined}
          />
        )}
        {route.page === 'documents' && (
          <SourcesPage activeOrg={organization} isUploadAvailable={canEdit} sourceApi={memoryApi}
            sources={sources} selectedId={route.document} intake={route.intake} onUploadSource={onUpload} onCreateNote={onNote}
            onChangeDocument={canEdit ? changeDocument : undefined}
          />
        )}
        {route.page === 'search' && (
          <SearchPage key={route.document ?? route.finding ?? ''} documentId={route.document} workspace={organizationId} sources={sources} api={memoryApi}
            finding={insights.find(({ id }) => id === route.finding)} onOpenEvidence={setEvidence}
            onSaveFinding={canEdit ? saveFinding : undefined} />
        )}
        {route.page === 'settings' && (canManage ? (
          <WorkspaceSettingsPage organization={organization} api={memoryApi}
            onRename={(updated) => update((current) => ({
              ...current, organization: updated,
              organizations: current.organizations.map((item) => item.id === updated.id ? updated : item),
            }))} />
        ) : <PageState error>Only workspace owners and admins can manage this workspace.</PageState>)}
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
