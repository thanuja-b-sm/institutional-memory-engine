import type { ComponentPropsWithoutRef } from 'react';
import { navigate } from '../../utils/workspaceRoute';

export type FollowRoute = (href: string, link: HTMLAnchorElement) => void;

export function RouteLink({ href, onClick, follow, ...props }: ComponentPropsWithoutRef<'a'> & { href: string; follow?: FollowRoute }) {
  return <a {...props} href={href} onClick={(event) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
      event.shiftKey || event.altKey || props.target || props.download !== undefined) return;
    event.preventDefault();
    if (follow) follow(href, event.currentTarget);
    else navigate(href);
  }} />;
}
