import { Download, ExternalLink } from 'lucide-react';
import type { Source } from '../../types/memory';
import { externalOriginalUrl } from '../../utils/evidenceDisplay';

export function OriginalActions({ source, downloadHref, pdfPage }: {
  source: Source;
  downloadHref: string;
  pdfPage?: number | null;
}) {
  const external = externalOriginalUrl(source.sourceUrl, pdfPage);
  return (
    <>
      {source.hasOriginal && (
        <a className="ev-button" href={downloadHref} target="_blank" rel="noopener">
          <Download size={17} aria-hidden="true" /> Download original
        </a>
      )}
      {external && (
        <a className="ev-button" href={external} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={17} aria-hidden="true" /> Open external original
        </a>
      )}
    </>
  );
}
