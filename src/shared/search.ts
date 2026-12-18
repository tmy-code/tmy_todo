import type { Item } from './types.ts';
import { collator, normalize } from './text.ts';

function words(s: string): string[] {
  return s === '' ? [] : s.split(' ');
}

/** The best (lowest) rank of an item for a query, or null when it does not match. */
function rank(item: Item, q: string, qWords: string[]): number | null {
  const nameWords = words(item.nameKey);
  const brandWords = words(normalize(item.brand));
  const inName = qWords.every((w) => nameWords.some((n) => n.startsWith(w)));
  if (item.nameKey.startsWith(q)) return 0;
  if (inName) return 1;
  const refWords = (item.refs ?? []).flatMap((r) => words(normalize(r.name)));
  const inBoth = qWords.every((w) => nameWords.some((n) => n.startsWith(w)) || brandWords.some((b) => b.startsWith(w)) || refWords.some((r) => r.startsWith(w)));
  return inBoth ? 2 : null;
}

/** Items matching what is typed, best first: name starts with it, then word prefixes of the name, then the brand. */
export function suggest(items: Item[], query: string, limit = 6): Item[] {
  const q = normalize(query);
  if (q === '') return [];
  const qWords = words(q);
  const ranked: { item: Item; rank: number }[] = [];
  for (const item of items) {
    const r = rank(item, q, qWords);
    if (r !== null) ranked.push({ item, rank: r });
  }
  ranked.sort(
    (a, b) =>
      a.rank - b.rank ||
      Number(a.item.onList) - Number(b.item.onList) ||
      b.item.useCount - a.item.useCount ||
      collator.compare(a.item.name, b.item.name),
  );
  return ranked.slice(0, limit).map((r) => r.item);
}

/** The item whose name is exactly what is typed (accents and case ignored), if any. */
export function exactMatch(items: Item[], query: string): Item | undefined {
  const q = normalize(query);
  if (q === '') return undefined;
  return items.find((item) => item.nameKey === q);
}
