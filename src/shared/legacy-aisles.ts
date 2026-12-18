import type { Item, Shop } from './types.ts';

export interface LegacyAislePlan {
  aisleIds: string[];
  itemIds: string[];
  shopIds: string[];
}

/** Old data the app can see: an item with a non-null aisleId, or a shop with a non-empty aisleOrder. */
export function hasLegacyAisles(items: Item[], shops: Shop[]): boolean {
  return items.some((i) => i.aisleId != null) || shops.some((s) => (s.aisleOrder ?? []).length > 0);
}

/** What the one-time cleanup touches: the old rayon documents, the items with an old rayon, the shops with an old order. */
export function legacyAislePlan(items: Item[], shops: Shop[], aisleDocIds: string[]): LegacyAislePlan {
  return {
    aisleIds: [...aisleDocIds],
    itemIds: items.filter((i) => i.aisleId != null).map((i) => i.id),
    shopIds: shops.filter((s) => (s.aisleOrder ?? []).length > 0).map((s) => s.id),
  };
}

export function isEmptyPlan(plan: LegacyAislePlan): boolean {
  return plan.aisleIds.length === 0 && plan.itemIds.length === 0 && plan.shopIds.length === 0;
}
