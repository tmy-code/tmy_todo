import { fitWithin, nextAttempt, PHOTO, THUMB, type Attempt } from '../shared/image-budget.ts';

export interface CompressedPhoto {
  data: string;
  thumb: string;
  width: number;
  height: number;
}

/** Draws the bitmap into a canvas of the given size and encodes it, WebP when the browser can, else JPEG. */
function encode(canvas: HTMLCanvasElement, quality: number): string {
  const webp = canvas.toDataURL('image/webp', quality);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', quality);
}

function drawScaled(bitmap: ImageBitmap, w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
  return canvas;
}

/**
 * Squeezes a picture to fit in a Firestore document: the full photo (about 140 000 characters at most) and a small centred
 * square thumbnail. Throws `Error('trop-lourde')` when even the smallest attempt stays above the hard limit.
 */
export async function compressPhoto(blob: Blob): Promise<CompressedPhoto> {
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  try {
    const full = fitWithin(bitmap.width, bitmap.height, PHOTO.maxSide);
    let attempt: Attempt | null = { scale: 1, quality: PHOTO.startQuality };
    let data = '';
    let size = full;
    while (attempt) {
      size = { w: Math.max(1, Math.round(full.w * attempt.scale)), h: Math.max(1, Math.round(full.h * attempt.scale)) };
      data = encode(drawScaled(bitmap, size.w, size.h), attempt.quality);
      attempt = nextAttempt(attempt, data.length);
    }
    if (data.length > PHOTO.hardChars) throw new Error('trop-lourde');

    // Centred square crop for the thumbnail.
    const side = Math.min(bitmap.width, bitmap.height);
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = THUMB.side;
    thumbCanvas.height = THUMB.side;
    thumbCanvas
      .getContext('2d')!
      .drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, THUMB.side, THUMB.side);
    let thumb = encode(thumbCanvas, THUMB.quality);
    for (let q = THUMB.quality; thumb.length > THUMB.maxChars && q > 0.2; q -= 0.1) thumb = encode(thumbCanvas, q);
    if (thumb.length > THUMB.maxChars) throw new Error('trop-lourde');
    return { data, thumb, width: size.w, height: size.h };
  } finally {
    bitmap.close();
  }
}
