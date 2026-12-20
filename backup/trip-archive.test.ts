import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { archiveEntries, mergeArchive, tripsCsv, updateTripArchive, yearOf, type ArchivedTrip } from './trip-archive.ts';

const TZ = 'Europe/Paris';
const household = { memberNames: { alice: 'Alice' } };
const shops = [{ id: 's1', data: { name: 'Magasin test' } }];
const items = [{ id: 'i1', data: { refs: [{ id: 'r1', name: 'Marque Exemple' }] } }];
const goodTrip = {
  id: 't1',
  data: {
    date: Date.UTC(2026, 5, 1, 10, 5),
    shopId: 's1',
    finishedBy: 'alice',
    lines: [{ itemId: 'i1', name: 'Brioche', refId: 'r1', barcode: '4000000000000' }],
  },
};

function trip(over: Partial<ArchivedTrip> = {}): ArchivedTrip {
  return { id: 't1', householdId: 'h1', date: 1, shopId: 's1', shopName: 'Magasin test', finishedBy: 'alice', finishedByName: 'Alice', lines: [], ...over };
}

describe('archiveEntries', () => {
  it('resolves names and skips bad documents', () => {
    const bad = [{ id: 'x', data: { date: 'nope', lines: [] } }, { id: 'y', data: { date: 1, lines: 'no' } }];
    const out = archiveEntries('h1', [goodTrip, ...bad], household, shops, items);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: 't1', householdId: 'h1', shopName: 'Magasin test', finishedByName: 'Alice' });
    expect(out[0]!.lines[0]).toMatchObject({ refName: 'Marque Exemple', barcode: '4000000000000' });
  });
});

describe('mergeArchive', () => {
  it('keeps absent trips, lets incoming lines win and keeps an old name when the new one is empty', () => {
    const old = [trip({ id: 'a' }), trip({ id: 'b', lines: [{ itemId: 'i1', name: 'Vieux', refId: null, refName: '', barcode: '' }] })];
    const merged = mergeArchive(old, [trip({ id: 'b', shopName: '', lines: [{ itemId: 'i1', name: 'Neuf', refId: null, refName: '', barcode: '' }] })]);
    expect(merged.map((t) => t.id)).toEqual(['a', 'b']);
    expect(merged[1]!.shopName).toBe('Magasin test');
    expect(merged[1]!.lines[0]!.name).toBe('Neuf');
  });
});

it('yearOf follows the time zone around New Year', () => {
  expect(yearOf(Date.UTC(2026, 11, 31, 23, 30), TZ)).toBe('2027');
  expect(yearOf(Date.UTC(2026, 11, 31, 22, 30), TZ)).toBe('2026');
});

describe('tripsCsv', () => {
  it('writes BOM, separators, quoting, a quote prefix and a text barcode', () => {
    const line = (name: string, barcode: string) => ({ itemId: 'i', name, refId: null, refName: '', barcode });
    const csv = tripsCsv([trip({ date: Date.UTC(2026, 5, 1, 10, 5), lines: [line('Pain; "frais"', '4000000000000'), line('=SOMME(1)', '')] })], TZ);
    expect(csv.startsWith('﻿Date;Magasin;Article;Référence;Code-barres;Qui\r\n')).toBe(true);
    expect(csv).toContain('01/06/2026 12:05;Magasin test;"Pain; ""frais""";;="4000000000000";Alice\r\n');
    expect(csv).toContain(";'=SOMME(1);;;Alice\r\n");
  });
});

describe('updateTripArchive', () => {
  async function fakeExport(root: string, name: string, trips: unknown[]): Promise<void> {
    const dir = join(root, 'exports', name, 'households', 'h1');
    await mkdir(dir, { recursive: true });
    await writeFile(join(root, 'exports', name, 'households.json'), JSON.stringify([{ id: 'h1', data: household }]));
    await writeFile(join(dir, 'trips.json'), JSON.stringify(trips));
    await writeFile(join(dir, 'shops.json'), JSON.stringify(shops));
    await writeFile(join(dir, 'items.json'), JSON.stringify(items));
  }

  it('creates the yearly files and keeps old entries when a later export has fewer trips', async () => {
    const root = await mkdtemp(join(tmpdir(), 'archive-'));
    try {
      const second = { id: 't2', data: { ...goodTrip.data, date: Date.UTC(2026, 6, 1) } };
      await fakeExport(root, '2026-07-02_0330', [goodTrip, second]);
      expect(await updateTripArchive(root, '2026-07-02_0330', TZ, () => undefined)).toBe(2);
      expect((await readdir(join(root, 'archive'))).sort()).toEqual(['courses-2026.csv', 'courses-2026.json']);

      await fakeExport(root, '2026-07-03_0330', [second]);
      expect(await updateTripArchive(root, '2026-07-03_0330', TZ, () => undefined)).toBe(2);
      const saved = JSON.parse(await readFile(join(root, 'archive', 'courses-2026.json'), 'utf8')) as ArchivedTrip[];
      expect(saved.map((t) => t.id)).toEqual(['t1', 't2']);
      expect((await readdir(join(root, 'archive'))).some((f) => f.endsWith('.tmp'))).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('throws and leaves a damaged archive untouched', async () => {
    const root = await mkdtemp(join(tmpdir(), 'archive-'));
    try {
      await fakeExport(root, '2026-07-02_0330', [goodTrip]);
      await mkdir(join(root, 'archive'));
      await writeFile(join(root, 'archive', 'courses-2026.json'), '[{"id":');
      await expect(updateTripArchive(root, '2026-07-02_0330', TZ, () => undefined)).rejects.toThrow();
      expect(await readFile(join(root, 'archive', 'courses-2026.json'), 'utf8')).toBe('[{"id":');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
