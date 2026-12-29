import { describe, expect, it } from 'vitest';
import { exactMatch, suggest, suggestLevels } from './search.ts';
import { makeItem, makeRef } from './test-helpers.ts';

describe('suggest', () => {
  const items = [
    makeItem('Crème fraîche', { id: 'a', useCount: 3 }),
    makeItem('Crevettes', { id: 'b', useCount: 9 }),
    makeItem('Lait de coco', { id: 'c' }),
    makeItem('Chocolat au lait', { id: 'd' }),
    makeItem('Pâtes', { id: 'e', brand: 'Barilla' }),
  ];

  it('returns nothing for an empty query', () => {
    expect(suggest(items, '')).toEqual([]);
    expect(suggest(items, '   ')).toEqual([]);
  });

  it('ignores accents and case', () => {
    expect(suggest(items, 'CREME').map((i) => i.id)).toEqual(['a']);
    expect(suggest(items, 'pates').map((i) => i.id)).toEqual(['e']);
  });

  it('matches every word as a prefix of some word of the name', () => {
    expect(suggest(items, 'lait co').map((i) => i.id)).toEqual(['c']);
    expect(suggest(items, 'au lai').map((i) => i.id)).toEqual(['d']);
  });

  it('matches the brand when the name does not', () => {
    expect(suggest(items, 'baril').map((i) => i.id)).toEqual(['e']);
    expect(suggest(items, 'pates bar').map((i) => i.id)).toEqual(['e']);
  });

  it('ranks a name that starts with the query before a word match, then the brand', () => {
    expect(suggest(items, 'lait').map((i) => i.id)).toEqual(['c', 'd']);
    const withBrand = [makeItem('Biscuits', { id: 'x', brand: 'Lait Cie' }), makeItem('Un lait', { id: 'y' })];
    expect(suggest(withBrand, 'lait').map((i) => i.id)).toEqual(['y', 'x']);
  });

  it('puts items not on the list first among equals, then the most used', () => {
    const list = [
      makeItem('Pomme', { id: 'p1', onList: true, useCount: 50 }),
      makeItem('Pomme de terre', { id: 'p2', useCount: 1 }),
      makeItem('Pommes rouges', { id: 'p3', useCount: 5 }),
    ];
    expect(suggest(list, 'pomm').map((i) => i.id)).toEqual(['p3', 'p2', 'p1']);
  });

  it('respects the limit', () => {
    const many = Array.from({ length: 10 }, (_, i) => makeItem(`Pain ${i}`, { id: `x${i}` }));
    expect(suggest(many, 'pain')).toHaveLength(6);
    expect(suggest(many, 'pain', 3)).toHaveLength(3);
  });
});

describe('exactMatch', () => {
  const items = [makeItem('Crème fraîche', { id: 'a' })];
  it('finds a name typed without accents', () => {
    expect(exactMatch(items, ' creme  fraiche ')?.id).toBe('a');
  });
  it('does not match a prefix or an empty query', () => {
    expect(exactMatch(items, 'creme')).toBeUndefined();
    expect(exactMatch(items, '')).toBeUndefined();
  });
});

describe('suggest with references', () => {
  it('matches the words of a reference name at rank 2, after the name and the brand', () => {
    const byName = makeItem('Brioche', { id: 'n' });
    const byRef = makeItem('Gâteau', { id: 'r', refs: [makeRef('Brioche tressée Exemple')] });
    expect(suggest([byRef, byName], 'tress').map((i) => i.id)).toEqual(['r']);
    expect(suggest([byRef, byName], 'brioche').map((i) => i.id)).toEqual(['n', 'r']);
  });
});

describe('suggestLevels', () => {
  const brioche = makeItem('Brioche', {
    refs: [
      makeRef('Marque Exemple 500 g', { id: 'r1', opinion: 'liked' }),
      makeRef('Tressée Test', { id: 'r2' }),
      makeRef('Sèche Test', { id: 'r3', opinion: 'disliked' }),
      makeRef('Quatrième Test', { id: 'r4' }),
    ],
  });
  const all = [brioche, makeItem('Brie'), makeItem('Brunch', { kind: 'category' })];
  const rows = (q: string) => suggestLevels(all, q).map((s) => [s.item.name, s.ref?.id ?? null]);
  it('shows the usual products after the best article only, never a disliked one', () => {
    expect(rows('brio')).toEqual([['Brioche', null], ['Brioche', 'r1'], ['Brioche', 'r4']]);
    expect(rows('bru')).toEqual([['Brunch', null]]);
  });
  it('puts a product named by what is typed before its article, disliked or not', () => {
    expect(rows('brioche tres')).toEqual([['Brioche', 'r2'], ['Brioche', null]]);
    expect(rows('exemple')).toEqual([['Brioche', 'r1'], ['Brioche', null]]);
    expect(rows('seche')).toEqual([['Brioche', 'r3'], ['Brioche', null]]);
  });
  it('shows the products of the article typed in full, even below another one', () => {
    const milk = makeItem('Lait', { onList: true, refs: [makeRef('Entier Test', { id: 'l1' })] });
    const coco = makeItem('Lait de coco', { refs: [makeRef('Coco Test', { id: 'c1' })] });
    expect(suggestLevels([milk, coco], 'lait').map((s) => s.ref?.id ?? s.item.name)).toEqual(['Lait de coco', 'Lait', 'l1']);
  });
  it('keeps to the limit', () => {
    expect(suggestLevels(all, 'b', 3)).toHaveLength(3);
  });
});
