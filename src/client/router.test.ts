import { expect, it, vi } from 'vitest';
import { initScroll, useRouteScroll } from './router.ts';

vi.mock('react', () => ({ useLayoutEffect: (run: () => unknown) => expect(run()).toBeUndefined(), useSyncExternalStore: vi.fn() }));

it('opens a new screen at its top and returns to the old position on Back', () => {
  let popstate = () => {};
  const scrollTo = vi.fn(() => Promise.resolve());
  const history = { state: null as unknown, scrollRestoration: 'auto', replaceState: (s: unknown) => { history.state = s; } };
  vi.stubGlobal('window', { scrollY: 0, scrollTo, history, addEventListener: (_: string, fn: () => void) => { popstate = fn; } });
  initScroll();
  const list = history.state;

  Object.assign(window, { scrollY: 516 });
  history.state = null; // a tapped link
  popstate();
  useRouteScroll(['article', 'a']);
  expect(scrollTo).toHaveBeenLastCalledWith(0, 0);

  Object.assign(window, { scrollY: 40 });
  history.state = list; // Back
  popstate();
  useRouteScroll(['articles']);
  expect(scrollTo).toHaveBeenLastCalledWith(0, 516);
  vi.unstubAllGlobals();
});
