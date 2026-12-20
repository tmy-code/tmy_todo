import { describe, expect, it } from 'vitest';
import { addRef, appendPurchase, barcodeError, insertPurchase, normalizeBarcode, preferredRef, refShopIds, refsForChoice, removePurchase, removeRef, updateRef } from './product-refs.ts';
import { makeRef } from './test-helpers.ts';

describe('barcode', () => {
  it('accepts empty and 8, 12, 13, 14 digits, ignoring spaces and dashes', () => {
    for (const ok of ['', '12345678', '123456789012', '4000000000000', '40000000000000', '4000 0000-00000']) expect(barcodeError(ok)).toBeNull();
    expect(normalizeBarcode('40 00-1')).toBe('40001');
  });
  it('refuses other lengths and letters', () => {
    for (const bad of ['1234567', '123456789', '400000000000a', '123456789012345']) expect(barcodeError(bad)).toMatch(/8, 12, 13 ou 14/);
  });
});

describe('purchases', () => {
  it('keeps the 12 newest and ignores an unknown reference', () => {
    let refs = [makeRef('A', { id: 'a' })];
    for (let i = 1; i <= 15; i++) refs = appendPurchase(refs, 'a', { at: i, shopId: null });
    expect(refs[0]!.purchases.map((p) => p.at)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(appendPurchase(refs, 'zz', { at: 99, shopId: null })).toEqual(refs);
    expect(removePurchase(refs, 'a', 15)[0]!.purchases).toHaveLength(11);
  });
  it('lists distinct shops, newest first, without nulls', () => {
    const r = makeRef('A', { purchases: [{ at: 1, shopId: 's1' }, { at: 2, shopId: null }, { at: 3, shopId: 's2' }, { at: 4, shopId: 's1' }] });
    expect(refShopIds(r)).toEqual(['s1', 's2']);
  });
});

describe('insertPurchase', () => {
  const purchases = (...ats: number[]) => ats.map((at) => ({ at, shopId: null }));
  it('inserts in date order and drops the oldest past 12', () => {
    const refs = [makeRef('A', { id: 'a', purchases: purchases(10, 30) })];
    expect(insertPurchase(refs, 'a', { at: 20, shopId: 's1' })[0]!.purchases.map((p) => p.at)).toEqual([10, 20, 30]);
    const full = [makeRef('A', { id: 'a', purchases: purchases(...Array.from({ length: 12 }, (_, i) => 10 + i)) })];
    expect(insertPurchase(full, 'a', { at: 50, shopId: null })[0]!.purchases.map((p) => p.at)).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 50]);
  });
  it('leaves refs unchanged when too old or unknown', () => {
    const full = [makeRef('A', { id: 'a', purchases: purchases(...Array.from({ length: 12 }, (_, i) => 10 + i)) })];
    expect(insertPurchase(full, 'a', { at: 1, shopId: null })).toBe(full);
    expect(insertPurchase(full, 'zz', { at: 99, shopId: null })).toBe(full);
  });
});

describe('choice order', () => {
  const refs = [
    makeRef('Zeta', { id: 'z', opinion: 'disliked', purchases: [{ at: 50, shopId: null }] }),
    makeRef('Beta', { id: 'b', purchases: [{ at: 10, shopId: null }] }),
    makeRef('Alpha', { id: 'a', opinion: 'liked', purchases: [{ at: 5, shopId: null }] }),
    makeRef('Gamma', { id: 'g', purchases: [{ at: 20, shopId: null }] }),
    makeRef('Delta', { id: 'd' }),
  ];
  it('puts liked first, then no opinion by latest purchase then name, then disliked', () => {
    expect(refsForChoice(refs).map((r) => r.id)).toEqual(['a', 'g', 'b', 'd', 'z']);
  });
  it('prefers the first one not disliked', () => {
    expect(preferredRef(refs)?.id).toBe('a');
    expect(preferredRef([refs[0]!])).toBeNull();
    expect(preferredRef([])).toBeNull();
  });
});

describe('edits', () => {
  it('adds, updates and removes, and refuses an eleventh reference', () => {
    let refs = addRef([], makeRef('A', { id: 'a' }));
    refs = updateRef(refs, 'a', { name: 'B', opinion: 'liked' });
    expect(refs[0]).toMatchObject({ name: 'B', opinion: 'liked' });
    expect(removeRef(refs, 'a')).toEqual([]);
    const full = Array.from({ length: 10 }, (_, i) => makeRef(`R${i}`, { id: `r${i}` }));
    expect(() => addRef(full, makeRef('X'))).toThrow('max-refs');
  });
});
