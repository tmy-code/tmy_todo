import { describe, expect, it } from 'vitest';
import { MAX_CATALOGUE } from './limits.ts';
import { cataloguePatch, catalogueName } from './product-catalogue.ts';
import type { ProductCatalogue } from './types.ts';

const A = '3000000000001';
const B = '3000000000002';
const NAME = 'Marque Exemple 500 g';

function filled(n: number): ProductCatalogue {
  const cat: ProductCatalogue = {};
  for (let i = 0; i < n; i++) cat[String(4000000000000 + i)] = { name: `Produit ${i}`, at: 1000 + i };
  return cat;
}

describe('catalogueName', () => {
  it('finds a name, normalizing the barcode', () => {
    expect(catalogueName({ [A]: { name: NAME, at: 1 } }, A)).toBe(NAME);
    expect(catalogueName({ [A]: { name: NAME, at: 1 } }, '300 0000-000001')).toBe(NAME);
  });
  it('returns null for a missing barcode or catalogue', () => {
    expect(catalogueName({ [A]: { name: NAME, at: 1 } }, B)).toBeNull();
    expect(catalogueName(undefined, A)).toBeNull();
  });
  it('ignores malformed entries', () => {
    expect(catalogueName({ [A]: 'x' } as unknown as ProductCatalogue, A)).toBeNull();
    expect(catalogueName({ [A]: { name: '', at: 1 } }, A)).toBeNull();
    expect(catalogueName({ [A]: { name: 3, at: 1 } } as unknown as ProductCatalogue, A)).toBeNull();
  });
});

describe('cataloguePatch', () => {
  it('creates a new entry', () => {
    expect(cataloguePatch(undefined, A, NAME, 5, false)).toEqual({ barcode: A, entry: { name: NAME, at: 5 }, evict: [] });
  });
  it('is null when the cleaned name is the same', () => {
    expect(cataloguePatch({ [A]: { name: NAME, at: 1 } }, A, `  Marque   Exemple 500 g `, 5, true)).toBeNull();
  });
  it('keeps an existing entry without overwrite, replaces a different name with it', () => {
    const cat = { [A]: { name: NAME, at: 1 } };
    expect(cataloguePatch(cat, A, 'Autre nom', 5, false)).toBeNull();
    expect(cataloguePatch(cat, A, 'Autre nom', 5, true)).toEqual({ barcode: A, entry: { name: 'Autre nom', at: 5 }, evict: [] });
  });
  it('is null for an empty or invalid barcode and an empty name', () => {
    expect(cataloguePatch(undefined, '', NAME, 5, true)).toBeNull();
    expect(cataloguePatch(undefined, '1234567', NAME, 5, true)).toBeNull();
    expect(cataloguePatch(undefined, 'abcdefgh', NAME, 5, true)).toBeNull();
    expect(cataloguePatch(undefined, A, '   ', 5, true)).toBeNull();
  });
  it('normalizes spaces and dashes in the barcode', () => {
    expect(cataloguePatch(undefined, '300-0000 000001', NAME, 5, false)?.barcode).toBe(A);
  });
  it('cuts a long name to 80 characters', () => {
    expect(cataloguePatch(undefined, A, 'x'.repeat(120), 5, false)?.entry.name).toHaveLength(80);
  });
  it('evicts exactly the oldest entry when full', () => {
    const cat = filled(MAX_CATALOGUE);
    cat['4000000000007'] = { name: 'Le plus ancien', at: 1 };
    expect(cataloguePatch(cat, A, NAME, 5, false)?.evict).toEqual(['4000000000007']);
  });
  it('evicts nothing when updating an existing key of a full map', () => {
    const cat = filled(MAX_CATALOGUE);
    expect(cataloguePatch(cat, '4000000000003', 'Nouveau nom', 5, true)?.evict).toEqual([]);
  });
  it('evicts enough to get back to the limit', () => {
    const patch = cataloguePatch(filled(MAX_CATALOGUE + 5), A, NAME, 5, false);
    expect(patch?.evict).toHaveLength(6);
    expect(patch?.evict[0]).toBe('4000000000000');
  });
});
