import type { CollectionReference } from 'firebase-admin/firestore';
import type { Base } from './notify-plan.ts';

/**
 * Follows one collection and, once it has been quiet for `quietMs` after a relevant change, hands the last state told and the
 * current one to `send`. The new state is saved first: a notification is never sent twice, and a failed one is lost.
 */
export function watchCollection<T>(o: {
  collection: Pick<CollectionReference, 'onSnapshot'>;
  /** The last state told; null = never seen: silent baseline. */
  base: Base<T> | null;
  track(prev: T | undefined, data: Record<string, unknown>): T;
  same(a: T | undefined, b: T): boolean;
  quietMs: number;
  save(base: Base<T>): void;
  send(from: Base<T>, to: Base<T>): Promise<void>;
  log(line: string): void;
  onError(e: unknown): void;
}): void {
  let base = o.base;
  let seen: Base<T> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  // Only the code: a message could quote data.
  const failed = (e: unknown) => o.log(`notification failed: ${(e as NodeJS.ErrnoException).code ?? (e as Error).name}`);

  async function flush(): Promise<void> {
    const from = base!;
    const to = { ...seen! };
    base = to;
    try {
      o.save(to);
      await o.send(from, to);
    } catch (e) {
      failed(e);
    }
  }

  function restart(): void {
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), o.quietMs);
  }

  o.collection.onSnapshot((snapshot) => {
    if (!seen) {
      seen = {};
      for (const doc of snapshot.docs) seen[doc.id] = o.track(base?.[doc.id], doc.data());
      if (!base) {
        base = { ...seen };
        try {
          o.save(base);
        } catch (e) {
          failed(e);
        }
        return;
      }
      const told = base;
      const current = seen;
      if (Object.keys({ ...told, ...current }).some((id) => !current[id] || !o.same(told[id], current[id]))) restart();
      return;
    }
    let changed = false;
    for (const { type, doc } of snapshot.docChanges()) {
      if (type === 'removed') {
        delete seen[doc.id];
        changed = true;
        continue;
      }
      const next = o.track(seen[doc.id], doc.data());
      if (!o.same(seen[doc.id], next)) changed = true;
      seen[doc.id] = next;
    }
    if (changed) restart();
  }, o.onError);
}
