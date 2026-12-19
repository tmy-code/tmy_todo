import { MAX_CATALOGUE, REF_NAME_MAX } from './limits.ts';
import { barcodeError, normalizeBarcode } from './product-refs.ts';
import type { CatalogueEntry, ProductCatalogue } from './types.ts';

function cleanName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, REF_NAME_MAX).trim();
}

function usableName(entry: unknown): string | null {
  if (typeof entry !== 'object' || entry === null) return null;
  const name = (entry as { name?: unknown }).name;
  return typeof name === 'string' && name.trim() !== '' ? name : null;
}

/** The catalogue name of a barcode, or null (no entry, or an entry with no usable name). */
export function catalogueName(cat: ProductCatalogue | undefined, barcode: string): string | null {
  const code = normalizeBarcode(barcode);
  if (!cat || code === '' || !Object.hasOwn(cat, code)) return null;
  return usableName(cat[code]);
}

export interface CataloguePatch {
  barcode: string;
  entry: CatalogueEntry;
  evict: string[];
}

/**
 * What to write so that `barcode` is known as `name`.
 * - overwrite false (Open Food Facts): null if the barcode already has an entry.
 * - overwrite true (the user's saved name): replaces a different name.
 * Null when the barcode is empty or invalid, the name is empty, or the entry already has the same name.
 */
export function cataloguePatch(cat: ProductCatalogue | undefined, barcode: string, name: string, now: number, overwrite: boolean): CataloguePatch | null {
  const code = normalizeBarcode(barcode);
  if (code === '' || barcodeError(code) !== null) return null;
  const clean = cleanName(name);
  if (clean === '') return null;
  const map = cat ?? {};
  const known = Object.hasOwn(map, code);
  if (known) {
    if (!overwrite) return null;
    const current = usableName(map[code]);
    if (current !== null && cleanName(current) === clean) return null;
  }
  let evict: string[] = [];
  const over = known ? 0 : Math.max(0, Object.keys(map).length + 1 - MAX_CATALOGUE);
  if (over > 0) {
    const at = (k: string): number => {
      const v = (map[k] as { at?: unknown } | null)?.at;
      return typeof v === 'number' && Number.isFinite(v) ? v : -Infinity;
    };
    evict = Object.keys(map)
      .sort((a, b) => (at(a) === at(b) ? (a < b ? -1 : 1) : at(a) < at(b) ? -1 : 1))
      .slice(0, over);
  }
  return { barcode: code, entry: { name: clean, at: now }, evict };
}
