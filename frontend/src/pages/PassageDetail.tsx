import { PageHeading } from '../components/common/PageHeading';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link2 } from 'lucide-react';
import { OriginalActions } from '../components/common/OriginalActions';
import type { MemoryApi } from '../services/api/MemoryApi';
import { ApiError } from '../services/api/apiClient';
import { useRequest } from '../services/useRequest';
import type { EvidenceReference } from '../types/memory';
import { externalOriginalUrl, locatorLabel } from '../utils/evidenceDisplay';

export function PassageDetail({ workspace, sourceId, passageId, api }: {
  workspace: string;
  sourceId: string;
  passageId: string;
  api: Pick<MemoryApi, 'getPassage' | 'getSourceDownloadUrl'>;
}) {
  const load = useCallback(async (signal: AbortSignal) => {
    if (!/^[1-9]\d{0,9}$/.test(passageId) || Number(passageId) > 2_147_483_647) return null;
    try {
      return await api.getPassage(sourceId, passageId, workspace, signal);
    } catch (error) {
      if (error instanceof ApiError && [403, 404].includes(error.status)) return null;
      throw error;
    }
  }, [api, sourceId, passageId, workspace]);
  const { data, failed, retry } = useRequest(load);
  const heading = useRef<HTMLHeadingElement>(null);
  const [copy, setCopy] = useState<'copied' | 'manual'>();
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [Boolean(data)]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopy('copied');
    } catch {
      setCopy('manual');
    }
  }

  if (!data) {
    return <>
      <PageHeading title={data === null ? 'Passage unavailable' : 'Cited passage'} headingRef={heading} />
      {data === null && <p className="ev-message">This passage could not be found in this workspace.</p>}
      {failed && <p className="ev-message" role="alert">Couldn’t load this passage. <button className="quiet-link" type="button" onClick={retry}>Try again</button></p>}
      {data === undefined && !failed && <p className="ev-message" role="status">Loading passage…</p>}
    </>;
  }

  const { source, passage, previous, following, superseded } = data;
  return (
    <article>
      <header>
        <PageHeading title={source.title} headingRef={heading} actions={
          <button className="action" type="button" onClick={() => void copyLink()}>
            <Link2 className="size-4" aria-hidden="true" /> Copy passage link
          </button>
        } />
        {source.filename !== source.title && <p className="ev-filename">{source.filename}</p>}
        <div className="ev-detail-meta">
          <span>{source.fileType}</span>
          {source.archivedAt && <span>Archived document</span>}
          {superseded && <span>Earlier extraction</span>}
        </div>
      </header>
      <section className="ev-cited-passage" aria-labelledby="cited-passage">
        <h2 id="cited-passage">Cited passage</h2>
        <PassageText passage={passage} hasOriginal={Boolean(source.hasOriginal)} />
      </section>
      <div className="ev-actions">
        <OriginalActions source={source} pdfPage={passage.pdfPage} downloadHref={api.getSourceDownloadUrl(sourceId, workspace)} />
        {copy === 'copied' && <span role="status">Link copied.</span>}
      </div>
      {copy === 'manual' && (
        <label className="ev-field mt-4">Passage link
          <input autoFocus className="field min-h-11 min-w-0" readOnly value={window.location.href} onFocus={(event) => event.currentTarget.select()} />
        </label>
      )}
      {!source.hasOriginal && !externalOriginalUrl(source.sourceUrl) && <p className="ev-message">Original unavailable.</p>}
      {(previous || following) && (
        <section className="ev-passage-context" aria-labelledby="passage-context">
          <h2 id="passage-context">Surrounding text</h2>
          {previous && <section>
            <h3>Previous passage</h3>
            <PassageText passage={previous} hasOriginal={Boolean(source.hasOriginal)} />
          </section>}
          {following && <section>
            <h3>Following passage</h3>
            <PassageText passage={following} hasOriginal={Boolean(source.hasOriginal)} />
          </section>}
        </section>
      )}
    </article>
  );
}

function PassageText({ passage, hasOriginal }: { passage: EvidenceReference; hasOriginal: boolean }) {
  const locator = locatorLabel(passage) || 'Location unavailable';
  const kind = passage.verbatim ? 'Source excerpt' : hasOriginal ? 'Extracted text' : 'Stored summary';
  const Text = passage.verbatim ? 'blockquote' : 'p';
  return <>
    <p className="ev-detail-meta">{[kind, locator, passage.section].filter(Boolean).join(' · ')}</p>
    <Text className="ev-passage-text">{passage.excerpt}</Text>
  </>;
}
