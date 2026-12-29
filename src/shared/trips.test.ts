import { describe, expect, it } from 'vitest';
import { matchScan, newTrip, retentionCutoff, scanTakesOffList, targetFor, tripScanWrite } from './trips.ts';
import { makeItem, makeRef } from './test-helpers.ts';
import type { Trip } from './types.ts';

const DAY = 24 * 3600 * 1000;
const CODE = '4000000000000';

describe('newTrip', () => {
  it('snapshots the articles with the ref taken and leaves categories out', () => {
    const ref = makeRef('Marque Exemple 500 g', { id: 'r1', barcode: CODE });
    const targets = [
      makeItem('Brioche', { id: 'a', refs: [ref], checkedRefId: 'r1' }),
      makeItem('Lait', { id: 'b' }),
      makeItem('Fruits', { id: 'c', kind: 'category' }),
    ];
    expect(newTrip(targets, null, 5, 'alice')).toEqual({
      date: 5,
      shopId: null,
      finishedBy: 'alice',
      lines: [
        { itemId: 'a', name: 'Brioche', refId: 'r1', barcode: CODE },
        { itemId: 'b', name: 'Lait', refId: null, barcode: '' },
      ],
    });
  });
  it('is null without any line and caps at 200', () => {
    expect(newTrip([], 's1', 1, 'alice')).toBeNull();
    expect(newTrip([makeItem('Fruits', { kind: 'category' })], 's1', 1, 'alice')).toBeNull();
    const many = Array.from({ length: 201 }, (_, i) => makeItem(`A${i}`));
    expect(newTrip(many, 's1', 1, 'alice')!.lines).toHaveLength(200);
  });
});

it('retentionCutoff is 365 days back', () => {
  expect(retentionCutoff(400 * DAY)).toBe(35 * DAY);
});

it('scanTakesOffList: only an unticked article that was on the list before the trip', () => {
  const trip: Trip = { id: 't1', date: 1000, shopId: 's1', finishedBy: 'alice', lines: [] };
  const listed = makeItem('Café', { onList: true, listAddedAt: 900 });
  expect(scanTakesOffList(listed, trip)).toBe(true);
  expect(scanTakesOffList({ ...listed, listAddedAt: 1001 }, trip)).toBe(false);
  expect(scanTakesOffList({ ...listed, checked: true }, trip)).toBe(false);
  expect(scanTakesOffList({ ...listed, onList: false }, trip)).toBe(false);
});

describe('matchScan', () => {
  const lines = [
    { itemId: 'a', name: 'Brioche', refId: null, barcode: '' },
    { itemId: 'b', name: 'Lait', refId: null, barcode: '' },
    { itemId: 'gone', name: 'Pain', refId: null, barcode: '' },
  ];
  const items = [
    makeItem('Brioche', { id: 'a', refs: [makeRef('Marque Exemple', { id: 'r1', barcode: CODE })] }),
    makeItem('Lait', { id: 'b', refs: [makeRef('Lait Entier Été', { id: 'r2' })] }),
  ];
  it('matches by barcode', () => {
    expect(matchScan(lines, items, undefined, CODE)).toEqual({ kind: 'ref', target: { lineIndex: 0 }, refId: 'r1' });
  });
  it('matches the catalogue name ignoring accents and case', () => {
    const cat = { '4000000000017': { name: 'lait entier ete', at: 1 } };
    expect(matchScan(lines, items, cat, '4000000000017')).toEqual({ kind: 'ref', target: { lineIndex: 1 }, refId: 'r2' });
  });
  it('ignores a line whose article was deleted', () => {
    const only = [makeItem('Lait', { id: 'b' })];
    expect(matchScan(lines, only, undefined, CODE)).toEqual({ kind: 'pick', name: null });
  });
  it('finds a known product bought without being on the list, after the lines', () => {
    const other = makeItem('Café', { id: 'c', refs: [makeRef('Moulu', { id: 'r3', barcode: '4000000000024' }), makeRef('Double', { id: 'r4', barcode: CODE })] });
    expect(matchScan(lines, [other, ...items], undefined, '4000000000024')).toEqual({ kind: 'ref', target: { itemId: 'c' }, refId: 'r3' });
    expect(matchScan(lines, [other, ...items], undefined, CODE)).toEqual({ kind: 'ref', target: { lineIndex: 0 }, refId: 'r1' });
  });
  it('asks to pick, with the catalogue name when known', () => {
    expect(matchScan(lines, items, { '4000000000017': { name: 'Autre', at: 1 } }, '4000000000017')).toEqual({ kind: 'pick', name: 'Autre' });
    expect(matchScan(lines, items, undefined, '4000000000017')).toEqual({ kind: 'pick', name: null });
  });
});

it('targetFor reuses the line of an article already in the trip', () => {
  const lines = [{ itemId: 'a', name: 'Brioche', refId: null, barcode: '' }];
  expect(targetFor(lines, 'a')).toEqual({ lineIndex: 0 });
  expect(targetFor(lines, 'b')).toEqual({ itemId: 'b' });
});

describe('tripScanWrite', () => {
  const trip: Trip = {
    id: 't1',
    date: 1000,
    shopId: 's1',
    finishedBy: 'alice',
    lines: [{ itemId: 'a', name: 'Brioche', refId: null, barcode: '' }],
  };
  const newRef = (name = 'Marque Exemple') => makeRef(name, { id: 'new', barcode: CODE });

  it('adds a new reference carrying the purchase', () => {
    const item = makeItem('Brioche', { id: 'a' });
    const w = tripScanWrite(trip, 0, item, CODE, { newRef: newRef() });
    expect(w.refs![0]).toMatchObject({ id: 'new', purchases: [{ at: 1000, shopId: 's1' }] });
    expect(w.lines![0]).toMatchObject({ refId: 'new', barcode: CODE });
  });
  it('reuses a same-name reference and fills its empty barcode', () => {
    const item = makeItem('Brioche', { id: 'a', refs: [makeRef('marque exemple', { id: 'r1' })] });
    const w = tripScanWrite(trip, 0, item, CODE, { newRef: newRef() });
    expect(w.refs).toHaveLength(1);
    expect(w.refs![0]).toMatchObject({ id: 'r1', barcode: CODE, purchases: [{ at: 1000, shopId: 's1' }] });
  });
  it('does not duplicate the purchase when the line already has that ref', () => {
    const item = makeItem('Brioche', { id: 'a', refs: [makeRef('M', { id: 'r1', barcode: CODE })] });
    const done: Trip = { ...trip, lines: [{ ...trip.lines[0]!, refId: 'r1', barcode: CODE }] };
    expect(tripScanWrite(done, 0, item, CODE, { refId: 'r1' })).toEqual({ refs: null, lines: null });
  });
  it('does not duplicate a purchase with the same date', () => {
    const item = makeItem('Brioche', { id: 'a', refs: [makeRef('M', { id: 'r1', barcode: CODE, purchases: [{ at: 1000, shopId: 's1' }] })] });
    const w = tripScanWrite(trip, 0, item, CODE, { refId: 'r1' });
    expect(w.refs).toBeNull();
    expect(w.lines![0]).toMatchObject({ refId: 'r1' });
  });
  it('does not duplicate the purchase finish recorded at checkedAt, after a scan moved the line away', () => {
    const item = makeItem('Brioche', { id: 'a', refs: [makeRef('M', { id: 'r1', barcode: CODE, purchases: [{ at: 400, shopId: 's1' }] })] });
    const moved: Trip = { ...trip, lines: [{ ...trip.lines[0]!, refId: 'other' }] };
    expect(tripScanWrite(moved, 0, item, CODE, { refId: 'r1' }).refs).toBeNull();
  });
  it('throws max-refs when a new reference does not fit', () => {
    const refs = Array.from({ length: 10 }, (_, i) => makeRef(`R${i}`, { id: `r${i}` }));
    expect(() => tripScanWrite(trip, 0, makeItem('Brioche', { id: 'a', refs }), CODE, { newRef: newRef() })).toThrow('max-refs');
  });
});
