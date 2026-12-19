import { LOOKUP_FIELDS, nameFromLookup } from '../shared/product-lookup.ts';

export type LookupResult = { name: string } | 'unknown' | 'failed';

/**
 * Asks Open Food Facts for a product's name (ADR 0009). Only the barcode is sent.
 * 'unknown': the database has no name for it; 'failed': offline, slow (5 s) or an error, so the form stays as typed.
 */
export async function lookupProductName(barcode: string): Promise<LookupResult> {
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}?fields=${LOOKUP_FIELDS}`, {
      signal: AbortSignal.timeout(5000),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    // An unknown product answers 404 with a JSON body (status 0).
    if (!res.ok && res.status !== 404) return 'failed';
    const name = nameFromLookup(await res.json());
    return name ? { name } : 'unknown';
  } catch {
    return 'failed';
  }
}
