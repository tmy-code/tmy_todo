import { describe, expect, it } from 'vitest';
import { nameFromLookup } from './product-lookup.ts';

describe('nameFromLookup', () => {
  it('puts the first brand before the product name, preferring the French name', () => {
    expect(nameFromLookup({ status: 1, product: { product_name_fr: 'Biscuits  exemple ', product_name: 'Example biscuits', brands: 'Marque Exemple, Groupe Exemple' } })).toBe(
      'Marque Exemple Biscuits exemple',
    );
  });
  it('keeps the product name alone when there is no brand or the brand is already in it', () => {
    expect(nameFromLookup({ status: 1, product: { product_name: 'Lait demi-écrémé' } })).toBe('Lait demi-écrémé');
    expect(nameFromLookup({ status: 1, product: { product_name: 'Marque Exemple lait', brands: 'marque exemple' } })).toBe('Marque Exemple lait');
  });
  it('returns null for an unknown product or an answer without a name', () => {
    expect(nameFromLookup({ status: 0, status_verbose: 'product not found' })).toBeNull();
    expect(nameFromLookup({ status: 1, product: { brands: 'Marque Exemple' } })).toBeNull();
    expect(nameFromLookup(null)).toBeNull();
    expect(nameFromLookup('oops')).toBeNull();
  });
  it('cuts a long name to 80 characters', () => {
    const name = nameFromLookup({ status: 1, product: { product_name: 'x'.repeat(120) } });
    expect(name).toHaveLength(80);
  });
});
