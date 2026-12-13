import { describe, expect, it } from 'vitest';
import { exportName, exportsToPrune, nextRunAt, photoFileName, photosToFetch, shouldCatchUp, toJson, unreferencedPhotos } from './export-plan.ts';

const PARIS = 'Europe/Paris';

describe('nextRunAt', () => {
  it('is today when the time has not come yet (winter, UTC+1)', () => {
    expect(nextRunAt(new Date('2026-01-10T01:00:00Z'), '03:30', PARIS).toISOString()).toBe('2026-01-10T02:30:00.000Z');
  });
  it('is tomorrow when the time has passed', () => {
    expect(nextRunAt(new Date('2026-01-10T05:00:00Z'), '03:30', PARIS).toISOString()).toBe('2026-01-11T02:30:00.000Z');
  });
  it('is strictly after now, even at the exact time', () => {
    expect(nextRunAt(new Date('2026-01-10T02:30:00Z'), '03:30', PARIS).toISOString()).toBe('2026-01-11T02:30:00.000Z');
  });
  it('follows summer time (UTC+2)', () => {
    expect(nextRunAt(new Date('2026-07-10T00:00:00Z'), '03:30', PARIS).toISOString()).toBe('2026-07-10T01:30:00.000Z');
  });
  it('crosses the spring change (the night of 29 March 2026)', () => {
    expect(nextRunAt(new Date('2026-03-28T05:00:00Z'), '03:30', PARIS).toISOString()).toBe('2026-03-29T01:30:00.000Z');
    expect(nextRunAt(new Date('2026-03-29T05:00:00Z'), '03:30', PARIS).toISOString()).toBe('2026-03-30T01:30:00.000Z');
  });
  it('crosses the autumn change (the night of 25 October 2026)', () => {
    expect(nextRunAt(new Date('2026-10-24T05:00:00Z'), '03:30', PARIS).toISOString()).toBe('2026-10-25T02:30:00.000Z');
    expect(nextRunAt(new Date('2026-10-25T05:00:00Z'), '03:30', PARIS).toISOString()).toBe('2026-10-26T02:30:00.000Z');
  });
});

describe('shouldCatchUp', () => {
  const now = new Date('2026-01-10T12:00:00Z');
  it('runs when there is no record or it is unreadable', () => {
    expect(shouldCatchUp(null, now)).toBe(true);
    expect(shouldCatchUp('garbage', now)).toBe(true);
  });
  it('runs when the last good export is older than 20 hours', () => {
    expect(shouldCatchUp('2026-01-09T10:00:00Z', now)).toBe(true);
  });
  it('does not run when the last good export is recent', () => {
    expect(shouldCatchUp('2026-01-10T02:30:00Z', now)).toBe(false);
  });
});

describe('exportName and exportsToPrune', () => {
  it('names an export by the local date and time', () => {
    expect(exportName(new Date('2026-01-10T02:30:00Z'), PARIS)).toBe('2026-01-10_0330');
    expect(exportName(new Date('2026-07-10T01:30:00Z'), PARIS)).toBe('2026-07-10_0330');
  });
  it('keeps the newest N and ignores other names', () => {
    const names = ['2026-01-01_0330', '2026-01-03_0330', '.tmp-2026-01-04_0330', 'latest.txt', '2026-01-02_0330'];
    expect(exportsToPrune(names, 2)).toEqual(['2026-01-01_0330']);
    expect(exportsToPrune(names, 5)).toEqual([]);
    expect(exportsToPrune(names, 0)).toEqual(['2026-01-03_0330', '2026-01-02_0330', '2026-01-01_0330']);
  });
});

describe('photos', () => {
  it('names the file by household, item and version', () => {
    expect(photoFileName('h1', 'i1', 3)).toBe('photos/h1/i1-v3.webp');
    expect(photoFileName('h1', 'i1', 3, 'jpg')).toBe('photos/h1/i1-v3.jpg');
  });
  it('fetches only the photos not saved yet, whatever their extension', () => {
    const items = [
      { id: 'a', photoVersion: 2 },
      { id: 'b', photoVersion: 0 },
      { id: 'c', photoVersion: 1 },
      { id: 'd', photoVersion: 5 },
    ];
    const existing = new Set(['photos/h1/a-v2.webp', 'photos/h1/c-v1.jpg', 'photos/h1/d-v4.webp']);
    expect(photosToFetch(items, 'h1', existing)).toEqual([{ itemId: 'd', version: 5 }]);
  });
  it('finds the saved photos no kept export uses any more', () => {
    const kept = [[{ hid: 'h1', id: 'a', photoVersion: 2 }], [{ hid: 'h1', id: 'a', photoVersion: 3 }, { hid: 'h1', id: 'z', photoVersion: 0 }]];
    const files = ['photos/h1/a-v1.webp', 'photos/h1/a-v2.webp', 'photos/h1/a-v3.jpg', 'photos/h1/gone-v1.webp'];
    expect(unreferencedPhotos(kept, files)).toEqual(['photos/h1/a-v1.webp', 'photos/h1/gone-v1.webp']);
  });
});

describe('toJson', () => {
  it('turns timestamps, bytes and references into plain values, recursively', () => {
    const timestamp = { toDate: () => new Date('2026-01-01T00:00:00Z'), seconds: 1, nanoseconds: 0 };
    const reference = { path: 'households/h1', collection: () => undefined };
    const out = toJson({ a: 1, when: timestamp, nested: [{ bytes: new Uint8Array([104, 105]) }], ref: reference, none: null, text: 'x' });
    expect(out).toEqual({ a: 1, when: '2026-01-01T00:00:00.000Z', nested: [{ bytes: 'aGk=' }], ref: 'households/h1', none: null, text: 'x' });
  });
});
