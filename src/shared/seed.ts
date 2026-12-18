import type { Shop, ShopKind } from './types.ts';

/** The shops a new household starts with. */
export const SEED_SHOPS: readonly { name: string; kind: ShopKind }[] = [
  { name: 'Leclerc', kind: 'store' },
  { name: 'Picard', kind: 'store' },
  { name: 'Tang Frères', kind: 'store' },
  { name: 'Lamarquenemoins', kind: 'online' },
];

/** The first shops of a household. They start with no rayons: each shop's rayons are set up in its own page. */
export function seedDocs(now: number, newId: () => string): { shops: Shop[] } {
  const shops: Shop[] = SEED_SHOPS.map(({ name, kind }, sortOrder) => ({
    id: newId(),
    name,
    kind,
    aisles: [],
    aisleOrder: [],
    sortOrder,
    archived: false,
    createdAt: now,
    updatedAt: now,
  }));
  return { shops };
}
