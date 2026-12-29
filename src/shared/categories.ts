import { collator } from './text.ts';
import { preferredRef, wantedRef } from './product-refs.ts';
import type { Item } from './types.ts';

export function isCategory(i: Pick<Item, 'kind'>): boolean {
  return i.kind === 'category';
}

/** The categories, by name. */
export function categoriesOf(items: Item[]): Item[] {
  return items.filter(isCategory).sort((a, b) => collator.compare(a.name, b.name));
}

/** The articles that belong to a category. */
export function categoryMembers(items: Item[], categoryId: string): Item[] {
  return items.filter((i) => !isCategory(i) && (i.categoryIds ?? []).includes(categoryId));
}

/** The articles of a category in the order to propose them: never bought first (by name), then the longest ago, then by name. */
export function choiceRows(items: Item[], categoryId: string): Item[] {
  return categoryMembers(items, categoryId).sort((a, b) => {
    if (a.lastBoughtAt === null && b.lastBoughtAt !== null) return -1;
    if (a.lastBoughtAt !== null && b.lastBoughtAt === null) return 1;
    return (a.lastBoughtAt ?? 0) - (b.lastBoughtAt ?? 0) || collator.compare(a.name, b.name);
  });
}

export const DAY = 86_400_000;

export function dayStart(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** "Acheté il y a 3 j" and so on; "Jamais acheté" for null. Counted in calendar days. */
export function formatSince(ms: number | null, now: number): string {
  if (ms === null) return 'Jamais acheté';
  const days = Math.max(0, Math.round((dayStart(now) - dayStart(ms)) / DAY));
  if (days === 0) return 'Acheté aujourd’hui';
  if (days === 1) return 'Acheté hier';
  if (days < 14) return `Acheté il y a ${days} j`;
  if (days < 63) return `Acheté il y a ${Math.floor(days / 7)} sem.`;
  if (days < 365) return `Acheté il y a ${Math.min(11, Math.max(2, Math.floor(days / 30)))} mois`;
  return 'Acheté il y a plus d’un an';
}

/** The category ids of an article that still exist. A deleted category is ignored, never rewritten. */
export function knownCategoryIds(item: Item, items: Item[]): string[] {
  const known = new Set(categoriesOf(items).map((c) => c.id));
  return (item.categoryIds ?? []).filter((id) => known.has(id));
}

export function itemHref(item: Pick<Item, 'id' | 'kind'>): string {
  return item.kind === 'category' ? `#/categorie/${item.id}` : `#/article/${item.id}`;
}

/** The line under an item's name: the exact product wanted, else the usual one (or the brand), then the quantity. */
export function subLine(item: Item): string {
  const wanted = wantedRef(item);
  const usual = preferredRef(item.refs ?? []);
  const first = wanted ? `Ce produit : ${wanted.name}` : usual ? `D’habitude : ${usual.name}` : item.brand;
  return [first, item.quantity].filter(Boolean).join(' · ');
}
