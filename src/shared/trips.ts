import { MAX_TRIP_LINES, REF_NAME_MAX, TRIP_RETENTION_DAYS } from './limits.ts';
import { catalogueName } from './product-catalogue.ts';
import { addRef, insertPurchase, normalizeBarcode } from './product-refs.ts';
import { normalize } from './text.ts';
import type { Item, ProductCatalogue, ProductRef, Trip, TripLine } from './types.ts';

/** The trip « Terminer les courses » records, or null when it has no article line. */
/** A purchase this close before the trip, in the same shop, is the one « Terminer les courses » recorded (at `checkedAt`). */
const SAME_TRIP_MS = 12 * 60 * 60 * 1000;

export function newTrip(targets: Item[], shopId: string | null, now: number, uid: string): Omit<Trip, 'id'> | null {
  // shortcut: lines beyond 200 are not recorded, raise with the rules if a finish ever has more
  const lines: TripLine[] = targets
    .filter((i) => i.kind !== 'category')
    .slice(0, MAX_TRIP_LINES)
    .map((i) => {
      const ref = i.checkedRefId ? (i.refs ?? []).find((r) => r.id === i.checkedRefId) : undefined;
      return { itemId: i.id, name: i.name, refId: i.checkedRefId ?? null, barcode: ref?.barcode ?? '' };
    });
  return lines.length === 0 ? null : { date: now, shopId, finishedBy: uid, lines };
}

/** A scanned article was bought: it leaves the list when it was there before the trip and never ticked. Added since, it is for next
 *  time; ticked, it waits for its own « Terminer les courses ». */
export function scanTakesOffList(item: Item, trip: Trip): boolean {
  return item.onList && !item.checked && (item.listAddedAt ?? 0) <= trip.date;
}

/** How long the home screen offers to scan the products of a trip. */
export const SCAN_OFFER_MS = 2 * 24 * 3600 * 1000;

/** Trips dated before this are purged. */
export function retentionCutoff(now: number): number {
  return now - TRIP_RETENTION_DAYS * 24 * 3600 * 1000;
}

/** The article a scan is for: a line of the trip, a known article bought without being on the list, or a new one. */
export type ScanTarget = { lineIndex: number } | { itemId: string } | { newName: string };

export type ScanMatch = { kind: 'ref'; target: { lineIndex: number } | { itemId: string }; refId: string } | { kind: 'pick'; name: string | null };

/** The line of an article already in the trip, else the article itself. */
export function targetFor(lines: TripLine[], itemId: string): { lineIndex: number } | { itemId: string } {
  const lineIndex = lines.findIndex((l) => l.itemId === itemId);
  return lineIndex === -1 ? { itemId } : { lineIndex };
}

/** What a scanned barcode belongs to: a line by barcode, then by catalogue name, then any article by barcode; else the user picks. */
export function matchScan(lines: TripLine[], items: Item[], catalogue: ProductCatalogue | undefined, barcode: string): ScanMatch {
  const code = normalizeBarcode(barcode);
  const live = lines.flatMap((line, lineIndex) => {
    const item = items.find((i) => i.id === line.itemId);
    return item && item.kind !== 'category' ? [{ lineIndex, refs: item.refs ?? [] }] : [];
  });
  for (const l of live) {
    const ref = code === '' ? undefined : l.refs.find((r) => r.barcode === code);
    if (ref) return { kind: 'ref', target: { lineIndex: l.lineIndex }, refId: ref.id };
  }
  const name = catalogueName(catalogue, code);
  if (name) {
    const key = normalize(name);
    for (const l of live) {
      const ref = l.refs.find((r) => normalize(r.name) === key);
      if (ref) return { kind: 'ref', target: { lineIndex: l.lineIndex }, refId: ref.id };
    }
  }
  for (const item of code === '' ? [] : items) {
    const ref = item.kind === 'category' ? undefined : (item.refs ?? []).find((r) => r.barcode === code);
    if (ref) return { kind: 'ref', target: { itemId: item.id }, refId: ref.id };
  }
  return { kind: 'pick', name };
}

/**
 * What a scan changes: the item's refs (purchase recorded without duplicate) and the trip line. null = unchanged.
 * Throws Error('max-refs') when a new reference does not fit.
 */
export function tripScanWrite(
  trip: Trip,
  lineIndex: number,
  item: Item,
  barcode: string,
  choice: { refId: string } | { newRef: ProductRef },
): { refs: ProductRef[] | null; lines: TripLine[] | null } {
  const code = normalizeBarcode(barcode);
  const before = item.refs ?? [];
  let refs = before;
  let refId: string;
  if ('refId' in choice) refId = choice.refId;
  else {
    const key = normalize(choice.newRef.name.slice(0, REF_NAME_MAX));
    const same = refs.find((r) => normalize(r.name) === key);
    if (same) {
      refId = same.id;
      if (same.barcode === '' && code !== '') refs = refs.map((r) => (r.id === same.id ? { ...r, barcode: code } : r));
    } else {
      refId = choice.newRef.id;
      refs = addRef(refs, choice.newRef);
    }
  }
  const line = trip.lines[lineIndex]!;
  const ref = refs.find((r) => r.id === refId);
  if (ref && line.refId !== refId && !ref.purchases.some((p) => p.shopId === trip.shopId && p.at <= trip.date && trip.date - p.at < SAME_TRIP_MS)) {
    refs = insertPurchase(refs, refId, { at: trip.date, shopId: trip.shopId });
  }
  const barcodeNow = code !== '' ? code : ref?.barcode ?? line.barcode;
  const lines = line.refId === refId && line.barcode === barcodeNow
    ? null
    : trip.lines.map((l, i) => (i === lineIndex ? { ...l, refId, barcode: barcodeNow } : l));
  return { refs: refs === before ? null : refs, lines };
}
