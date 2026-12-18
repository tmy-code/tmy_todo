import type { Shop, ShopAisle } from './types.ts';
import { normalize } from './text.ts';

export const AISLE_NAME_MAX = 40;
export const AISLES_PER_SHOP_MAX = 60;

/** Whether another rayon of the shop already has this name (case and accents ignored). */
export function aisleNameTaken(aisles: ShopAisle[], name: string, exceptId?: string): boolean {
  const key = normalize(name);
  return aisles.some((a) => a.id !== exceptId && normalize(a.name) === key);
}

/** The rayons with a new one at the end. */
export function withAisle(aisles: ShopAisle[], aisle: ShopAisle): ShopAisle[] {
  return [...aisles, aisle];
}

export function renamedAisle(aisles: ShopAisle[], id: string, name: string): ShopAisle[] {
  return aisles.map((a) => (a.id === id ? { ...a, name: name.trim() } : a));
}

export function withoutAisle(aisles: ShopAisle[], id: string): ShopAisle[] {
  return aisles.filter((a) => a.id !== id);
}

/** `ids` first in that order (unknown ids dropped), then any rayon not in `ids` (added meanwhile on the other phone). */
export function reorderedAisles(aisles: ShopAisle[], ids: string[]): ShopAisle[] {
  const byId = new Map(aisles.map((a) => [a.id, a]));
  const out: ShopAisle[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const aisle = byId.get(id);
    if (aisle && !seen.has(id)) {
      out.push(aisle);
      seen.add(id);
    }
  }
  for (const a of aisles) if (!seen.has(a.id)) out.push(a);
  return out;
}

/** Shops whose "Rayon chez X" picker the item form shows: kind 'store', aisles.length > 0, not archived (unless chosen),
 *  and chosen in `shopIds` — or every such shop when `shopIds` is empty (an article with no shop is available everywhere). */
export function aislePickerShops(shops: Shop[], shopIds: string[]): Shop[] {
  return shops.filter(
    (s) =>
      s.kind === 'store' &&
      s.aisles.length > 0 &&
      (!s.archived || shopIds.includes(s.id)) &&
      (shopIds.length === 0 || shopIds.includes(s.id)),
  );
}

export function sameAisleMap(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

/** Sets or clears (aisleId null) one shop's entry, returning a new map. */
export function setAisleFor(map: Record<string, string>, shopId: string, aisleId: string | null): Record<string, string> {
  const next = { ...map };
  if (aisleId === null) delete next[shopId];
  else next[shopId] = aisleId;
  return next;
}
