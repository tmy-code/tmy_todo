import { useEffect, useRef, type DependencyList } from 'react';

const SAVE_DELAY_MS = 800;
/** An inline field left by a tap closes this long after: closing at once moves the rows, and the tap would miss its button. */
export const CLOSE_DELAY_MS = 200;

/**
 * Saves an open form by itself: `save` runs shortly after the last change of `deps`, and at once when the screen is left or the
 * app goes to the background. It must write only what differs from its last call, so running it for nothing is free.
 */
export function useAutoSave(save: () => void, deps: DependencyList): void {
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => {
    const timer = setTimeout(() => latest.current(), SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, deps);
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') latest.current();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      latest.current();
    };
  }, []);
}
