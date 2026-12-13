import { describe, expect, it } from 'vitest';
import { seedDocs, SEED_AISLES, SEED_SHOPS } from './seed.ts';

describe('seedDocs', () => {
  let n = 0;
  const { aisles, shops } = seedDocs(1000, () => `id${n++}`);

  it('creates every aisle and shop with a distinct id', () => {
    expect(aisles).toHaveLength(SEED_AISLES.length);
    expect(shops).toHaveLength(SEED_SHOPS.length);
    expect(new Set([...aisles, ...shops].map((d) => d.id)).size).toBe(aisles.length + shops.length);
  });

  it('gives every shop all the aisles in their default order', () => {
    const order = aisles.map((a) => a.id);
    for (const shop of shops) expect(shop.aisleOrder).toEqual(order);
    expect(aisles.map((a) => a.defaultOrder)).toEqual(aisles.map((_, i) => i));
  });

  it('numbers the shops and keeps the online one last', () => {
    expect(shops.map((s) => s.sortOrder)).toEqual(shops.map((_, i) => i));
    expect(shops.at(-1)?.kind).toBe('online');
    expect(shops.every((s) => !s.archived)).toBe(true);
  });
});
