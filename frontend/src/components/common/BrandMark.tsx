import { LibraryBig } from 'lucide-react';

export function BrandMark() {
  return (
    <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-[10px] border border-link/25 bg-link/10 text-link">
      <LibraryBig className="size-5" strokeWidth={1.75} />
    </span>
  );
}
