import { RouteLink } from '../components/common/RouteLink';
import { ArrowUpRight } from 'lucide-react';
import { PageHeading } from '../components/common/PageHeading';
import type { EvidenceReference, OrganizationalEvent, Source } from '../types/memory';
import { workspaceHref } from '../utils/workspaceRoute';

interface TimelinePageProps {
  workspace: string;
  events: OrganizationalEvent[];
  sources: Source[];
  onOpenEvidence: (reference: EvidenceReference) => void;
}

export function TimelinePage({ workspace, events, sources, onOpenEvidence }: TimelinePageProps) {
  const sourcesByCode = new Map(sources.map((source) => [source.code, source]));
  return (
    <div className="page">
      <PageHeading title="Timeline">See how decisions and findings changed over time.</PageHeading>
      {events.length === 0 ? (
        <p className="mt-4 text-copy">There are no events in this workspace yet.</p>
      ) : (
        <ol className="record-list section-space">
          {events.map((event) => {
            const source = event.evidenceCode ? sourcesByCode.get(event.evidenceCode) : undefined;
            return (
              <li key={event.id} className="grid gap-2 py-5 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-5">
                <time dateTime={event.timestamp} className="pt-0.5 text-sm text-text-muted">{event.displayDate}</time>
                <div>
                  <h2 className="text-base font-semibold">{event.title}</h2>
                  <p className="mt-2 max-w-[66ch] text-sm leading-relaxed text-copy">{event.summary}</p>
                  {event.assumptionShift && (
                    <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm text-copy">
                      <dt className="font-semibold">Earlier</dt><dd>{event.assumptionShift.previous}</dd>
                      <dt className="font-semibold">Later</dt><dd>{event.assumptionShift.observed}</dd>
                    </dl>
                  )}
                  <div className="mt-3 flex flex-wrap gap-4 text-sm text-link">
                    {source && (
                      <button type="button" className="quiet-link"
                        onClick={() => onOpenEvidence({
                          id: event.id,
                          sourceId: source.id,
                          documentTitle: source.title,
                          documentCode: source.code,
                          excerpt: '',
                          capturedAt: source.uploadedAt,
                        })}
                      >
                        View source <ArrowUpRight aria-hidden="true" className="size-3.5" />
                      </button>
                    )}
                    {event.primaryEntityId && (
                      <RouteLink
                        href={workspaceHref({ page: 'connections', workspace, record: event.primaryEntityId })}
                        className="quiet-link"
                      >
                        Related records
                      </RouteLink>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
