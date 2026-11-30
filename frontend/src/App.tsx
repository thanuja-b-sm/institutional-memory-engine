import React, { useMemo, useState } from 'react';
import {
  AppNotification,
  ChatConversation,
  EvidenceReference,
  MemoryInsight,
  NavPage,
  Organization,
  Source,
  SourceStatus,
} from './types/memory';
import {
  INITIAL_CHAT_CONVERSATIONS,
  INITIAL_NOTIFICATIONS,
  NEXORA_ENTITIES,
  NEXORA_INSIGHTS,
  NEXORA_RELATIONSHIPS,
  NEXORA_SOURCES,
  NEXORA_TIMELINE_EVENTS,
  ORGANIZATIONS,
} from './data/nexoraData';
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

export default function App() {
  const [activePage, setActivePage] = useState<NavPage>('overview');
  const [activeOrg, setActiveOrg] = useState<Organization>(ORGANIZATIONS[0]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [selectedEntityId, setSelectedEntityId] = useState<string | null>('D-014');
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  const [sources, setSources] = useState<Source[]>(NEXORA_SOURCES);
  const [insights, setInsights] = useState<MemoryInsight[]>(NEXORA_INSIGHTS);
  const [conversations, setConversations] = useState<ChatConversation[]>(
    INITIAL_CHAT_CONVERSATIONS
  );
  const [activeConversationId, setActiveConversationId] = useState<string>(
    INITIAL_CHAT_CONVERSATIONS[0].id
  );
  const [pendingAskQuestion, setPendingAskQuestion] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>(
    INITIAL_NOTIFICATIONS
  );

  const [modalEvidence, setModalEvidence] = useState<{
    ref: EvidenceReference | null;
    source?: Source | null;
  }>({ ref: null, source: null });

  const orgEntities = activeOrg.isEmpty ? [] : NEXORA_ENTITIES;
  const orgRelationships = activeOrg.isEmpty ? [] : NEXORA_RELATIONSHIPS;
  const orgSources = activeOrg.isEmpty ? [] : sources;
  const orgEvents = activeOrg.isEmpty ? [] : NEXORA_TIMELINE_EVENTS;
  const orgInsights = activeOrg.isEmpty ? [] : insights;

  const openInsightCount = useMemo(
    () => orgInsights.filter((i) => i.status === 'open').length,
    [orgInsights]
  );

  const selectedEntity = useMemo(
    () => orgEntities.find((e) => e.id === selectedEntityId) ?? null,
    [orgEntities, selectedEntityId]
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

  const handleInspectEntityInGraph = (entityId: string) => {
    if (activeOrg.isEmpty) {
      setActiveOrg(ORGANIZATIONS[0]);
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
    setActiveConversationId(conversations[0]?.id ?? 'conv-1042');
    const firstMsg = conversations[0]?.messages[0]?.content;
    if (firstMsg?.toLowerCase() !== question.toLowerCase()) {
      setPendingAskQuestion(question);
    }
  };

  const handleToggleInsightReviewed = (insightId: string) => {
    setInsights((prev) =>
      prev.map((ins) => {
        if (ins.id !== insightId) return ins;
        if (ins.status === 'reviewed') {
          return {
            ...ins,
            status: 'open',
            reviewedBy: undefined,
            reviewedAt: undefined,
          };
        }
        return {
          ...ins,
          status: 'reviewed',
          reviewedBy: 'Alex Morgan',
          reviewedAt: 'Just now',
        };
      })
    );
  };

  const handleAddSource = (newSource: Source) => {
    setSources((prev) => [newSource, ...prev]);
  };

  const handleUpdateSourceStatus = (
    sourceId: string,
    status: SourceStatus,
    summary?: string
  ) => {
    setSources((prev) =>
      prev.map((s) =>
        s.id === sourceId
          ? {
              ...s,
              status,
              extractionSummary: summary ?? s.extractionSummary,
              errorMessage: status === 'completed' ? undefined : s.errorMessage,
            }
          : s
      )
    );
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

  const handleResetDemoState = () => {
    setActiveOrg(ORGANIZATIONS[0]);
    setSources(NEXORA_SOURCES);
    setInsights(NEXORA_INSIGHTS);
    setConversations(INITIAL_CHAT_CONVERSATIONS);
    setActiveConversationId(INITIAL_CHAT_CONVERSATIONS[0].id);
    setNotifications(INITIAL_NOTIFICATIONS);
    setSelectedEntityId('D-014');
    setSelectedEdgeId(null);
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#0D1117] text-[#E7ECF4]">
      <Sidebar
        activePage={activePage}
        onNavigate={setActivePage}
        organizations={ORGANIZATIONS}
        activeOrg={activeOrg}
        onSelectOrg={(org) => {
          setActiveOrg(org);
          if (org.isEmpty) {
            setSelectedEntityId(null);
            setSelectedEdgeId(null);
          } else {
            setSelectedEntityId('D-014');
          }
        }}
        openInsightCount={openInsightCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        <TopHeader
          activePage={activePage}
          breadcrumbDetail={breadcrumbDetail}
          activeOrg={activeOrg}
          entities={orgEntities}
          notifications={notifications}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onSelectEntityFromSearch={handleInspectEntityInGraph}
          onSelectNotification={handleSelectNotification}
          onMarkAllNotificationsRead={() =>
            setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
          }
        />

        <main className="flex-1 min-h-0 overflow-y-auto bg-[#0D1117]">
          {activePage === 'overview' && (
            <OverviewPage
              activeOrg={activeOrg}
              entities={orgEntities}
              relationships={orgRelationships}
              sources={orgSources}
              events={orgEvents}
              insights={orgInsights}
              onNavigate={setActivePage}
              onInspectEntityInGraph={handleInspectEntityInGraph}
              onOpenAskWithQuestion={handleOpenAskWithQuestion}
            />
          )}

          {activePage === 'graph' && (
            <KnowledgeGraphPage
              entities={orgEntities}
              relationships={orgRelationships}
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
              entities={orgEntities}
              relationships={orgRelationships}
              conversations={conversations}
              activeConversationId={activeConversationId}
              pendingQuestion={pendingAskQuestion}
              onClearPendingQuestion={() => setPendingAskQuestion(null)}
              onSelectConversation={setActiveConversationId}
              onUpdateConversations={setConversations}
              onInspectEntityInGraph={handleInspectEntityInGraph}
              onOpenEvidence={(ref) => handleOpenEvidence(ref)}
              onNavigate={setActivePage}
            />
          )}

          {activePage === 'timeline' && (
            <TimelinePage
              events={orgEvents}
              entities={orgEntities}
              sources={orgSources}
              onInspectEntityInGraph={handleInspectEntityInGraph}
              onOpenEvidence={handleOpenEvidence}
            />
          )}

          {activePage === 'insights' && (
            <InsightsPage
              insights={orgInsights}
              sources={orgSources}
              onToggleReviewed={handleToggleInsightReviewed}
              onInspectEntityInGraph={handleInspectEntityInGraph}
              onOpenEvidence={handleOpenEvidence}
            />
          )}

          {activePage === 'sources' && (
            <SourcesPage
              sources={orgSources}
              onAddSource={handleAddSource}
              onUpdateSourceStatus={handleUpdateSourceStatus}
              onInspectEntityInGraph={handleInspectEntityInGraph}
            />
          )}

          {activePage === 'settings' && (
            <SettingsPage
              activeOrg={activeOrg}
              onResetDemoState={handleResetDemoState}
            />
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
