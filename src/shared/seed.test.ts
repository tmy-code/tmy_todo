import { describe, expect, it } from 'vitest';
import { seedDocs, SEED_SHOPS } from './seed.ts';

describe('seedDocs', () => {
  let n = 0;
  const { shops } = seedDocs(1000, () => `id${n++}`);

  it('creates every shop with a distinct id', () => {
    expect(shops).toHaveLength(SEED_SHOPS.length);
    expect(new Set(shops.map((d) => d.id)).size).toBe(shops.length);
  });

  it('gives every shop no rayons', () => {
    for (const shop of shops) {
      expect(shop.aisles).toEqual([]);
      expect(shop.aisleOrder).toEqual([]);
    }
  });

  it('numbers the shops and keeps the online one last', () => {
    expect(shops.map((s) => s.sortOrder)).toEqual(shops.map((_, i) => i));
    expect(shops.at(-1)?.kind).toBe('online');
    expect(shops.every((s) => !s.archived)).toBe(true);
  });
});
