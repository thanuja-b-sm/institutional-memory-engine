import type { ComponentPropsWithoutRef } from 'react';
import { navigate } from '../../utils/workspaceRoute';

export function RouteLink({ href, onClick, ...props }: ComponentPropsWithoutRef<'a'> & { href: string }) {
  return <a {...props} href={href} onClick={(event) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
      event.shiftKey || event.altKey || props.target || props.download !== undefined) return;
    event.preventDefault();
    navigate(href);
  }} />;
}
