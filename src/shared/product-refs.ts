import { MAX_PURCHASES, MAX_REFS } from './limits.ts';
import { collator } from './text.ts';
import type { Item, ProductRef, RefPurchase } from './types.ts';

/** A barcode as typed: spaces and dashes removed. */
export function normalizeBarcode(s: string): string {
  return s.replace(/[\s-]/g, '');
}

/** Null when the barcode is empty or has 8, 12, 13 or 14 digits (checked after `normalizeBarcode`). */
export function barcodeError(s: string): string | null {
  const code = normalizeBarcode(s);
  if (code === '') return null;
  return /^\d+$/.test(code) && [8, 12, 13, 14].includes(code.length) ? null : 'Un code-barres compte 8, 12, 13 ou 14 chiffres.';
}

export function addRef(refs: ProductRef[], ref: ProductRef): ProductRef[] {
  if (refs.length >= MAX_REFS) throw new Error('max-refs');
  return [...refs, ref];
}

export function updateRef(refs: ProductRef[], id: string, patch: Partial<Omit<ProductRef, 'id'>>): ProductRef[] {
  return refs.map((r) => (r.id === id ? { ...r, ...patch } : r));
}

export function removeRef(refs: ProductRef[], id: string): ProductRef[] {
  return refs.filter((r) => r.id !== id);
}

/** Adds a purchase to a reference, keeping the newest MAX_PURCHASES. An unknown id leaves the list unchanged. */
export function appendPurchase(refs: ProductRef[], refId: string, p: RefPurchase): ProductRef[] {
  return refs.map((r) => (r.id === refId ? { ...r, purchases: [...r.purchases, p].slice(-MAX_PURCHASES) } : r));
}

/** Inserts a purchase in date order (oldest first), keeping the newest MAX_PURCHASES. Older than all kept: dropped. Unknown id: unchanged. */
export function insertPurchase(refs: ProductRef[], refId: string, p: RefPurchase): ProductRef[] {
  const r = refs.find((x) => x.id === refId);
  if (!r) return refs;
  const kept = [...r.purchases, p].sort((x, y) => x.at - y.at).slice(-MAX_PURCHASES);
  return kept.includes(p) ? refs.map((x) => (x === r ? { ...r, purchases: kept } : x)) : refs;
}

export function removePurchase(refs: ProductRef[], refId: string, at: number): ProductRef[] {
  return refs.map((r) => (r.id === refId ? { ...r, purchases: r.purchases.filter((p) => p.at !== at) } : r));
}

export function lastPurchase(ref: ProductRef): RefPurchase | null {
  let last: RefPurchase | null = null;
  for (const p of ref.purchases) if (!last || p.at >= last.at) last = p;
  return last;
}

/** The shops where a reference was bought: distinct, newest first, purchases with no shop left out. */
export function refShopIds(ref: ProductRef): string[] {
  const ids: string[] = [];
  for (const p of [...ref.purchases].sort((a, b) => b.at - a.at)) if (p.shopId && !ids.includes(p.shopId)) ids.push(p.shopId);
  return ids;
}

const OPINION_GROUP = { liked: 0, disliked: 2 } as const;

/** Liked first, then no opinion, then disliked; inside each group the latest purchase first, then by name. */
export function refsForChoice(refs: ProductRef[]): ProductRef[] {
  const group = (r: ProductRef) => (r.opinion ? OPINION_GROUP[r.opinion] : 1);
  return [...refs].sort(
    (a, b) => group(a) - group(b) || (lastPurchase(b)?.at ?? 0) - (lastPurchase(a)?.at ?? 0) || collator.compare(a.name, b.name),
  );
}

/** The exact reference asked for this time, while the article is on the list. A deleted reference is ignored. */
export function wantedRef(item: Pick<Item, 'onList' | 'refs' | 'wantedRefId'>): ProductRef | null {
  if (!item.onList || !item.wantedRefId) return null;
  return (item.refs ?? []).find((r) => r.id === item.wantedRefId) ?? null;
}

/** The reference to buy again: the first of `refsForChoice` that was not disliked. */
export function preferredRef(refs: ProductRef[]): ProductRef | null {
  return refsForChoice(refs).find((r) => r.opinion !== 'disliked') ?? null;
}
