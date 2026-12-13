import type { Aisle, Item, Shop } from './types.ts';
import { comparePriority, todayKey } from './priority.ts';
import { collator } from './text.ts';

export interface ShopSection {
  key: string;
  title: string;
  rows: Item[];
}

export const OTHER_AISLES = 'Autres rayons';
export const NO_SHOP_CHOSEN = 'Magasin non choisi';
export const TO_ORDER = 'À commander';

/** The shop's own order of aisles, kept to the aisles that still exist, then the aisles it does not know yet. */
export function effectiveAisleOrder(shop: Shop, aisles: Aisle[]): string[] {
  const known = new Set(aisles.map((a) => a.id));
  const own = shop.aisleOrder.filter((id, i) => known.has(id) && shop.aisleOrder.indexOf(id) === i);
  const seen = new Set(own);
  const missing = aisles
    .filter((a) => !seen.has(a.id))
    .sort((a, b) => a.defaultOrder - b.defaultOrder || collator.compare(a.name, b.name))
    .map((a) => a.id);
  return [...own, ...missing];
}

/** An item with no shop is available everywhere. */
export function availableIn(item: Item, shopId: string): boolean {
  return item.shopIds.length === 0 || item.shopIds.includes(shopId);
}

/** Unchecked rows first (urgent and due soon on top, then by name), then the checked ones in the order they were ticked. */
function sortRows(rows: Item[], today = todayKey()): Item[] {
  const open = rows.filter((r) => !r.checked).sort((a, b) => comparePriority(a, b, today) || collator.compare(a.name, b.name));
  const done = rows.filter((r) => r.checked).sort((a, b) => (a.checkedAt ?? 0) - (b.checkedAt ?? 0));
  return [...open, ...done];
}

function groupByAisle(rows: Item[], order: string[], aisles: Aisle[], keyPrefix: string): ShopSection[] {
  const names = new Map(aisles.map((a) => [a.id, a.name]));
  const sections: ShopSection[] = [];
  for (const id of order) {
    const inAisle = rows.filter((r) => r.aisleId === id);
    if (inAisle.length > 0) sections.push({ key: `${keyPrefix}${id}`, title: names.get(id) ?? OTHER_AISLES, rows: sortRows(inAisle) });
  }
  const known = new Set(order);
  const others = rows.filter((r) => r.aisleId === null || !known.has(r.aisleId));
  if (others.length > 0) sections.push({ key: `${keyPrefix}other`, title: OTHER_AISLES, rows: sortRows(others) });
  return sections;
}

/**
 * What to show in a shop: the items on the list that can be bought there, by aisle in the shop's own order, then the items
 * with no shop chosen under their own heading so nothing is forgotten. Aisles only exist in a physical shop: an online
 * shop lists its items under one heading. `remaining` counts the unticked rows;
 * `checkedHere` the rows ticked in this shop.
 */
export function shopSections(items: Item[], shop: Shop, aisles: Aisle[]): { sections: ShopSection[]; remaining: number; checkedHere: number } {
  const here = items.filter((i) => i.onList && availableIn(i, shop.id));
  const order = effectiveAisleOrder(shop, aisles);
  const chosen = here.filter((i) => i.shopIds.length > 0);
  const unchosen = here.filter((i) => i.shopIds.length === 0);
  const online = shop.kind === 'online';
  const sections = online
    ? chosen.length > 0 ? [{ key: 'toorder', title: TO_ORDER, rows: sortRows(chosen) }] : []
    : groupByAisle(chosen, order, aisles, '');
  const loose = online ? (unchosen.length > 0 ? [{ key: 'nochoice-all', title: NO_SHOP_CHOSEN, rows: sortRows(unchosen) }] : []) : groupByAisle(unchosen, order, aisles, 'nochoice-');
  if (loose.length > 0) {
    // One heading for all of them, their rows still grouped by aisle order.
    sections.push({ key: 'nochoice', title: NO_SHOP_CHOSEN, rows: loose.flatMap((s) => s.rows) });
  }
  return {
    sections,
    remaining: here.filter((i) => !i.checked).length,
    checkedHere: here.filter((i) => i.checked && i.checkedShopId === shop.id).length,
  };
}

/** How many unticked items are left to buy in each shop (an item with no shop counts in all of them). */
export function remainingByShop(items: Item[], shops: Shop[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const shop of shops) out[shop.id] = items.filter((i) => i.onList && !i.checked && availableIn(i, shop.id)).length;
  return out;
}

/** The whole list for the home screen, by default aisle order. */
export function homeSections(items: Item[], aisles: Aisle[]): ShopSection[] {
  const order = [...aisles].sort((a, b) => a.defaultOrder - b.defaultOrder || collator.compare(a.name, b.name)).map((a) => a.id);
  return groupByAisle(
    items.filter((i) => i.onList),
    order,
    aisles,
    '',
  );
}
