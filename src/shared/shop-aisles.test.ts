import { describe, expect, it } from 'vitest';
import { aisleNameTaken, aislePickerShops, reorderedAisles, renamedAisle, sameAisleMap, setAisleFor, withAisle, withoutAisle } from './shop-aisles.ts';
import { makeShop } from './test-helpers.ts';

const aisles = [
  { id: 'a', name: 'Fruits' },
  { id: 'b', name: 'Crèmerie' },
  { id: 'c', name: 'Épicerie' },
];

describe('aisleNameTaken', () => {
  it('ignores case and accents', () => {
    expect(aisleNameTaken(aisles, 'CREMERIE')).toBe(true);
    expect(aisleNameTaken(aisles, ' epicerie ')).toBe(true);
    expect(aisleNameTaken(aisles, 'Boissons')).toBe(false);
  });
  it('lets a rayon keep its own name', () => {
    expect(aisleNameTaken(aisles, 'fruits', 'a')).toBe(false);
    expect(aisleNameTaken(aisles, 'fruits', 'b')).toBe(true);
  });
});

describe('withAisle, renamedAisle, withoutAisle', () => {
  it('appends at the end', () => {
    expect(withAisle(aisles, { id: 'd', name: 'Frais' }).map((a) => a.id)).toEqual(['a', 'b', 'c', 'd']);
  });
  it('renames with a trimmed name', () => {
    expect(renamedAisle(aisles, 'b', '  Frais ')[1]).toEqual({ id: 'b', name: 'Frais' });
  });
  it('removes one', () => {
    expect(withoutAisle(aisles, 'b').map((a) => a.id)).toEqual(['a', 'c']);
  });
});

describe('reorderedAisles', () => {
  it('follows ids, drops unknown ones', () => {
    expect(reorderedAisles(aisles, ['c', 'zz', 'a', 'b']).map((a) => a.id)).toEqual(['c', 'a', 'b']);
  });
  it('keeps a rayon missing from ids, at the end', () => {
    expect(reorderedAisles(aisles, ['c', 'a']).map((a) => a.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('aislePickerShops', () => {
  const withAisles = { aisles };
  const shops = [
    makeShop('s1', withAisles),
    makeShop('s2', withAisles),
    makeShop('s3'),
    makeShop('s4', { ...withAisles, kind: 'online' }),
    makeShop('s5', { ...withAisles, archived: true }),
  ];
  it('shows every store with rayons when no shop is chosen', () => {
    expect(aislePickerShops(shops, []).map((s) => s.id)).toEqual(['s1', 's2']);
  });
  it('shows only the chosen ones, archived included', () => {
    expect(aislePickerShops(shops, ['s2', 's3', 's4', 's5']).map((s) => s.id)).toEqual(['s2', 's5']);
  });
});

describe('sameAisleMap and setAisleFor', () => {
  it('compares maps', () => {
    expect(sameAisleMap({ a: '1' }, { a: '1' })).toBe(true);
    expect(sameAisleMap({ a: '1' }, { a: '2' })).toBe(false);
    expect(sameAisleMap({ a: '1' }, {})).toBe(false);
  });
  it('sets and clears without changing the original', () => {
    const map = { a: '1' };
    expect(setAisleFor(map, 'b', '2')).toEqual({ a: '1', b: '2' });
    expect(setAisleFor(map, 'a', null)).toEqual({});
    expect(map).toEqual({ a: '1' });
  });
});
