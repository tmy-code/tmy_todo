import { describe, expect, it } from 'vitest';
import { fitWithin, nextAttempt, PHOTO, type Attempt } from './image-budget.ts';

describe('fitWithin', () => {
  it('scales the longest side down and keeps the ratio', () => {
    expect(fitWithin(4000, 3000, 1024)).toEqual({ w: 1024, h: 768 });
    expect(fitWithin(3000, 4000, 1024)).toEqual({ w: 768, h: 1024 });
  });
  it('never scales up', () => {
    expect(fitWithin(500, 300, 1024)).toEqual({ w: 500, h: 300 });
  });
});

describe('nextAttempt', () => {
  it('stops once the photo is small enough', () => {
    expect(nextAttempt({ scale: 1, quality: 0.72 }, PHOTO.targetChars)).toBeNull();
  });
  it('lowers the quality first', () => {
    expect(nextAttempt({ scale: 1, quality: 0.72 }, 200_000)).toEqual({ scale: 1, quality: 0.64 });
  });
  it('shrinks the picture and restarts the quality once the quality floor is reached', () => {
    expect(nextAttempt({ scale: 1, quality: 0.4 }, 200_000)).toEqual({ scale: 0.8, quality: PHOTO.startQuality });
  });
  it('ends even when the photo never gets small enough', () => {
    let attempt: Attempt | null = { scale: 1, quality: PHOTO.startQuality };
    let steps = 0;
    while (attempt && steps < 200) {
      attempt = nextAttempt(attempt, 10_000_000);
      steps++;
    }
    expect(attempt).toBeNull();
    expect(steps).toBeLessThan(200);
  });
});
