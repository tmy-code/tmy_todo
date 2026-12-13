/** Lower case, no accents, `œ` as `oe`, single spaces: what search and the item name key compare. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replaceAll('œ', 'oe')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Sorts French names the way a reader expects (accents and case do not matter). */
export const collator = new Intl.Collator('fr-FR', { sensitivity: 'base' });
