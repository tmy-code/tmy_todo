import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { listChanges, sameItem, trackItem, type Base, type ListEntry } from './notify-plan.ts';
import { watchCollection } from './notify-watch.ts';

const onList = { name: 'Lait', onList: true, listAddedAt: 1, listAddedBy: 'alice', checked: false };
type Docs = Record<string, Record<string, unknown>>;
type Snapshot = { docs: unknown[]; docChanges: () => unknown[] };

function watch(base: Base<ListEntry> | null) {
  let next: (s: Snapshot) => void = () => undefined;
  const events: string[] = [];
  let saved: Base<ListEntry> | null = base;
  const doc = (id: string, data: Record<string, unknown>) => ({ id, data: () => data });
  watchCollection<ListEntry>({
    collection: { onSnapshot: ((onNext: (s: Snapshot) => void) => { next = onNext; return () => undefined; }) as never },
    base,
    track: trackItem,
    same: sameItem,
    quietMs: 1000,
    save: (b) => { saved = b; events.push('save'); },
    send: async (from, to) => { events.push(`send ${JSON.stringify([...listChanges(from, to).keys()])}`); },
    log: (line) => events.push(line),
    onError: () => undefined,
  });
  return {
    events,
    saved: () => saved,
    first: (docs: Docs) => next({ docs: Object.entries(docs).map(([id, d]) => doc(id, d)), docChanges: () => [] }),
    change: (id: string, data: Record<string, unknown>, type = 'modified') => next({ docs: [], docChanges: () => [{ type, doc: doc(id, data) }] }),
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('saves a first sight silently', async () => {
  const w = watch(null);
  w.first({ i: onList });
  await vi.advanceTimersByTimeAsync(5000);
  expect(w.events).toEqual(['save']);
});

it('tells once what changed while it was stopped, saving before sending', async () => {
  const w = watch({});
  w.first({ i: onList });
  expect(w.events).toEqual([]);
  await vi.advanceTimersByTimeAsync(1000);
  expect(w.events).toEqual(['save', 'send ["alice"]']);
  const again = watch(w.saved());
  again.first({ i: onList });
  await vi.advanceTimersByTimeAsync(5000);
  expect(again.events).toEqual([]);
});

it('waits for a quiet time that ticking does not extend', async () => {
  const w = watch({});
  w.first({});
  w.change('i', onList, 'added');
  await vi.advanceTimersByTimeAsync(600);
  w.change('j', { ...onList, name: 'Pain' }, 'added');
  await vi.advanceTimersByTimeAsync(600);
  expect(w.events).toEqual([]);
  w.change('i', { ...onList, checked: true });
  await vi.advanceTimersByTimeAsync(400);
  expect(w.events).toEqual(['save', 'send ["alice"]']);
  expect(w.saved()?.['i']?.checked).toBe(true);
});

it('notices a document that disappeared, at start or later', async () => {
  const w = watch({ i: trackItem(undefined, onList) });
  w.first({});
  await vi.advanceTimersByTimeAsync(1000);
  expect(w.saved()).toEqual({});
  w.change('j', onList, 'added');
  w.change('j', onList, 'removed');
  await vi.advanceTimersByTimeAsync(1000);
  expect(w.saved()).toEqual({});
});
