import type { Item, Shop } from './types.ts';
import { comparePriority, todayKey } from './priority.ts';
import { collator } from './text.ts';

export interface ShopSection {
  key: string;
  title: string;
  rows: Item[];
}

export const NO_AISLE = 'Sans rayon';
export const TO_BUY = 'À acheter';
export const NO_SHOP_CHOSEN = 'Magasin non choisi';
export const TO_ORDER = 'À commander';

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

/** The rows by the shop's own rayons in their order, then the rows with no (or an unknown) rayon. A shop with no rayons gives one section. */
function aisleSections(rows: Item[], shop: Shop, keyPrefix: string): ShopSection[] {
  if (rows.length === 0) return [];
  if (shop.aisles.length === 0) return [{ key: `${keyPrefix}all`, title: TO_BUY, rows: sortRows(rows) }];
  const sections: ShopSection[] = [];
  for (const aisle of shop.aisles) {
    const inAisle = rows.filter((r) => r.aisleByShop?.[shop.id] === aisle.id);
    if (inAisle.length > 0) sections.push({ key: `${keyPrefix}${aisle.id}`, title: aisle.name, rows: sortRows(inAisle) });
  }
  const known = new Set(shop.aisles.map((a) => a.id));
  const others = rows.filter((r) => {
    const id = r.aisleByShop?.[shop.id];
    return id === undefined || !known.has(id);
  });
  if (others.length > 0) sections.push({ key: `${keyPrefix}none`, title: NO_AISLE, rows: sortRows(others) });
  return sections;
}

/**
 * What to show in a shop: the items on the list that can be bought there, by rayon in the shop's own order, then the items
 * with no shop chosen under their own heading so nothing is forgotten. Rayons only exist in a physical shop: an online
 * shop lists its items under one heading. `remaining` counts the unticked rows;
 * `checkedHere` the rows ticked in this shop.
 */
export function shopSections(items: Item[], shop: Shop): { sections: ShopSection[]; remaining: number; checkedHere: number } {
  const here = items.filter((i) => i.onList && availableIn(i, shop.id));
  const chosen = here.filter((i) => i.shopIds.length > 0);
  const unchosen = here.filter((i) => i.shopIds.length === 0);
  const online = shop.kind === 'online';
  const sections = online
    ? chosen.length > 0 ? [{ key: 'toorder', title: TO_ORDER, rows: sortRows(chosen) }] : []
    : aisleSections(chosen, shop, '');
  const loose = online ? (unchosen.length > 0 ? [{ key: 'nochoice-all', title: NO_SHOP_CHOSEN, rows: sortRows(unchosen) }] : []) : aisleSections(unchosen, shop, 'nochoice-');
  if (loose.length > 0) {
    // One heading for all of them, their rows still grouped by rayon order.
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

/** The shops worth opening: something left to buy there, or articles ticked there whose shopping is not finished yet. */
export function shopsWithItems(items: Item[], shops: Shop[]): Shop[] {
  return shops.filter((shop) => items.some((i) => i.onList && (i.checked ? i.checkedShopId === shop.id : availableIn(i, shop.id))));
}

/** The home list: items on the list, unchecked first by priority then name, checked ones in tick order. */
export function homeRows(items: Item[]): Item[] {
  return sortRows(items.filter((i) => i.onList));
}
