import type { Item, ProductRef } from './types.ts';
import { refsForChoice } from './product-refs.ts';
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

/** One suggestion of the quick add: an article or a category (`ref` null), or one exact product of an article. */
export interface Suggestion {
  item: Item;
  ref: ProductRef | null;
}

/** Products shown under the best article when what is typed names none of them. */
const USUAL_REFS = 2;

/** The suggestions at every level, best first. Typed words that name a product put it before its article; otherwise only the
 *  best article shows its usual products, so the other articles keep their place. */
export function suggestLevels(items: Item[], query: string, limit = 6): Suggestion[] {
  const qWords = words(normalize(query));
  const found = suggest(items, query, limit);
  // The article typed in full, even when it is ranked lower for being on the list already.
  const best = exactMatch(found, query) ?? found[0];
  return found
    .flatMap((item): Suggestion[] => {
      const refs = refsForChoice(item.refs ?? []);
      const nameWords = words(item.nameKey);
      const beyondName = qWords.filter((w) => !nameWords.some((n) => n.startsWith(w)));
      const named = beyondName.length === 0 ? [] : refs.filter((r) => beyondName.every((w) => words(normalize(r.name)).some((n) => n.startsWith(w))));
      const usual = beyondName.length === 0 && item === best ? refs.filter((r) => r.opinion !== 'disliked').slice(0, USUAL_REFS) : [];
      const row = (ref: ProductRef | null): Suggestion => ({ item, ref });
      return [...named.map(row), row(null), ...usual.map(row)];
    })
    .slice(0, limit);
}

/** The item whose name is exactly what is typed (accents and case ignored), if any. */
export function exactMatch(items: Item[], query: string): Item | undefined {
  const q = normalize(query);
  if (q === '') return undefined;
  return items.find((item) => item.nameKey === q);
}
