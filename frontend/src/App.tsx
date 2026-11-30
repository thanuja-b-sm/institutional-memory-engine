import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import {
  AppNotification,
  AskMemoryRequest,
  AskMemoryResponse,
  ChatConversation,
  Entity,
  EvidenceReference,
  MemoryInsight,
  NavPage,
  Organization,
  OrganizationalEvent,
  OverviewStats,
  Relationship,
  Source,
  UploadSourceInput,
} from './types/memory';
import {
  useAuth,
} from './context/AuthContext';
import { LoginPage } from './pages/LoginPage';
import { Sidebar } from './components/layout/Sidebar';
import { TopHeader } from './components/layout/TopHeader';
import { EvidenceModal } from './components/common/EvidenceModal';
import { OverviewPage } from './pages/OverviewPage';
import { KnowledgeGraphPage } from './pages/KnowledgeGraphPage';
import { AskMemoryPage } from './pages/AskMemoryPage';
import { TimelinePage } from './pages/TimelinePage';
import { InsightsPage } from './pages/InsightsPage';
import { SourcesPage } from './pages/SourcesPage';
import { SettingsPage } from './pages/SettingsPage';

const PLACEHOLDER_ORGANIZATION: Organization = {
  id: 'loading',
  name: 'Institutional Memory Workspace',
  subtitle: 'Connecting to data provider',
  isDemo: false,
  region: 'Loading',
};

export default function App() {
  const {
    status: authStatus,
    user: currentUser,
    authError,
    configError,
    dataMode,
    memoryApi,
    login,
    logout,
    logoutAll,
    listSessions,
    revokeSession,
    refreshSession,
  } = useAuth();
  const capabilities = memoryApi?.capabilities ?? {
    askMemory: false,
    uploadSource: false,
    reprocessSource: false,
    resetDemoState: false,
  };

  const [activePage, setActivePage] = useState<NavPage>('overview');
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [activeOrg, setActiveOrg] = useState<Organization>(PLACEHOLDER_ORGANIZATION);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [entities, setEntities] = useState<Entity[]>([]);
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [events, setEvents] = useState<OrganizationalEvent[]>([]);
  const [insights, setInsights] = useState<MemoryInsight[]>([]);
  const [overviewStats, setOverviewStats] = useState<OverviewStats | null>(null);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string>('');
  const [pendingAskQuestion, setPendingAskQuestion] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [modalEvidence, setModalEvidence] = useState<{
    ref: EvidenceReference | null;
    source?: Source | null;
  }>({ ref: null, source: null });

  const loadWorkspace = useCallback(
    async (organizationId?: string, preserveSelection = false) => {
      if (!memoryApi) return;
      setIsLoading(true);
      setLoadError(null);
      setActionError(null);

      try {
        const overview = await memoryApi.getOverview(organizationId);
        setOrganizations(overview.organizations);
        setActiveOrg(overview.organization);
        setEntities(overview.entities);
        setRelationships(overview.relationships);
        setSources(overview.sources);
        setEvents(overview.events);
        setInsights(overview.insights);
        setOverviewStats(overview.stats ?? null);
        setConversations(overview.conversations);
        setNotifications(overview.notifications);
        setActiveConversationId((prev) =>
          overview.conversations.some((c) => c.id === prev)
            ? prev
            : overview.conversations[0]?.id ?? ''
        );

        if (!preserveSelection) {
          if (overview.organization.isEmpty || overview.entities.length === 0) {
            setSelectedEntityId(null);
          } else {
            const defaultEntity =
              overview.entities.find((e) => e.id === 'D-014')?.id ??
              overview.entities[0]?.id ??
              null;
            setSelectedEntityId(defaultEntity);
          }
          setSelectedEdgeId(null);
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to load organizational memory workspace.';
        setLoadError(message);
      } finally {
        setIsLoading(false);
      }
    },
    [memoryApi]
  );

  useEffect(() => {
    if (authStatus !== 'authenticated') {
      return;
    }
    const defaultOrgId = currentUser?.memberships[0]?.organizationId;
    void loadWorkspace(defaultOrgId);
  }, [authStatus, currentUser, loadWorkspace]);

  // Poll source statuses while any ingested document is pending or processing
  const hasActiveIngestion = useMemo(
    () => sources.some((s) => s.status === 'pending' || s.status === 'processing'),
    [sources]
  );

  useEffect(() => {
    if (!memoryApi || !hasActiveIngestion || activeOrg.id === 'loading') return;

    let cancelled = false;
    const intervalId = window.setInterval(() => {
      void memoryApi
        .getSources(activeOrg.id)
        .then((latestSources) => {
          if (!cancelled) {
            setSources(latestSources);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setActionError(
              err instanceof Error ? err.message : 'Failed to refresh source status.'
            );
          }
        });
    }, 750);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [hasActiveIngestion, activeOrg.id, memoryApi]);

  const openInsightCount = useMemo(
    () => insights.filter((i) => i.status === 'open').length,
    [insights]
  );

  const selectedEntity = useMemo(
    () => entities.find((e) => e.id === selectedEntityId) ?? null,
    [entities, selectedEntityId]
  );

  const breadcrumbDetail = useMemo(() => {
    if (activePage === 'graph' && selectedEntity) {
      return `${selectedEntity.code} · ${selectedEntity.name}`;
    }
    if (activePage === 'ask') {
      const conv = conversations.find((c) => c.id === activeConversationId);
      return conv?.title ?? null;
    }
    return null;
  }, [activePage, selectedEntity, conversations, activeConversationId]);

  const handleSelectOrg = async (org: Organization) => {
    if (org.id === activeOrg.id) return;
    await loadWorkspace(org.id);
  };

  const handleInspectEntityInGraph = (entityId: string) => {
    if (activeOrg.isEmpty && organizations[0] && !organizations[0].isEmpty) {
      void loadWorkspace(organizations[0].id, true).then(() => {
        setSelectedEntityId(entityId);
        setSelectedEdgeId(null);
        setActivePage('graph');
      });
      return;
    }
    setSelectedEntityId(entityId);
    setSelectedEdgeId(null);
    setActivePage('graph');
  };

  const handleOpenEvidence = (ref: EvidenceReference, explicitSource?: Source) => {
    const matchedSource =
      explicitSource ?? sources.find((s) => s.id === ref.sourceId) ?? null;
    setModalEvidence({ ref, source: matchedSource });
  };

  const handleOpenAskWithQuestion = (question: string) => {
    setActivePage('ask');
    const targetConv = conversations[0];
    if (targetConv) {
      setActiveConversationId(targetConv.id);
      const firstMsg = targetConv.messages[0]?.content;
      if (firstMsg?.toLowerCase() !== question.toLowerCase()) {
        setPendingAskQuestion(question);
      }
      return;
    }
    setPendingAskQuestion(question);
  };

  const handleToggleInsightReviewed = async (insightId: string) => {
    if (!memoryApi) return;
    const target = insights.find((ins) => ins.id === insightId);
    if (!target) return;

    const nextStatus = target.status === 'reviewed' ? 'open' : 'reviewed';
    setActionError(null);

    try {
      const updated = await memoryApi.updateInsightStatus(insightId, {
        status: nextStatus,
        organizationId: activeOrg.id,
      });
      setInsights((prev) =>
        prev.map((ins) => (ins.id === insightId ? updated : ins))
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to update insight status.'
      );
    }
  };

  const handleUploadSource = async (input: UploadSourceInput): Promise<Source> => {
    if (!memoryApi) {
      throw new Error('Data provider is unavailable.');
    }
    setActionError(null);
    const created = await memoryApi.uploadSource({
      ...input,
      organizationId: input.organizationId ?? activeOrg.id,
    });
    setSources((prev) => [created, ...prev]);
    return created;
  };

  const handleRetrySource = async (sourceId: string): Promise<Source> => {
    setActionError(null);
    if (!memoryApi?.reprocessSource) {
      throw new Error(
        'Source reprocessing endpoint is not configured in HTTP API mode.'
      );
    }
    const updated = await memoryApi.reprocessSource(sourceId);
    setSources((prev) =>
      prev.map((s) => (s.id === sourceId ? updated : s))
    );
    return updated;
  };

  const handleAskMemory = async (
    request: AskMemoryRequest
  ): Promise<AskMemoryResponse> => {
    if (!memoryApi) {
      throw new Error('Data provider is unavailable.');
    }
    setActionError(null);
    return memoryApi.askMemory({
      ...request,
      organizationId: request.organizationId ?? activeOrg.id,
    });
  };

  const handleSelectNotification = (notif: AppNotification) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notif.id ? { ...n, read: true } : n))
    );
    if (notif.targetEntityId && notif.targetPage === 'graph') {
      handleInspectEntityInGraph(notif.targetEntityId);
    } else {
      setActivePage(notif.targetPage);
    }
  };

  const handleResetDemoState = async () => {
    if (memoryApi?.resetDemoState) {
      await memoryApi.resetDemoState();
    }
    await loadWorkspace(organizations[0]?.id);
  };

  const activeUserRole = useMemo(
    () =>
      currentUser?.memberships.find((m) => m.organizationId === activeOrg.id)
        ?.role ?? currentUser?.memberships[0]?.role,
    [currentUser, activeOrg.id]
  );

  if (configError || authStatus === 'connection_error') {
    return (
      <div className="min-h-screen w-screen bg-[#0D1117] text-[#E7ECF4] flex items-center justify-center p-6">
        <div
          role="alert"
          className="w-full max-w-lg rounded-xl bg-[#121821] border border-[#E55B64]/40 p-7 space-y-4"
        >
          <div className="flex items-center gap-2.5 text-[#F28289]">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h1 className="text-[17px] font-semibold text-[#E7ECF4]">
              {configError ? 'Invalid Application Configuration' : 'API Connection Error'}
            </h1>
          </div>
          <p className="text-[13.5px] text-[#B9C4D6] leading-relaxed">
            {configError ??
              authError ??
              'Unable to contact the authentication server. Verify the FastAPI backend is running.'}
          </p>
          {!configError && (
            <button
              type="button"
              onClick={() => void refreshSession()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#648DFF] hover:bg-[#547DF0] text-[13px] font-medium text-white transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry Connection
            </button>
          )}
        </div>
      </div>
    );
  }

  if (authStatus === 'loading') {
    return (
      <div className="min-h-screen w-screen bg-[#0D1117] text-[#E7ECF4] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl bg-[#121821] border border-[#273244] p-7 space-y-3">
          <div className="text-[14px] font-medium text-[#89ABFF]">
            Verifying active session…
          </div>
          <div className="h-3 w-3/4 rounded bg-[#171E29]" />
          <div className="h-3 w-1/2 rounded bg-[#171E29]" />
        </div>
      </div>
    );
  }

  if (authStatus === 'unauthenticated' || !currentUser) {
    return <LoginPage initialError={authError} onLogin={login} />;
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#0D1117] text-[#E7ECF4]">
      <Sidebar
        activePage={activePage}
        onNavigate={setActivePage}
        organizations={organizations.length > 0 ? organizations : [activeOrg]}
        activeOrg={activeOrg}
        onSelectOrg={(org) => {
          void handleSelectOrg(org);
        }}
        openInsightCount={openInsightCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        currentUser={currentUser}
        activeUserRole={activeUserRole}
        showLogout={dataMode === 'api'}
        onLogout={() => {
          void logout();
        }}
      />

      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        <TopHeader
          activePage={activePage}
          breadcrumbDetail={breadcrumbDetail}
          activeOrg={activeOrg}
          entities={entities}
          notifications={notifications}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onSelectEntityFromSearch={handleInspectEntityInGraph}
          onSelectNotification={handleSelectNotification}
          onMarkAllNotificationsRead={() =>
            setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
          }
        />

        {actionError && (
          <div
            role="alert"
            className="px-4 lg:px-6 py-2.5 bg-[#E55B64]/12 border-b border-[#E55B64]/35 flex items-center justify-between gap-3 text-[12.5px] text-[#F28289] shrink-0"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="truncate">{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-[12px] text-[#E7ECF4] hover:underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        <main className="flex-1 min-h-0 overflow-y-auto bg-[#0D1117]">
          {isLoading ? (
            <div className="p-6 lg:p-8 max-w-4xl mx-auto">
              <div className="rounded-xl bg-[#121821] border border-[#273244] p-8 space-y-4">
                <div className="text-[13px] font-medium text-[#89ABFF]">
                  Loading organizational memory workspace…
                </div>
                <div className="h-4 w-2/3 rounded bg-[#171E29]" />
                <div className="h-4 w-1/2 rounded bg-[#171E29]" />
              </div>
            </div>
          ) : loadError ? (
            <div className="p-6 lg:p-8 max-w-2xl mx-auto">
              <div
                role="alert"
                className="rounded-xl bg-[#121821] border border-[#E55B64]/40 p-8 space-y-4"
              >
                <div className="flex items-center gap-2.5 text-[#F28289]">
                  <AlertTriangle className="w-5 h-5 shrink-0" />
                  <h2 className="text-[17px] font-semibold text-[#E7ECF4]">
                    Unable to load workspace data
                  </h2>
                </div>
                <p className="text-[13.5px] text-[#B9C4D6] leading-relaxed">
                  {loadError}
                </p>
                <button
                  type="button"
                  onClick={() => void loadWorkspace(activeOrg.id === 'loading' ? undefined : activeOrg.id)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#648DFF] hover:bg-[#547DF0] text-[13px] font-medium text-white transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry Connection
                </button>
              </div>
            </div>
          ) : (
            <>
              {activePage === 'overview' && (
                <OverviewPage
                  activeOrg={activeOrg}
                  entities={entities}
                  relationships={relationships}
                  sources={sources}
                  events={events}
                  insights={insights}
                  stats={overviewStats}
                  onNavigate={setActivePage}
                  onInspectEntityInGraph={handleInspectEntityInGraph}
                  onOpenAskWithQuestion={handleOpenAskWithQuestion}
                />
              )}

              {activePage === 'graph' && (
                <KnowledgeGraphPage
                  entities={entities}
                  relationships={relationships}
                  selectedEntityId={selectedEntityId}
                  selectedEdgeId={selectedEdgeId}
                  onSelectEntity={setSelectedEntityId}
                  onSelectEdge={setSelectedEdgeId}
                  onOpenEvidence={(ref) => handleOpenEvidence(ref)}
                />
              )}

              {activePage === 'ask' && (
                <AskMemoryPage
                  activeOrg={activeOrg}
                  isAskAvailable={capabilities.askMemory}
                  entities={entities}
                  relationships={relationships}
                  conversations={conversations}
                  activeConversationId={activeConversationId}
                  pendingQuestion={pendingAskQuestion}
                  onClearPendingQuestion={() => setPendingAskQuestion(null)}
                  onSelectConversation={setActiveConversationId}
                  onUpdateConversations={setConversations}
                  onAskMemory={handleAskMemory}
                  onInspectEntityInGraph={handleInspectEntityInGraph}
                  onOpenEvidence={(ref) => handleOpenEvidence(ref)}
                  onNavigate={setActivePage}
                />
              )}

              {activePage === 'timeline' && (
                <TimelinePage
                  events={events}
                  entities={entities}
                  sources={sources}
                  onInspectEntityInGraph={handleInspectEntityInGraph}
                  onOpenEvidence={handleOpenEvidence}
                />
              )}

              {activePage === 'insights' && (
                <InsightsPage
                  insights={insights}
                  sources={sources}
                  onToggleReviewed={(id) => {
                    void handleToggleInsightReviewed(id);
                  }}
                  onInspectEntityInGraph={handleInspectEntityInGraph}
                  onOpenEvidence={handleOpenEvidence}
                />
              )}

              {activePage === 'sources' && (
                <SourcesPage
                  activeOrg={activeOrg}
                  isUploadAvailable={capabilities.uploadSource}
                  canReprocess={capabilities.reprocessSource}
                  sources={sources}
                  onUploadSource={handleUploadSource}
                  onRetrySource={handleRetrySource}
                  onInspectEntityInGraph={handleInspectEntityInGraph}
                />
              )}

              {activePage === 'settings' && (
                <SettingsPage
                  activeOrg={activeOrg}
                  canResetDemo={capabilities.resetDemoState}
                  onResetDemoState={() => {
                    void handleResetDemoState();
                  }}
                  isAuthEnabled={dataMode === 'api'}
                  onListSessions={listSessions}
                  onRevokeSession={async (sessionId) => {
                    await revokeSession(sessionId);
                  }}
                  onLogoutAll={async () => {
                    await logoutAll();
                  }}
                />
              )}
            </>
          )}
        </main>
      </div>

      <EvidenceModal
        evidence={modalEvidence.ref}
        source={modalEvidence.source}
        onClose={() => setModalEvidence({ ref: null, source: null })}
        onNavigateToEntity={handleInspectEntityInGraph}
      />
    </div>
  );
}
