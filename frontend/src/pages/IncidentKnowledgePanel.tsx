import { useCallback, useId, useMemo, useState, type FormEvent } from 'react';
import { Check, Crosshair, History, RefreshCw, Sparkles, X } from 'lucide-react';
import { RouteLink } from '../components/common/RouteLink';
import { apiFeedback } from '../services/api/apiClient';
import { useRequest } from '../services/useRequest';
import type { MemoryApi } from '../services/api/MemoryApi';
import type {
  EdgeReviewStatus,
  HypothesisStatus,
  IncidentKnowledgeDetail,
  KnowledgeEdge,
  KnowledgeNode,
} from '../types/knowledgeMap';
import { workspaceHref } from '../utils/workspaceRoute';
import { EPISTEMIC_LABELS, NODE_KIND_LABELS, RELATIONSHIP_LABELS, REVIEW_STATUS_LABELS } from './knowledgeMapLayout';

type KnowledgePanelApi = Pick<
  MemoryApi,
  | 'getIncidentKnowledge'
  | 'analyzeIncidentHistory'
  | 'reassessIncident'
  | 'reviewKnowledgeEdge'
  | 'reviewCauseHypothesis'
>;

function statusTone(status: EdgeReviewStatus) {
  if (status === 'approved') return 'text-link border-link/35 bg-link/10';
  if (status === 'pending_review') return 'text-accent-secondary border-accent-secondary/40 bg-accent-secondary/10';
  return 'text-feedback border-feedback/35 bg-feedback/10';
}

export function IncidentKnowledgePanel({
  workspace,
  node,
  api,
  canEdit,
  connectedEdges,
  nodeByKey,
  groupedEvidence,
  isFocused,
  onFocusNode,
  onGraphChanged,
  onSelectNodeKey,
}: {
  workspace: string;
  node: KnowledgeNode;
  api: KnowledgePanelApi;
  canEdit: boolean;
  connectedEdges: KnowledgeEdge[];
  nodeByKey: Map<string, KnowledgeNode>;
  groupedEvidence: KnowledgeNode[];
  isFocused: boolean;
  onFocusNode: (node: KnowledgeNode) => void;
  onGraphChanged: () => void;
  onSelectNodeKey: (key: string) => void;
}) {
  const load = useCallback(
    (signal: AbortSignal) => api.getIncidentKnowledge(workspace, node.id, signal),
    [api, workspace, node.id],
  );
  const { data, failed, retry, update } = useRequest<IncidentKnowledgeDetail>(load);
  const [analyzing, setAnalyzing] = useState(false);
  const [busyEdgeId, setBusyEdgeId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  // Reassessment form state
  const [reassessOpen, setReassessOpen] = useState(false);
  const [prevExplanation, setPrevExplanation] = useState('');
  const [newExplanation, setNewExplanation] = useState('');
  const [epistemicCategory, setEpistemicCategory] = useState<'hypothesis' | 'confirmed_explanation'>('hypothesis');
  const [assessmentStatus, setAssessmentStatus] = useState<HypothesisStatus>('supported');
  const [rationale, setRationale] = useState('');
  const [supersedesEdgeId, setSupersedesEdgeId] = useState('');
  const [savingReassessment, setSavingReassessment] = useState(false);

  const prevId = useId();
  const newExpId = useId();
  const catId = useId();
  const statusId = useId();
  const rationaleId = useId();
  const supEdgeId = useId();

  async function runAnalyze(force: boolean) {
    if (analyzing) return;
    setAnalyzing(true);
    setError('');
    setStatusMessage('');
    try {
      const result = await api.analyzeIncidentHistory(workspace, node.id, force);
      update((current) => ({ ...current, latestAnalysis: result }));
      setStatusMessage(
        result.status === 'failed'
          ? result.errorMessage || 'Historical comparison failed.'
          : 'Historical comparison updated. Proposed relationships require review.',
      );
      onGraphChanged();
    } catch (failure) {
      setError(apiFeedback(failure, 'Couldn’t complete historical comparison. Try again.'));
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleEdgeDecision(edge: KnowledgeEdge, decision: 'approve' | 'reject' | 'supersede') {
    if (busyEdgeId) return;
    setBusyEdgeId(edge.id);
    setError('');
    setStatusMessage('');
    try {
      const updated = await api.reviewKnowledgeEdge(workspace, edge.id, { decision });
      update((current) => ({
        ...current,
        edges: current.edges.map((item) => (item.id === updated.id ? updated : item)),
      }));
      setStatusMessage(`Relationship marked ${REVIEW_STATUS_LABELS[updated.reviewStatus].toLowerCase()}.`);
      onGraphChanged();
    } catch (failure) {
      setError(apiFeedback(failure, 'Couldn’t update relationship review status.'));
    } finally {
      setBusyEdgeId(null);
    }
  }

  async function submitReassessment(event: FormEvent) {
    event.preventDefault();
    if (savingReassessment || !newExplanation.trim() || !rationale.trim()) return;
    setSavingReassessment(true);
    setError('');
    setStatusMessage('');
    try {
      const created = await api.reassessIncident(workspace, node.id, {
        previousExplanation: prevExplanation.trim() || undefined,
        newExplanation: newExplanation.trim(),
        epistemicCategory,
        assessmentStatus,
        rationale: rationale.trim(),
        supersedesEdgeId: supersedesEdgeId || undefined,
        evidence: [],
      });
      update((current) => ({
        ...current,
        reassessments: [created, ...current.reassessments],
      }));
      setReassessOpen(false);
      setPrevExplanation('');
      setNewExplanation('');
      setRationale('');
      setSupersedesEdgeId('');
      setStatusMessage('Reassessment recorded separately; original decisions and history remain intact.');
      onGraphChanged();
    } catch (failure) {
      setError(apiFeedback(failure, 'Couldn’t save the reassessment. Try again.'));
    } finally {
      setSavingReassessment(false);
    }
  }

  const analysis = data?.latestAnalysis;
  const analysisData = analysis?.analysisData;
  const activeEdges = (data?.edges ?? []).filter((e) => e.reviewStatus !== 'rejected');

  const connectedByGroup = useMemo(() => {
    const groups = {
      findings: [] as KnowledgeNode[],
      incidents: [] as KnowledgeNode[],
      causes: [] as KnowledgeNode[],
      decisions: [] as KnowledgeNode[],
      teams: [] as KnowledgeNode[],
      actions: [] as KnowledgeNode[],
      outcomes: [] as KnowledgeNode[],
    };
    const seen = new Set<string>();
    for (const edge of connectedEdges) {
      const otherKey = edge.sourceKey === node.key ? edge.targetKey : edge.sourceKey;
      if (otherKey === node.key || seen.has(otherKey)) continue;
      seen.add(otherKey);
      const other = nodeByKey.get(otherKey);
      if (!other) continue;
      if (other.kind === 'finding') groups.findings.push(other);
      else if (other.kind === 'incident') groups.incidents.push(other);
      else if (other.kind === 'cause_hypothesis') groups.causes.push(other);
      else if (other.kind === 'decision') groups.decisions.push(other);
      else if (other.kind === 'department' || other.kind === 'responsibility') groups.teams.push(other);
      else if (other.kind === 'action') groups.actions.push(other);
      else if (other.kind === 'outcome') groups.outcomes.push(other);
    }
    return groups;
  }, [connectedEdges, node.key, nodeByKey]);

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-block rounded-md border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
            {NODE_KIND_LABELS[node.kind]}
          </span>
          <span className="inline-block rounded-md border border-border-subtle bg-elevated px-2 py-0.5 text-[11px] text-text-muted">
            {EPISTEMIC_LABELS[node.epistemicCategory]}
          </span>
          {node.status && (
            <span className="inline-block rounded-md border border-border-subtle bg-elevated px-2 py-0.5 text-[11px] text-text-muted">
              {node.status.replaceAll('_', ' ')}
            </span>
          )}
        </div>
        <h2 className="text-lg font-semibold leading-snug">{node.label}</h2>
        {node.occurredAt && (
          <p className="text-xs text-text-muted">Occurred {new Date(node.occurredAt).toLocaleString()}</p>
        )}
        <div className="flex flex-wrap gap-3 pt-1 text-xs">
          <RouteLink
            className="quiet-link"
            href={workspaceHref({ page: 'decisions', workspace, records: 'incidents', record: node.id })}
          >
            Open incident record
          </RouteLink>
          {!isFocused && (
            <button type="button" className="quiet-link" onClick={() => onFocusNode(node)}>
              <Crosshair className="size-3.5" aria-hidden="true" /> Focus neighborhood
            </button>
          )}
        </div>
      </div>

      {node.description && <p className="whitespace-pre-wrap text-sm leading-relaxed text-copy">{node.description}</p>}

      {(connectedByGroup.causes.length > 0 ||
        connectedByGroup.decisions.length > 0 ||
        connectedByGroup.findings.length > 0 ||
        connectedByGroup.incidents.length > 0 ||
        connectedByGroup.teams.length > 0 ||
        connectedByGroup.actions.length > 0 ||
        connectedByGroup.outcomes.length > 0 ||
        groupedEvidence.length > 0) && (
        <section className="space-y-2.5 border-t border-border-subtle pt-3" aria-label="Connected knowledge">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Connected context</h3>
          {[
            ['Causes & hypotheses', connectedByGroup.causes],
            ['Decisions', connectedByGroup.decisions],
            ['Findings', connectedByGroup.findings],
            ['Related incidents', connectedByGroup.incidents],
            ['Teams & responsibilities', connectedByGroup.teams],
            ['Corrective actions', connectedByGroup.actions],
            ['Outcomes', connectedByGroup.outcomes],
          ]
            .filter(([, items]) => (items as KnowledgeNode[]).length > 0)
            .map(([heading, items]) => (
              <div key={heading as string} className="space-y-1">
                <p className="text-[11px] font-semibold text-text-muted">{heading as string}</p>
                <div className="flex flex-wrap gap-1.5">
                  {(items as KnowledgeNode[]).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className="rounded-md border border-border-subtle bg-elevated px-2 py-1 text-left text-xs text-link hover:border-link"
                      onClick={() => onSelectNodeKey(item.key)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          {groupedEvidence.length > 0 && (
            <div className="space-y-1">
              <p className="text-[11px] font-semibold text-text-muted">
                Supporting evidence ({groupedEvidence.length})
              </p>
              <ul className="space-y-1.5 text-xs">
                {groupedEvidence.map((ev) => {
                  const sourceId = typeof ev.metadata?.sourceId === 'string' ? ev.metadata.sourceId : ev.kind === 'source' ? ev.id : undefined;
                  const passageId = ev.kind === 'passage' ? ev.id : undefined;
                  return (
                    <li key={ev.key} className="rounded-md border border-border-subtle bg-elevated p-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-text-main">{ev.label}</span>
                        {sourceId && (
                          <RouteLink
                            className="quiet-link shrink-0 text-[11px]"
                            href={workspaceHref({ page: 'documents', workspace, document: sourceId, passage: passageId })}
                          >
                            View evidence
                          </RouteLink>
                        )}
                      </div>
                      {ev.description && <p className="mt-1 line-clamp-2 text-text-muted">{ev.description}</p>}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      )}

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="action action-primary"
            disabled={analyzing}
            onClick={() => void runAnalyze(false)}
          >
            <Sparkles className="size-4" aria-hidden="true" />
            {analyzing ? 'Comparing history…' : 'Analyze & Compare History'}
          </button>
          {analysis && (
            <button
              type="button"
              className="action"
              disabled={analyzing}
              onClick={() => void runAnalyze(true)}
            >
              <RefreshCw className="size-4" aria-hidden="true" /> Refresh analysis
            </button>
          )}
          <button
            type="button"
            className="action"
            aria-expanded={reassessOpen}
            onClick={() => setReassessOpen((open) => !open)}
          >
            <History className="size-4" aria-hidden="true" /> Reassess incident
          </button>
        </div>
      )}

      {statusMessage && (
        <p role="status" className="text-sm text-link">
          {statusMessage}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-feedback">
          {error}
        </p>
      )}

      {reassessOpen && (
        <form onSubmit={(e) => void submitReassessment(e)} className="space-y-3 rounded-lg border border-border-subtle bg-elevated p-4">
          <h3 className="text-sm font-semibold">Record historical reassessment</h3>
          <p className="text-xs text-text-muted">
            Original findings and historical decisions are preserved unchanged. This adds a separate reassessment record.
          </p>
          <div className="grid gap-1">
            <label htmlFor={prevId} className="text-xs font-semibold">Previous explanation (optional)</label>
            <input
              id={prevId}
              className="field text-sm"
              value={prevExplanation}
              onChange={(e) => setPrevExplanation(e.target.value)}
            />
          </div>
          <div className="grid gap-1">
            <label htmlFor={newExpId} className="text-xs font-semibold">Updated explanation *</label>
            <input
              id={newExpId}
              required
              className="field text-sm"
              value={newExplanation}
              onChange={(e) => setNewExplanation(e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1">
              <label htmlFor={catId} className="text-xs font-semibold">Evidence category</label>
              <select
                id={catId}
                className="field text-sm"
                value={epistemicCategory}
                onChange={(e) => setEpistemicCategory(e.target.value as 'hypothesis' | 'confirmed_explanation')}
              >
                <option value="hypothesis">Hypothesis (requires further investigation)</option>
                <option value="confirmed_explanation">Confirmed explanation</option>
              </select>
            </div>
            <div className="grid gap-1">
              <label htmlFor={statusId} className="text-xs font-semibold">Assessment status</label>
              <select
                id={statusId}
                className="field text-sm"
                value={assessmentStatus}
                onChange={(e) => setAssessmentStatus(e.target.value as HypothesisStatus)}
              >
                <option value="under_investigation">Under investigation</option>
                <option value="supported">Supported</option>
                <option value="inconclusive">Inconclusive</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
          </div>
          {activeEdges.length > 0 && (
            <div className="grid gap-1">
              <label htmlFor={supEdgeId} className="text-xs font-semibold">Supersedes earlier link (optional)</label>
              <select
                id={supEdgeId}
                className="field text-sm"
                value={supersedesEdgeId}
                onChange={(e) => setSupersedesEdgeId(e.target.value)}
              >
                <option value="">None</option>
                {activeEdges.map((edge) => (
                  <option key={edge.id} value={edge.id}>
                    {RELATIONSHIP_LABELS[edge.relationshipType]} → {edge.targetId}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid gap-1">
            <label htmlFor={rationaleId} className="text-xs font-semibold">Rationale & supporting context *</label>
            <textarea
              id={rationaleId}
              required
              rows={3}
              className="field text-sm"
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="action action-primary" disabled={savingReassessment}>
              {savingReassessment ? 'Saving…' : 'Save reassessment'}
            </button>
            <button type="button" className="action" onClick={() => setReassessOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {failed && (
        <p role="alert" className="text-sm text-feedback">
          Couldn’t load incident knowledge details.{' '}
          <button type="button" className="quiet-link" onClick={retry}>Retry</button>
        </p>
      )}

      {analysis && (
        <section className="space-y-3 border-t border-border-subtle pt-4" aria-label="AI historical comparison">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Historical comparison ({analysis.status})</h3>
            <span className="text-xs text-text-muted">{analysis.model}</span>
          </div>
          {analysis.errorMessage && <p className="text-xs text-feedback">{analysis.errorMessage}</p>}
          {analysisData?.incidentSummary && (
            <p className="text-sm leading-relaxed text-copy">{analysisData.incidentSummary}</p>
          )}
          {analysisData?.status === 'insufficient_evidence' && (
            <p className="rounded-md border border-border-subtle bg-elevated px-3 py-2 text-xs text-text-muted">
              Insufficient evidence to establish historical causes. Review remaining unknowns below.
            </p>
          )}

          {Boolean(analysisData?.similarIncidents?.length) && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Similar historical incidents</h4>
              {analysisData!.similarIncidents!.map((sim) => (
                <div key={sim.incidentId} className="rounded-lg border border-border-subtle bg-elevated p-3 text-sm">
                  <button
                    type="button"
                    className="quiet-link font-semibold"
                    onClick={() => onSelectNodeKey(`incident:${sim.incidentId}`)}
                  >
                    {sim.title}
                  </button>
                  {sim.similarities.length > 0 && (
                    <p className="mt-1 text-xs text-copy"><strong>Similarities:</strong> {sim.similarities.join('; ')}</p>
                  )}
                  {sim.differences.length > 0 && (
                    <p className="mt-1 text-xs text-text-muted"><strong>Differences:</strong> {sim.differences.join('; ')}</p>
                  )}
                </div>
              ))}
            </div>
          )}

          {Boolean(analysisData?.potentialCauses?.length) && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Potential explanations</h4>
              {analysisData!.potentialCauses!.map((cause) => (
                <div key={cause.causeEntityId} className="rounded-lg border border-border-subtle bg-elevated p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      className="quiet-link font-semibold"
                      onClick={() => onSelectNodeKey(`cause_hypothesis:${cause.causeEntityId}`)}
                    >
                      {cause.title}
                    </button>
                    <span className="rounded border border-border-subtle px-1.5 py-0.5 text-[11px] text-text-muted">
                      {EPISTEMIC_LABELS[cause.epistemicCategory]}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-copy">{cause.explanation}</p>
                  {cause.supportingCitations.length > 0 && (
                    <p className="mt-1 text-xs text-link">
                      Supports: “{cause.supportingCitations[0].quote}”
                    </p>
                  )}
                  {cause.contradictingCitations.length > 0 && (
                    <p className="mt-1 text-xs text-feedback">
                      Contradicts: “{cause.contradictingCitations[0].quote}”
                    </p>
                  )}
                  {cause.uncertaintyNote && (
                    <p className="mt-1 text-xs text-text-muted">Uncertainty: {cause.uncertaintyNote}</p>
                  )}
                </div>
              ))}
            </div>
          )}

          {Boolean(analysisData?.previousDecisions?.length) && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Previous decisions & actions</h4>
              {analysisData!.previousDecisions!.map((dec) => (
                <div key={dec.decisionId} className="rounded-lg border border-border-subtle bg-elevated p-3 text-xs">
                  <RouteLink
                    className="quiet-link font-semibold"
                    href={workspaceHref({ page: 'decisions', workspace, records: 'decisions', record: dec.decisionId })}
                  >
                    {dec.decisionTitle}
                  </RouteLink>
                  <p className="mt-1 text-text-muted">Addressed issue: <strong className="text-copy">{dec.addressedIssue}</strong></p>
                  <p className="mt-1 text-copy">{dec.assessment}</p>
                </div>
              ))}
            </div>
          )}

          {Boolean(analysisData?.remainingUnknowns?.length) && (
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Remaining unknowns</h4>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-copy">
                {analysisData!.remainingUnknowns!.map((u) => <li key={u}>{u}</li>)}
              </ul>
            </div>
          )}

          {Boolean(analysisData?.suggestedQuestions?.length) && (
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Suggested investigation questions</h4>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-copy">
                {analysisData!.suggestedQuestions!.map((q) => <li key={q}>{q}</li>)}
              </ul>
            </div>
          )}
        </section>
      )}

      {Boolean(data?.edges?.length) && (
        <section className="space-y-2 border-t border-border-subtle pt-4" aria-label="Candidate and reviewed relationships">
          <h3 className="text-sm font-semibold">Relationships for review ({data!.edges.length})</h3>
          <ul className="space-y-2">
            {data!.edges.map((edge) => (
              <li key={edge.id} className="rounded-lg border border-border-subtle bg-elevated p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-text-main">
                    {RELATIONSHIP_LABELS[edge.relationshipType]} ({edge.origin.toUpperCase()})
                  </span>
                  <span className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${statusTone(edge.reviewStatus)}`}>
                    {REVIEW_STATUS_LABELS[edge.reviewStatus]}
                  </span>
                </div>
                {edge.rationale && <p className="mt-1 text-copy">{edge.rationale}</p>}
                {edge.evidence.length > 0 && (
                  <ul className="mt-1.5 space-y-1 border-l-2 border-border-subtle pl-2 text-text-muted">
                    {edge.evidence.map((ev) => (
                      <li key={ev.id}>
                        {ev.evidenceRole === 'challenges' ? 'Contradicts: ' : 'Supports: '}
                        {ev.quote ? `“${ev.quote}”` : ev.documentTitle ?? 'Linked record'}
                        {ev.sourceId && ev.sourceChunkId && (
                          <>
                            {' · '}
                            <RouteLink
                              className="quiet-link text-xs"
                              href={workspaceHref({
                                page: 'documents',
                                workspace,
                                document: ev.sourceId,
                                passage: String(ev.sourceChunkId),
                              })}
                            >
                              View passage
                            </RouteLink>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {canEdit && edge.reviewStatus === 'pending_review' && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="action min-h-9 px-2.5 py-1 text-xs"
                      disabled={busyEdgeId === edge.id}
                      onClick={() => void handleEdgeDecision(edge, 'approve')}
                    >
                      <Check className="size-3.5" aria-hidden="true" /> Approve link
                    </button>
                    <button
                      type="button"
                      className="action action-danger min-h-9 px-2.5 py-1 text-xs"
                      disabled={busyEdgeId === edge.id}
                      onClick={() => void handleEdgeDecision(edge, 'reject')}
                    >
                      <X className="size-3.5" aria-hidden="true" /> Reject
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {Boolean(data?.reassessments?.length) && (
        <section className="space-y-2 border-t border-border-subtle pt-4" aria-label="Historical reassessments">
          <h3 className="text-sm font-semibold">Reassessment history ({data!.reassessments.length})</h3>
          <ul className="space-y-2">
            {data!.reassessments.map((ras) => (
              <li key={ras.id} className="rounded-lg border border-border-subtle bg-elevated p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-semibold text-link">{EPISTEMIC_LABELS[ras.epistemicCategory]} · {ras.assessmentStatus.replace('_', ' ')}</span>
                  <span className="text-text-muted">{new Date(ras.approvedAt).toLocaleDateString()}</span>
                </div>
                {ras.previousExplanation && (
                  <p className="mt-1 text-text-muted">Previous: {ras.previousExplanation}</p>
                )}
                <p className="mt-1 font-medium text-text-main">{ras.newExplanation}</p>
                <p className="mt-1 text-copy">{ras.rationale}</p>
                <p className="mt-1 text-text-muted">Approved by {ras.approvedByName}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
