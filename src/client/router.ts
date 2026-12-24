import { useLayoutEffect, useSyncExternalStore } from 'react';

// Hash routes ("#/vehicles/abc") need no server configuration and work from the offline cache.
function currentPath(): string {
  return window.location.hash.replace(/^#/, '') || '/';
}

export function useRoute(): string[] {
  const path = useSyncExternalStore(
    (listener) => {
      window.addEventListener('hashchange', listener);
      return () => window.removeEventListener('hashchange', listener);
    },
    currentPath,
  );
  return path.split('/').filter(Boolean);
}

let nextEntry = Date.now();
let entry = 0;
let target = 0;
const positions = new Map<number, number>();

/** Gives each history entry an id, notes how far the screen being left was scrolled, and finds where the next one opens. */
function onEntryChange(): void {
  positions.set(entry, window.scrollY);
  const known = (window.history.state as { entry?: number } | null)?.entry;
  entry = known ?? nextEntry++;
  if (known === undefined) window.history.replaceState({ entry }, '');
  target = positions.get(entry) ?? 0;
}

/** Call once, before the first render: a new screen opens at its top, Back returns to where the list was. */
export function initScroll(): void {
  window.history.scrollRestoration = 'manual';
  onEntryChange();
  // popstate also fires for a tapped link, and always before hashchange draws the new screen.
  window.addEventListener('popstate', onEntryChange);
}

export function useRouteScroll(route: string[]): void {
  const path = route.join('/');
  // shortcut: a screen that loads its rows after opening (Historique) returns to the top; restore after loading if it matters.
  useLayoutEffect(() => {
    // Braces matter: recent browsers return a promise from scrollTo, which React would take for a clean-up and crash.
    window.scrollTo(0, target);
  }, [path]);
}

export function navigate(path: string, { replace = false } = {}): void {
  if (replace) window.location.replace(`#${path}`);
  else window.location.hash = path;
}

export function goBack(fallback: string): void {
  if (window.history.length > 1) window.history.back();
  else navigate(fallback, { replace: true });
}
