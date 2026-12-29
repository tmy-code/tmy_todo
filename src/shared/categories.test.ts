import { describe, expect, it } from 'vitest';
import { categoriesOf, categoryMembers, choiceRows, formatSince, itemHref, knownCategoryIds, subLine } from './categories.ts';
import { makeItem, makeRef } from './test-helpers.ts';

const cat = makeItem('Petit déjeuner', { id: 'c1', kind: 'category' });
const items = [
  cat,
  makeItem('Crêpes', { id: 'a', categoryIds: ['c1'], lastBoughtAt: 500 }),
  makeItem('Financiers', { id: 'b', categoryIds: ['c1'], lastBoughtAt: 100 }),
  makeItem('Brioche', { id: 'c', categoryIds: ['c1'] }),
  makeItem('Quatre-quarts', { id: 'd', categoryIds: ['c1'] }),
  makeItem('Lait', { id: 'e', categoryIds: ['other'] }),
  makeItem('Autre catégorie', { id: 'f', kind: 'category', categoryIds: ['c1'] }),
];

describe('categories', () => {
  it('members are articles only', () => {
    expect(categoryMembers(items, 'c1').map((i) => i.id).sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(categoriesOf(items).map((i) => i.id)).toEqual(['f', 'c1']);
  });
  it('proposes never bought first by name, then the oldest purchase', () => {
    expect(choiceRows(items, 'c1').map((i) => i.id)).toEqual(['c', 'd', 'b', 'a']);
  });
  it('drops the ids of deleted categories', () => {
    expect(knownCategoryIds(makeItem('x', { categoryIds: ['c1', 'gone'] }), items)).toEqual(['c1']);
  });
  it('builds links and sub-lines', () => {
    expect(itemHref(cat)).toBe('#/categorie/c1');
    expect(itemHref(items[1]!)).toBe('#/article/a');
    expect(subLine(makeItem('x', { brand: 'Marque', quantity: '2' }))).toBe('Marque · 2');
    expect(subLine(makeItem('x', { brand: 'Marque', refs: [makeRef('Réf 500 g')] }))).toBe('D’habitude : Réf 500 g');
    const refs = [makeRef('Réf 500 g'), makeRef('Autre', { id: 'r2' })];
    expect(subLine(makeItem('x', { refs, onList: true, wantedRefId: 'r2', quantity: '2' }))).toBe('Ce produit : Autre · 2');
    expect(subLine(makeItem('x', { refs, onList: true, wantedRefId: 'supprimée' }))).toBe('D’habitude : Autre');
    expect(subLine(makeItem('x', { refs, onList: false, wantedRefId: 'r2' }))).toBe('D’habitude : Autre');
  });
});

describe('formatSince', () => {
  const now = new Date(2030, 5, 20, 15).getTime();
  const ago = (days: number) => new Date(2030, 5, 20 - days, 9).getTime();
  it.each([
    [null, 'Jamais acheté'],
    [0, 'Acheté aujourd’hui'],
    [1, 'Acheté hier'],
    [2, 'Acheté il y a 2 j'],
    [13, 'Acheté il y a 13 j'],
    [14, 'Acheté il y a 2 sem.'],
    [62, 'Acheté il y a 8 sem.'],
    [63, 'Acheté il y a 2 mois'],
    [200, 'Acheté il y a 6 mois'],
    [364, 'Acheté il y a 11 mois'],
    [365, 'Acheté il y a plus d’un an'],
  ])('%s days', (days, text) => {
    expect(formatSince(days === null ? null : ago(days), now)).toBe(text);
  });
});
