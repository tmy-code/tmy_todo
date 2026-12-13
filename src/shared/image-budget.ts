// How a photo is squeezed to fit in a Firestore document (docs/adr/0003): the full photo in its own document, a small
// thumbnail in the item.

export const PHOTO = { maxSide: 1024, targetChars: 140_000, hardChars: 300_000, startQuality: 0.72, minQuality: 0.4 } as const;
export const THUMB = { side: 128, quality: 0.6, maxChars: 16_000 } as const;

/** The size of an image scaled down so its longest side is at most `max` (never scaled up). */
export function fitWithin(w: number, h: number, max: number): { w: number; h: number } {
  const longest = Math.max(w, h);
  if (longest <= max) return { w, h };
  const k = max / longest;
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

export interface Attempt {
  scale: number;
  quality: number;
}

/** The next try after one that produced `chars` characters, or null when done (or when there is nothing left to try). */
export function nextAttempt(prev: Attempt, chars: number): Attempt | null {
  if (chars <= PHOTO.targetChars) return null;
  const lower = Math.round((prev.quality - 0.08) * 100) / 100;
  if (lower >= PHOTO.minQuality) return { scale: prev.scale, quality: lower };
  if (prev.scale > 0.4) return { scale: Math.round(prev.scale * 0.8 * 1000) / 1000, quality: PHOTO.startQuality };
  return null;
}
