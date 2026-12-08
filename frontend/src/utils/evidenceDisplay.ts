import type { EvidenceReference } from '../types/memory';

export function locatorLabel({ locator, pageNumber }: Pick<EvidenceReference, 'locator' | 'pageNumber'>): string {
  if (!locator) return pageNumber && pageNumber > 0 ? `Page ${pageNumber}` : '';
  const label = { page: 'Page', line: 'Line', record: 'Record' }[locator.kind];
  return locator.start === locator.end ? `${label} ${locator.start}` : `${label}s ${locator.start}–${locator.end}`;
}

export function externalOriginalUrl(value?: string | null, pdfPage?: number | null): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    if (pdfPage && pdfPage > 0) url.hash = `page=${pdfPage}`;
    return url.href;
  } catch {
    return undefined;
  }
}
