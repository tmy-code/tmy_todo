import { REF_NAME_MAX } from './limits.ts';

/** The fields asked from Open Food Facts (ADR 0009). */
export const LOOKUP_FIELDS = 'product_name_fr,product_name,brands';

function text(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
}

/**
 * A reference name from an Open Food Facts answer: first brand + product name, at most REF_NAME_MAX characters.
 * Null when the product is unknown or the answer has no usable name.
 */
export function nameFromLookup(answer: unknown): string | null {
  if (typeof answer !== 'object' || answer === null) return null;
  const { status, product } = answer as { status?: unknown; product?: unknown };
  if (status !== 1 || typeof product !== 'object' || product === null) return null;
  const p = product as Record<string, unknown>;
  const productName = text(p.product_name_fr) || text(p.product_name);
  const brand = text(p.brands).split(',')[0]!.trim();
  if (productName === '') return null;
  const name = brand !== '' && !productName.toLocaleLowerCase('fr-FR').includes(brand.toLocaleLowerCase('fr-FR')) ? `${brand} ${productName}` : productName;
  return name.slice(0, REF_NAME_MAX).trim();
}
