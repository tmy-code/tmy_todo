import { describe, expect, it } from 'vitest';
import { availableIn, homeRows, remainingByShop, shopSections, shopsWithItems } from './shop-view.ts';
import { makeItem, makeShop } from './test-helpers.ts';

const aisles = [
  { id: 'dry', name: 'Épicerie' },
  { id: 'fruit', name: 'Fruits' },
  { id: 'dairy', name: 'Crèmerie' },
];

describe('availableIn', () => {
  it('is true for an item with no shop, and for the shops it lists', () => {
    expect(availableIn(makeItem('a'), 's1')).toBe(true);
    expect(availableIn(makeItem('a', { shopIds: ['s2'] }), 's1')).toBe(false);
    expect(availableIn(makeItem('a', { shopIds: ['s1', 's2'] }), 's1')).toBe(true);
  });
});

describe('shopSections priority', () => {
  it('puts urgent and overdue rows first in their rayon, then by name', () => {
    const shop = makeShop('s1', { aisles });
    const at = { s1: 'fruit' };
    const rows = [
      makeItem('Abricots', { id: 'a', onList: true, aisleByShop: at }),
      makeItem('Bananes', { id: 'b', onList: true, aisleByShop: at, dueDate: '2000-01-01' }),
      makeItem('Cerises', { id: 'c', onList: true, aisleByShop: at, urgent: true }),
      makeItem('Dattes', { id: 'd', onList: true, aisleByShop: at, urgent: true, checked: true, checkedAt: 1 }),
    ];
    const { sections } = shopSections(rows, shop);
    expect(sections[0]?.rows.map((r) => r.id)).toEqual(['c', 'b', 'a', 'd']);
  });
});

describe('shopSections', () => {
  const shop = makeShop('s1', { aisles });
  const items = [
    makeItem('Pommes', { id: '1', onList: true, aisleByShop: { s1: 'fruit' }, shopIds: ['s1'] }),
    makeItem('Riz', { id: '2', onList: true, aisleByShop: { s1: 'dry' }, shopIds: ['s1'] }),
    makeItem('Lait', { id: '3', onList: true, aisleByShop: { s1: 'dairy' }, shopIds: ['s2'] }),
    makeItem('Sel', { id: '4', onList: true, aisleByShop: { s1: 'dry' }, shopIds: [] }),
    makeItem('Divers', { id: '5', onList: true, shopIds: ['s1'] }),
    makeItem('Pas sur la liste', { id: '6', onList: false, shopIds: ['s1'] }),
  ];

  it('groups by the shop own rayon order, with no-shop items under their heading', () => {
    const { sections } = shopSections(items, shop);
    expect(sections.map((s) => s.title)).toEqual(['Épicerie', 'Fruits', 'Sans rayon', 'Magasin non choisi']);
    expect(sections.flatMap((s) => s.rows.map((r) => r.id))).toEqual(['2', '1', '5', '4']);
  });

  it('puts the same item in another rayon in another shop', () => {
    const other = makeShop('s2', { aisles: [{ id: 'x', name: 'Frais' }, { id: 'y', name: 'Sec' }] });
    const row = makeItem('Riz', { id: 'r', onList: true, aisleByShop: { s1: 'dry', s2: 'y' }, shopIds: ['s1', 's2'] });
    expect(shopSections([row], shop).sections.map((s) => s.title)).toEqual(['Épicerie']);
    expect(shopSections([row], other).sections.map((s) => s.title)).toEqual(['Sec']);
  });

  it('shows no entry or a deleted rayon id as Sans rayon, at the end', () => {
    const odd = [
      makeItem('Mystère', { id: 'm', onList: true, aisleByShop: { s1: 'deleted' }, shopIds: ['s1'] }),
      makeItem('Riz', { id: 'r', onList: true, aisleByShop: { s1: 'dry' }, shopIds: ['s1'] }),
      makeItem('Vide', { id: 'v', onList: true, shopIds: ['s1'] }),
    ];
    const out = shopSections(odd, shop);
    expect(out.sections.map((s) => s.title)).toEqual(['Épicerie', 'Sans rayon']);
    expect(out.sections[1]?.rows.map((r) => r.id)).toEqual(['m', 'v']);
  });

  it('gives a shop with no rayons one À acheter section', () => {
    const bare = makeShop('s1');
    const out = shopSections(items, bare);
    expect(out.sections.map((s) => s.title)).toEqual(['À acheter', 'Magasin non choisi']);
    expect(out.sections[0]?.rows.map((r) => r.id)).toEqual(['5', '1', '2']);
  });

  it('counts what remains to buy', () => {
    expect(shopSections(items, shop).remaining).toBe(4);
  });

  it('lists an online shop without rayons', () => {
    const online = makeShop('s1', { kind: 'online', aisles });
    const { sections } = shopSections(items, online);
    expect(sections.map((s) => s.title)).toEqual(['À commander', 'Magasin non choisi']);
    expect(sections.flatMap((s) => s.rows.map((r) => r.id))).toEqual(['5', '1', '2', '4']);
  });

  it('puts ticked rows last in their section and counts the ones ticked here', () => {
    const at = { s1: 'fruit' };
    const ticked = [
      makeItem('Avocats', { id: 'a', onList: true, aisleByShop: at, shopIds: ['s1'], checked: true, checkedAt: 5, checkedShopId: 's1' }),
      makeItem('Bananes', { id: 'b', onList: true, aisleByShop: at, shopIds: ['s1'] }),
      makeItem('Citrons', { id: 'c', onList: true, aisleByShop: at, shopIds: ['s1'], checked: true, checkedAt: 2, checkedShopId: 's1' }),
    ];
    const out = shopSections(ticked, shop);
    expect(out.sections[0]?.rows.map((r) => r.id)).toEqual(['b', 'c', 'a']);
    expect(out.checkedHere).toBe(2);
    expect(out.remaining).toBe(1);
  });

  it('shows an item ticked in another shop as done, not counted as ticked here', () => {
    const elsewhere = [makeItem('Pain', { id: 'p', onList: true, shopIds: [], checked: true, checkedAt: 1, checkedShopId: 's2' })];
    const out = shopSections(elsewhere, shop);
    expect(out.sections[0]?.rows[0]?.checked).toBe(true);
    expect(out.checkedHere).toBe(0);
    expect(out.remaining).toBe(0);
  });

  it('is empty when nothing is on the list', () => {
    expect(shopSections([], shop)).toEqual({ sections: [], remaining: 0, checkedHere: 0 });
  });
});

describe('remainingByShop', () => {
  it('counts unticked items per shop, an item with no shop in all', () => {
    const items = [
      makeItem('a', { onList: true, shopIds: ['s1'] }),
      makeItem('b', { onList: true, shopIds: [] }),
      makeItem('c', { onList: true, shopIds: ['s2'], checked: true }),
      makeItem('d', { onList: false, shopIds: ['s1'] }),
    ];
    expect(remainingByShop(items, [makeShop('s1'), makeShop('s2')])).toEqual({ s1: 2, s2: 1 });
  });
});

describe('shopsWithItems', () => {
  const ids = (items: Parameters<typeof shopsWithItems>[0]) => shopsWithItems(items, [makeShop('s1'), makeShop('s2')]).map((s) => s.id);

  it('leaves out the shops with nothing on the list', () => {
    expect(ids([makeItem('a', { onList: true, shopIds: ['s1'] }), makeItem('b', { onList: false, shopIds: ['s2'] })])).toEqual(['s1']);
  });

  it('keeps every shop for an article with no shop', () => {
    expect(ids([makeItem('a', { onList: true, shopIds: [] })])).toEqual(['s1', 's2']);
  });

  it('keeps the shop where everything is ticked until the shopping is finished', () => {
    expect(ids([makeItem('a', { onList: true, shopIds: [], checked: true, checkedShopId: 's2' })])).toEqual(['s2']);
  });
});

describe('homeRows', () => {
  it('keeps only the items on the list, sorted, checked ones last', () => {
    const items = [
      makeItem('Zeste', { id: 'z', onList: true }),
      makeItem('Ail', { id: 'a', onList: true, checked: true, checkedAt: 1 }),
      makeItem('Beurre', { id: 'b', onList: true }),
      makeItem('Hors liste', { id: 'h', onList: false }),
      makeItem('Urgent', { id: 'u', onList: true, urgent: true }),
    ];
    expect(homeRows(items).map((r) => r.id)).toEqual(['u', 'b', 'z', 'a']);
  });
});

describe('categories in a shop', () => {
  it('lands in its rayon and counts in remaining', () => {
    const shop = makeShop('s1', { aisles });
    const cat = makeItem('Petit déjeuner', { id: 'c', kind: 'category', onList: true, shopIds: ['s1'], aisleByShop: { s1: 'dry' } });
    const out = shopSections([cat], shop);
    expect(out.sections.map((s) => s.title)).toEqual(['Épicerie']);
    expect(out.sections[0]?.rows.map((r) => r.id)).toEqual(['c']);
    expect(out.remaining).toBe(1);
  });
});
