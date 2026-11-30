import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  FileText,
  Network,
  Plus,
  SendHorizontal,
  MessageSquareText,
} from 'lucide-react';
import {
  AskMemoryRequest,
  AskMemoryResponse,
  ChatConversation,
  Entity,
  EvidenceReference,
  NavPage,
  Organization,
  Relationship,
} from '../types/memory';
import { getEntityPalette } from '../utils/semantics';
import { KnowledgeGraphCanvas } from '../components/graph/KnowledgeGraphCanvas';

interface AskMemoryPageProps {
  activeOrg: Organization;
  isAskAvailable?: boolean;
  entities: Entity[];
  relationships: Relationship[];
  conversations: ChatConversation[];
  activeConversationId: string;
  pendingQuestion: string | null;
  onClearPendingQuestion: () => void;
  onSelectConversation: (id: string) => void;
  onUpdateConversations: (updater: (prev: ChatConversation[]) => ChatConversation[]) => void;
  onAskMemory: (request: AskMemoryRequest) => Promise<AskMemoryResponse>;
  onInspectEntityInGraph: (entityId: string) => void;
  onOpenEvidence: (ref: EvidenceReference) => void;
  onNavigate: (page: NavPage) => void;
}

const EXAMPLE_QUESTIONS = [
  'Why was Supplier A selected?',
  'Why is Order #1042 delayed?',
  'Which decisions affected this order?',
  'What recent information challenges our assumptions?',
];

export function AskMemoryPage({
  activeOrg,
  isAskAvailable = true,
  entities,
  relationships,
  conversations,
  activeConversationId,
  pendingQuestion,
  onClearPendingQuestion,
  onSelectConversation,
  onUpdateConversations,
  onAskMemory,
  onInspectEntityInGraph,
  onOpenEvidence,
  onNavigate,
}: AskMemoryPageProps) {
  const [inputValue, setInputValue] = useState('');
  const [isResponding, setIsResponding] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const threadEndRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);

  const activeConversation =
    conversations.find((c) => c.id === activeConversationId) ?? conversations[0];
  const activeConvId = activeConversation?.id;

  const entityMap = new Map(entities.map((e) => [e.id, e]));

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const submitQuestion = useCallback(
    async (rawQuestion: string) => {
      if (activeOrg.isEmpty || entities.length === 0) return;

      const trimmed = rawQuestion.trim();
      if (!trimmed) {
        setValidationError('Enter a question about organizational records, decisions, or assumptions.');
        return;
      }
      setValidationError(null);
      setInputValue('');
      setIsResponding(true);

      const userMsg = {
        id: `msg-u-${Date.now()}`,
        role: 'user' as const,
        timestamp: 'Just now',
        content: trimmed,
      };

      const targetConvId = activeConvId ?? `conv-${Date.now()}`;
      if (!activeConvId) {
        const newConv: ChatConversation = {
          id: targetConvId,
          title: trimmed,
          updatedAt: 'Just now',
          messages: [userMsg],
        };
        onUpdateConversations((prev) => [newConv, ...prev]);
        onSelectConversation(targetConvId);
      } else {
        onUpdateConversations((prev) =>
          prev.map((c) =>
            c.id === targetConvId
              ? {
                  ...c,
                  title: c.messages.length === 0 ? trimmed : c.title,
                  updatedAt: 'Just now',
                  messages: [...c.messages, userMsg],
                }
              : c
          )
        );
      }

      try {
        const response = await onAskMemory({
          question: trimmed,
          conversationId: targetConvId,
          organizationId: activeOrg.id,
        });
        if (!mountedRef.current) return;

        onUpdateConversations((prev) =>
          prev.map((c) =>
            c.id === targetConvId
              ? {
                  ...c,
                  updatedAt: 'Just now',
                  messages: [...c.messages, response.message],
                }
              : c
          )
        );
      } catch (err) {
        if (!mountedRef.current) return;
        setValidationError(
          err instanceof Error
            ? err.message
            : 'Unable to resolve organizational memory inquiry.'
        );
      } finally {
        if (mountedRef.current) {
          setIsResponding(false);
        }
      }
    },
    [
      activeConvId,
      activeOrg.id,
      activeOrg.isEmpty,
      entities.length,
      onAskMemory,
      onSelectConversation,
      onUpdateConversations,
    ]
  );

  useEffect(() => {
    if (pendingQuestion && !activeOrg.isEmpty && entities.length > 0) {
      void submitQuestion(pendingQuestion);
      onClearPendingQuestion();
    }
  }, [
    pendingQuestion,
    activeOrg.isEmpty,
    entities.length,
    submitQuestion,
    onClearPendingQuestion,
  ]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeConversation?.messages.length, isResponding]);

  if (activeOrg.isEmpty || entities.length === 0) {
    return (
      <div className="p-6 lg:p-8 max-w-4xl mx-auto">
        <div className="rounded-xl bg-[#121821] border border-[#273244] p-10 text-center">
          <div className="w-12 h-12 rounded-xl bg-[#171E29] border border-[#273244] flex items-center justify-center mx-auto text-[#9A83F5]">
            <MessageSquareText className="w-6 h-6" />
          </div>
          <h2 className="text-[20px] font-semibold text-[#E7ECF4] mt-4">
            {activeOrg.name} has no indexed memory to query
          </h2>
          <p className="text-[14px] text-[#8995A8] mt-2 max-w-md mx-auto leading-relaxed">
            Ask Memory queries require indexed organizational entities and source records. Ingest documents in Sources or switch to a populated workspace.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('sources')}
              className="px-4 py-2 rounded-lg bg-[#648DFF] hover:bg-[#547DF0] text-[13px] font-medium text-white transition-colors whitespace-nowrap"
            >
              Go to Sources
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleNewConversation = () => {
    const newId = `conv-${Date.now()}`;
    const fresh: ChatConversation = {
      id: newId,
      title: 'New Memory Inquiry',
      updatedAt: 'Just now',
      messages: [],
    };
    onUpdateConversations((prev) => [fresh, ...prev]);
    onSelectConversation(newId);
    setValidationError(null);
  };

  // Determine the latest assistant message's subgraph for the connected graph preview
  const latestAssistant = [...(activeConversation?.messages ?? [])]
    .reverse()
    .find((m) => m.role === 'assistant');

  const previewNodeIds = new Set(
    latestAssistant?.focusSubgraphIds ?? [
      'ORD-1042',
      'INV-022',
      'PR-087',
      'D-014',
      'MTG-012',
      'REP-009',
      'DEL-042',
    ]
  );

  const matchedSubgraph = entities.filter((e) => previewNodeIds.has(e.id));
  const subgraphEntities =
    matchedSubgraph.length > 0 ? matchedSubgraph : entities.slice(0, 7);
  const activeSubgraphIds = new Set(subgraphEntities.map((e) => e.id));
  const subgraphRelationships = relationships.filter(
    (r) => activeSubgraphIds.has(r.sourceId) && activeSubgraphIds.has(r.targetId)
  );

  return (
    <div className="h-[calc(100vh-4rem)] flex overflow-hidden">
      {/* Left Conversation History Rail */}
      <aside className="hidden lg:flex w-[264px] shrink-0 flex-col bg-[#121821] border-r border-[#273244]">
        <div className="p-4 border-b border-[#273244]">
          <button
            type="button"
            onClick={handleNewConversation}
            className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#648DFF] text-[13px] font-medium text-[#E7ECF4] transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4 text-[#648DFF]" />
            New Conversation
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1">
          <div className="px-2 py-1 text-[11.5px] font-medium text-[#8995A8]">
            Recent Inquiries
          </div>
          {conversations.map((conv) => {
            const isActive = conv.id === activeConversation?.id;
            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => onSelectConversation(conv.id)}
                className={`w-full px-3 py-2.5 rounded-lg text-left transition-colors ${
                  isActive
                    ? 'bg-[#171E29] border border-[#273244] text-[#E7ECF4]'
                    : 'text-[#8995A8] hover:text-[#E7ECF4] hover:bg-[#171E29]/60 border border-transparent'
                }`}
              >
                <div className="text-[13px] font-medium truncate">
                  {conv.title}
                </div>
                <div className="font-mono text-[11px] text-[#6B778B] mt-0.5 tabular-nums">
                  {conv.updatedAt}
                </div>
              </button>
            );
          })}
        </div>

        <div className="p-4 border-t border-[#273244] text-[11.5px] text-[#8995A8] leading-relaxed">
          Organizational memory inquiry grounded in indexed records and graph relationships.
        </div>
      </aside>

      {/* Center Analytical Memory Workspace */}
      <div className="flex-1 min-w-0 flex flex-col bg-[#0D1117]">
        {/* Mobile New Conversation Bar */}
        <div className="lg:hidden px-4 py-2.5 bg-[#121821] border-b border-[#273244] flex items-center justify-between gap-3">
          <span className="text-[13px] font-medium text-[#E7ECF4] truncate">
            {activeConversation?.title}
          </span>
          <button
            type="button"
            onClick={handleNewConversation}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#171E29] border border-[#273244] text-[12px] text-[#E7ECF4] shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-[#648DFF]" />
            New
          </button>
        </div>

        {/* Thread Scroll Region */}
        <div className="flex-1 overflow-y-auto px-5 lg:px-8 py-6">
          <div className="max-w-3xl mx-auto space-y-6">
            {(!activeConversation || activeConversation.messages.length === 0) ? (
              <div className="py-10 space-y-6">
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-2 text-[12.5px] text-[#89ABFF]">
                    <MessageSquareText className="w-4 h-4" />
                    <span>Organizational Memory Inquiry</span>
                  </div>
                  <h2 className="text-[22px] font-semibold text-[#E7ECF4]">
                    Reconstruct decisions, dependencies, and evidence
                  </h2>
                  <p className="text-[14px] text-[#8995A8] leading-relaxed max-w-2xl">
                    Ask natural-language questions to trace how orders, inventory records, meetings, and supplier reports connect across Nexora Trading & Distribution.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  {EXAMPLE_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => submitQuestion(q)}
                      className="p-4 rounded-xl bg-[#121821] border border-[#273244] hover:border-[#648DFF] text-left transition-colors group"
                    >
                      <div className="text-[13.5px] font-medium text-[#E7ECF4] group-hover:text-[#89ABFF] transition-colors">
                        {q}
                      </div>
                      <div className="text-[11.5px] text-[#8995A8] mt-1.5">
                        Trace linked graph nodes & source pages
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              activeConversation.messages.map((msg) => {
                if (msg.role === 'user') {
                  return (
                    <div
                      key={msg.id}
                      className="pb-4 border-b border-[#273244]"
                    >
                      <div className="text-[11.5px] text-[#8995A8] font-mono tabular-nums">
                        Inquiry · {msg.timestamp}
                      </div>
                      <h2 className="text-[18px] font-semibold text-[#E7ECF4] mt-1">
                        {msg.content}
                      </h2>
                    </div>
                  );
                }

                return (
                  <article
                    key={msg.id}
                    className="space-y-5 rounded-xl bg-[#121821] border border-[#273244] p-5 lg:p-6"
                  >
                    {/* Executive Synthesis */}
                    {msg.summary && (
                      <div>
                        <div className="text-[11.5px] font-medium text-[#89ABFF] mb-1.5">
                          Memory Reconstruction
                        </div>
                        <p className="text-[14.5px] text-[#E7ECF4] leading-relaxed font-medium">
                          {msg.summary}
                        </p>
                      </div>
                    )}

                    {/* Causal Chain Steps */}
                    {msg.causalChain && msg.causalChain.length > 0 && (
                      <div className="pt-4 border-t border-[#273244] space-y-3.5">
                        <div className="text-[12px] font-medium text-[#8995A8]">
                          {msg.content}
                        </div>
                        <div className="space-y-3">
                          {msg.causalChain.map((step) => (
                            <div
                              key={step.label}
                              className="p-3.5 rounded-lg bg-[#171E29] border border-[#273244]"
                            >
                              <div className="text-[13px] font-semibold text-[#E7ECF4]">
                                {step.label}
                              </div>
                              <p className="text-[13px] text-[#B9C4D6] mt-1 leading-relaxed">
                                {step.detail}
                              </p>
                              <div className="flex flex-wrap gap-1.5 mt-2.5">
                                {step.entityIds.map((eid) => {
                                  const ent = entityMap.get(eid);
                                  const palette = ent
                                    ? getEntityPalette(ent.type)
                                    : null;
                                  return (
                                    <button
                                      key={eid}
                                      type="button"
                                      onClick={() => onInspectEntityInGraph(eid)}
                                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-[#0D1117] border border-[#273244] hover:border-[#648DFF] text-[11.5px] font-mono text-[#E7ECF4] transition-colors"
                                    >
                                      {palette && (
                                        <span
                                          className="w-1.5 h-1.5 rounded-full"
                                          style={{ backgroundColor: palette.hex }}
                                          aria-hidden="true"
                                        />
                                      )}
                                      <span>{eid}</span>
                                      <ArrowUpRight className="w-3 h-3 text-[#8995A8]" />
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Referenced Entities Row */}
                    {msg.entityIds && msg.entityIds.length > 0 && (
                      <div className="pt-4 border-t border-[#273244]">
                        <div className="text-[12px] font-medium text-[#8995A8] mb-2">
                          Connected Memory Entities
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {msg.entityIds.map((eid) => {
                            const ent = entityMap.get(eid);
                            const palette = ent
                              ? getEntityPalette(ent.type)
                              : null;
                            return (
                              <button
                                key={eid}
                                type="button"
                                onClick={() => onInspectEntityInGraph(eid)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#171E29] border border-[#273244] hover:border-[#648DFF] text-[12px] text-[#E7ECF4] transition-colors"
                              >
                                {palette && (
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{ backgroundColor: palette.hex }}
                                    aria-hidden="true"
                                  />
                                )}
                                <span className="font-mono text-[#89ABFF]">
                                  {eid}
                                </span>
                                {ent && (
                                  <span className="text-[#C5D0E0]">
                                    {ent.name}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Supporting Source Cards */}
                    {msg.citations && msg.citations.length > 0 && (
                      <div className="pt-4 border-t border-[#273244]">
                        <div className="text-[12px] font-medium text-[#8995A8] mb-2.5">
                          Supporting Evidence Sources
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {msg.citations.map((cit) => (
                            <button
                              key={cit.id}
                              type="button"
                              onClick={() =>
                                onOpenEvidence({
                                  id: cit.id,
                                  sourceId: cit.sourceId,
                                  documentCode: cit.documentCode,
                                  documentTitle: cit.documentTitle,
                                  pageNumber: cit.pageNumber,
                                  excerpt: cit.excerpt,
                                  capturedAt: 'Indexed',
                                })
                              }
                              className="p-3.5 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#2EC4A6]/60 text-left transition-colors"
                            >
                              <div className="flex items-center justify-between gap-2 text-[11.5px]">
                                <span className="inline-flex items-center gap-1.5 font-mono text-[#4CD6BA]">
                                  <FileText className="w-3.5 h-3.5 shrink-0" />
                                  {cit.documentCode}
                                </span>
                                <span className="font-mono text-[#8995A8]">
                                  {cit.fileType}
                                  {cit.pageNumber ? ` · p. ${cit.pageNumber}` : ''}
                                </span>
                              </div>
                              <div className="text-[13px] font-medium text-[#E7ECF4] mt-1.5 truncate">
                                {cit.documentTitle}
                              </div>
                              <p className="text-[12px] text-[#8995A8] mt-1 leading-relaxed line-clamp-2">
                                &ldquo;{cit.excerpt}&rdquo;
                              </p>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {msg.caveat && (
                      <div className="pt-3 border-t border-[#273244]/70 text-[11.5px] text-[#6B778B]">
                        {msg.caveat}
                      </div>
                    )}
                  </article>
                );
              })
            )}

            {/* Loading Skeleton during mock query resolution */}
            {isResponding && (
              <div
                aria-live="polite"
                className="rounded-xl bg-[#121821] border border-[#273244] p-5 space-y-3"
              >
                <div className="text-[12px] text-[#89ABFF]">
                  Traversing organizational memory graph…
                </div>
                <div className="h-4 w-3/4 rounded bg-[#171E29]" />
                <div className="h-4 w-1/2 rounded bg-[#171E29]" />
              </div>
            )}

            <div ref={threadEndRef} />
          </div>
        </div>

        {/* Example Question Bar & Natural Language Input */}
        <div className="border-t border-[#273244] bg-[#121821] px-5 lg:px-8 py-4 shrink-0">
          <div className="max-w-3xl mx-auto space-y-2.5">
            {!isAskAvailable && (
              <div
                role="status"
                className="px-3 py-2 rounded-lg bg-[#171E29] border border-[#273244] text-[12px] text-[#F0BD5E]"
              >
                Ask Memory AI reasoning (POST /api/v1/memory/ask) is unavailable in API mode until Phase 5 Gemini integration.
              </div>
            )}
            {activeConversation && activeConversation.messages.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {EXAMPLE_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => submitQuestion(q)}
                    className="px-2.5 py-1 rounded-md bg-[#171E29] border border-[#273244] hover:border-[#648DFF] text-[12px] text-[#A8B3C5] hover:text-[#E7ECF4] transition-colors whitespace-nowrap shrink-0"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitQuestion(inputValue);
              }}
              className="flex items-center gap-2.5"
            >
              <label htmlFor="ask-memory-input" className="sr-only">
                Ask organizational memory
              </label>
              <input
                id="ask-memory-input"
                type="text"
                value={inputValue}
                onChange={(e) => {
                  setInputValue(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder="Ask why a decision was made, trace an order delay, or check assumptions..."
                className="flex-1 h-10 px-3.5 rounded-lg bg-[#0D1117] border border-[#273244] text-[13.5px] text-[#E7ECF4] placeholder:text-[#6B778B] focus:border-[#648DFF]"
              />
              <button
                type="submit"
                disabled={isResponding}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#648DFF] hover:bg-[#547DF0] disabled:opacity-50 text-[13px] font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                <span>Query</span>
                <SendHorizontal className="w-3.5 h-3.5" />
              </button>
            </form>
            {validationError && (
              <p role="alert" className="text-[12px] text-[#F28289]">
                {validationError}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Right Connected Subgraph Preview */}
      <aside className="hidden xl:flex w-[340px] shrink-0 flex-col bg-[#121821] border-l border-[#273244]">
        <div className="px-4 py-3.5 border-b border-[#273244] flex items-center justify-between">
          <div>
            <h3 className="text-[13.5px] font-semibold text-[#E7ECF4] flex items-center gap-1.5">
              <Network className="w-3.5 h-3.5 text-[#648DFF]" />
              Connected Subgraph
            </h3>
            <p className="text-[11.5px] text-[#8995A8] mt-0.5">
              {subgraphEntities.length} entities referenced in active trace
            </p>
          </div>
        </div>

        <div className="h-[310px] border-b border-[#273244]">
          <KnowledgeGraphCanvas
            entities={subgraphEntities}
            relationships={subgraphRelationships}
            selectedEntityId={null}
            selectedEdgeId={null}
            compact
            onSelectNode={(id) => onInspectEntityInGraph(id)}
          />
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          <div className="text-[11.5px] font-medium text-[#8995A8]">
            Jump to Entity in Graph
          </div>
          {subgraphEntities.map((ent) => {
            const palette = getEntityPalette(ent.type);
            return (
              <button
                key={ent.id}
                type="button"
                onClick={() => onInspectEntityInGraph(ent.id)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#648DFF] text-left transition-colors"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: palette.hex }}
                  />
                  <span className="text-[12.5px] font-medium text-[#E7ECF4] truncate">
                    {ent.name}
                  </span>
                </span>
                <span className="font-mono text-[11px] text-[#8995A8] shrink-0">
                  {ent.code}
                </span>
              </button>
            );
          })}
        </div>
      </aside>
    </div>
  );
}
