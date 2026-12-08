import type { EvidenceReference } from '../types/memory';

export function locatorLabel({ locator, pageNumber }: Pick<EvidenceReference, 'locator' | 'pageNumber'>): string {
  if (!locator) return pageNumber ? `Page ${pageNumber}` : '';
  const label = { page: 'Page', line: 'Line', record: 'Record' }[locator.kind];
  return locator.start === locator.end ? `${label} ${locator.start}` : `${label}s ${locator.start}–${locator.end}`;
}
