import type { ComponentProps, MouseEvent } from 'react';
import { createElement, useSyncExternalStore } from 'react';

function subscribe(onChange: () => void) {
  window.addEventListener('popstate', onChange);
  return () => window.removeEventListener('popstate', onChange);
}

/** The path of the page on screen; re-renders on Back, Forward and `navigate`. */
export function usePathname(): string {
  return useSyncExternalStore(subscribe, () => location.pathname);
}

/** Opens a page of the app without loading the document again. */
export function navigate(to: string) {
  if (to === location.pathname + location.search) return;
  history.pushState(null, '', to);
  // pushState fires no event of its own
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** A plain left click is ours; a click with a modifier or another button opens a tab or a window. */
export function shouldHandleClick(
  event: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'defaultPrevented'>,
): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    !event.defaultPrevented
  );
}

/** A link to a page of the app. */
export function Link({ onClick, ...props }: ComponentProps<'a'> & { href: string }) {
  return createElement('a', {
    ...props,
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      onClick?.(event);
      if (!shouldHandleClick(event)) return;
      event.preventDefault();
      // the attribute rather than the prop: onClick may have just refreshed it
      navigate(event.currentTarget.getAttribute('href')!);
    },
  });
}
