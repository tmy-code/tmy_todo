import { describe, expect, it } from 'vitest';
import { availableIn, effectiveAisleOrder, homeSections, remainingByShop, shopSections } from './shop-view.ts';
import { makeAisle, makeItem, makeShop } from './test-helpers.ts';

const aisles = [makeAisle('fruit', 0, 'Fruits'), makeAisle('dairy', 1, 'Crèmerie'), makeAisle('dry', 2, 'Épicerie')];

describe('effectiveAisleOrder', () => {
  it('follows the shop order, drops removed aisles and appends new ones by default order', () => {
    const shop = makeShop('s', { aisleOrder: ['dry', 'gone', 'fruit'] });
    expect(effectiveAisleOrder(shop, aisles)).toEqual(['dry', 'fruit', 'dairy']);
  });
  it('uses the default order for a shop with no order of its own', () => {
    expect(effectiveAisleOrder(makeShop('s'), aisles)).toEqual(['fruit', 'dairy', 'dry']);
  });
});

describe('availableIn', () => {
  it('is true for an item with no shop, and for the shops it lists', () => {
    expect(availableIn(makeItem('a'), 's1')).toBe(true);
    expect(availableIn(makeItem('a', { shopIds: ['s2'] }), 's1')).toBe(false);
    expect(availableIn(makeItem('a', { shopIds: ['s1', 's2'] }), 's1')).toBe(true);
  });
});

describe('shopSections priority', () => {
  it('puts urgent and overdue rows first in their aisle, then by name', () => {
    const shop = makeShop('s1');
    const rows = [
      makeItem('Abricots', { id: 'a', onList: true, aisleId: 'fruit' }),
      makeItem('Bananes', { id: 'b', onList: true, aisleId: 'fruit', dueDate: '2000-01-01' }),
      makeItem('Cerises', { id: 'c', onList: true, aisleId: 'fruit', urgent: true }),
      makeItem('Dattes', { id: 'd', onList: true, aisleId: 'fruit', urgent: true, checked: true, checkedAt: 1 }),
    ];
    const { sections } = shopSections(rows, shop, aisles);
    expect(sections[0]?.rows.map((r) => r.id)).toEqual(['c', 'b', 'a', 'd']);
  });
});

describe('shopSections', () => {
  const shop = makeShop('s1', { aisleOrder: ['dry', 'fruit', 'dairy'] });
  const items = [
    makeItem('Pommes', { id: '1', onList: true, aisleId: 'fruit', shopIds: ['s1'] }),
    makeItem('Riz', { id: '2', onList: true, aisleId: 'dry', shopIds: ['s1'] }),
    makeItem('Lait', { id: '3', onList: true, aisleId: 'dairy', shopIds: ['s2'] }),
    makeItem('Sel', { id: '4', onList: true, aisleId: 'dry', shopIds: [] }),
    makeItem('Divers', { id: '5', onList: true, aisleId: null, shopIds: ['s1'] }),
    makeItem('Pas sur la liste', { id: '6', onList: false, shopIds: ['s1'] }),
  ];

  it('shows only the items available in the shop, in the shop aisle order', () => {
    const { sections } = shopSections(items, shop, aisles);
    expect(sections.map((s) => s.title)).toEqual(['Épicerie', 'Fruits', 'Autres rayons', 'Magasin non choisi']);
    expect(sections.flatMap((s) => s.rows.map((r) => r.id))).toEqual(['2', '1', '5', '4']);
  });

  it('counts what remains to buy', () => {
    expect(shopSections(items, shop, aisles).remaining).toBe(4);
  });

  it('lists an online shop without aisles', () => {
    const online = makeShop('s1', { kind: 'online', aisleOrder: ['dry', 'fruit', 'dairy'] });
    const { sections } = shopSections(items, online, aisles);
    expect(sections.map((s) => s.title)).toEqual(['À commander', 'Magasin non choisi']);
    expect(sections.flatMap((s) => s.rows.map((r) => r.id))).toEqual(['5', '1', '2', '4']);
  });

  it('puts ticked rows last in their section and counts the ones ticked here', () => {
    const ticked = [
      makeItem('Avocats', { id: 'a', onList: true, aisleId: 'fruit', shopIds: ['s1'], checked: true, checkedAt: 5, checkedShopId: 's1' }),
      makeItem('Bananes', { id: 'b', onList: true, aisleId: 'fruit', shopIds: ['s1'] }),
      makeItem('Citrons', { id: 'c', onList: true, aisleId: 'fruit', shopIds: ['s1'], checked: true, checkedAt: 2, checkedShopId: 's1' }),
    ];
    const out = shopSections(ticked, shop, aisles);
    expect(out.sections[0]?.rows.map((r) => r.id)).toEqual(['b', 'c', 'a']);
    expect(out.checkedHere).toBe(2);
    expect(out.remaining).toBe(1);
  });

  it('shows an item ticked in another shop as done, not counted as ticked here', () => {
    const elsewhere = [makeItem('Pain', { id: 'p', onList: true, aisleId: 'fruit', shopIds: [], checked: true, checkedAt: 1, checkedShopId: 's2' })];
    const out = shopSections(elsewhere, shop, aisles);
    expect(out.sections[0]?.rows[0]?.checked).toBe(true);
    expect(out.checkedHere).toBe(0);
    expect(out.remaining).toBe(0);
  });

  it('drops empty sections and handles an aisle that no longer exists', () => {
    const odd = [makeItem('Mystère', { id: 'm', onList: true, aisleId: 'deleted', shopIds: ['s1'] })];
    const out = shopSections(odd, shop, aisles);
    expect(out.sections.map((s) => s.title)).toEqual(['Autres rayons']);
  });

  it('is empty when nothing is on the list', () => {
    expect(shopSections([], shop, aisles)).toEqual({ sections: [], remaining: 0, checkedHere: 0 });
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

describe('homeSections', () => {
  it('groups the list by default aisle order', () => {
    const items = [
      makeItem('Riz', { onList: true, aisleId: 'dry' }),
      makeItem('Pommes', { onList: true, aisleId: 'fruit' }),
      makeItem('Autre', { onList: true }),
      makeItem('Hors liste', { onList: false, aisleId: 'fruit' }),
    ];
    const sections = homeSections(items, aisles);
    expect(sections.map((s) => s.title)).toEqual(['Fruits', 'Épicerie', 'Autres rayons']);
    expect(sections.flatMap((s) => s.rows).some((r) => r.name === 'Hors liste')).toBe(false);
  });
});
