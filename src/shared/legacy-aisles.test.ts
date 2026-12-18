import { describe, expect, it } from 'vitest';
import { hasLegacyAisles, isEmptyPlan, legacyAislePlan } from './legacy-aisles.ts';
import { makeItem, makeShop } from './test-helpers.ts';

describe('hasLegacyAisles', () => {
  it('is false on clean data', () => {
    expect(hasLegacyAisles([makeItem('a')], [makeShop('s')])).toBe(false);
  });
  it('is true with an item aisleId or a shop aisleOrder', () => {
    expect(hasLegacyAisles([makeItem('a', { aisleId: 'x' })], [])).toBe(true);
    expect(hasLegacyAisles([], [makeShop('s', { aisleOrder: ['x'] })])).toBe(true);
  });
});

describe('legacyAislePlan', () => {
  const items = [makeItem('a', { id: '1', aisleId: 'x' }), makeItem('b', { id: '2' }), makeItem('c', { id: '3', aisleId: 'y' })];
  const shops = [makeShop('s1', { aisleOrder: ['x'] }), makeShop('s2')];
  it('lists what to touch', () => {
    expect(legacyAislePlan(items, shops, ['x', 'y', 'z'])).toEqual({ aisleIds: ['x', 'y', 'z'], itemIds: ['1', '3'], shopIds: ['s1'] });
  });
  it('is empty on clean data', () => {
    expect(isEmptyPlan(legacyAislePlan([makeItem('a')], [makeShop('s')], []))).toBe(true);
    expect(isEmptyPlan(legacyAislePlan(items, shops, []))).toBe(false);
    expect(isEmptyPlan(legacyAislePlan([], [], ['x']))).toBe(false);
  });
});
