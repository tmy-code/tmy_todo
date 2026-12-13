import type { Aisle, Shop, ShopKind } from './types.ts';

/** The aisles a new household starts with, in the order of a typical shop. */
export const SEED_AISLES: readonly string[] = [
  'Fruits et légumes',
  'Boulangerie',
  'Boucherie et poissonnerie',
  'Crèmerie et fromages',
  'Frais',
  'Épicerie salée',
  'Épicerie sucrée',
  'Produits du monde',
  'Boissons',
  'Surgelés',
  'Bébé',
  'Hygiène et beauté',
  'Entretien et maison',
];

/** The shops a new household starts with. */
export const SEED_SHOPS: readonly { name: string; kind: ShopKind }[] = [
  { name: 'Leclerc', kind: 'store' },
  { name: 'Picard', kind: 'store' },
  { name: 'Tang Frères', kind: 'store' },
  { name: 'Lamarquenemoins', kind: 'online' },
];

/** The first aisles and shops of a household. Every shop lists all the aisles in their default order. */
export function seedDocs(now: number, newId: () => string): { aisles: Aisle[]; shops: Shop[] } {
  const aisles: Aisle[] = SEED_AISLES.map((name, defaultOrder) => ({ id: newId(), name, defaultOrder, createdAt: now, updatedAt: now }));
  const shops: Shop[] = SEED_SHOPS.map(({ name, kind }, sortOrder) => ({
    id: newId(),
    name,
    kind,
    aisleOrder: aisles.map((a) => a.id),
    sortOrder,
    archived: false,
    createdAt: now,
    updatedAt: now,
  }));
  return { aisles, shops };
}
