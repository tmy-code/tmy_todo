import { collection, doc, getDoc, getDocFromCache, getDocs, getDocsFromCache, limit, onSnapshot, orderBy, query, where, writeBatch, type DocumentData, type QueryDocumentSnapshot } from 'firebase/firestore';
import { newItem, removeFromListPatch } from '../shared/list-actions.ts';
import { MAX_TRIP_LINES, REF_NAME_MAX } from '../shared/limits.ts';
import { normalizeBarcode } from '../shared/product-refs.ts';
import { retentionCutoff, SCAN_OFFER_MS, scanTakesOffList, tripScanWrite, type ScanTarget } from '../shared/trips.ts';
import type { Item, ProductRef, Trip } from '../shared/types.ts';
import { fireWrite, getDataState, itemDocRef, refsPatch, writeContext } from './data.ts';
import { db } from './firebase.ts';

export const TRIP_PAGE = 20;

function tripsCol() {
  return collection(db, 'households', writeContext().hid, 'trips');
}

function toTrip(d: QueryDocumentSnapshot<DocumentData>): Trip {
  return { id: d.id, ...(d.data() as Omit<Trip, 'id'>) };
}

/** Newest first, `before` = date of the last trip shown (null for the first page). 'server' throws Error('offline') when it cannot. */
export async function loadTrips(before: number | null, source: 'cache' | 'server'): Promise<Trip[]> {
  const q = query(tripsCol(), ...(before ? [where('date', '<', before)] : []), orderBy('date', 'desc'), limit(TRIP_PAGE));
  if (source === 'cache') return (await getDocsFromCache(q)).docs.map(toTrip);
  if (!navigator.onLine) throw new Error('offline');
  try {
    return (await getDocs(q)).docs.map(toTrip);
  } catch {
    throw new Error('offline');
  }
}

/** Cache first, then server; null when unavailable. */
export async function loadTrip(id: string): Promise<Trip | null | 'offline'> {
  const ref = doc(tripsCol(), id);
  try {
    const cached = await getDocFromCache(ref);
    if (cached.exists()) return { id, ...(cached.data() as Omit<Trip, 'id'>) };
  } catch {
    // Not in the phone's copy.
  }
  if (!navigator.onLine) return 'offline';
  try {
    const snap = await getDoc(ref);
    return snap.exists() ? { id, ...(snap.data() as Omit<Trip, 'id'>) } : null;
  } catch {
    return 'offline';
  }
}

/** Follows one trip while its screen is open: a scan rewrites all its lines, so it must start from those the other phone just noted.
 *  Null once a trip that was there is gone (Annuler of « Terminer les courses »). */
export function watchTrip(id: string, onTrip: (trip: Trip | null) => void): () => void {
  let seen = false;
  return onSnapshot(
    doc(tripsCol(), id),
    (snap) => {
      if (snap.exists()) onTrip({ id, ...(snap.data() as Omit<Trip, 'id'>) });
      else if (seen) onTrip(null);
      seen ||= snap.exists();
    },
    () => undefined,
  );
}

/** Follows the trips young enough to offer their scan, newest first, only while the home screen is open. An error shows none:
 *  « Historique » still has them. */
export function watchRecentTrips(onTrips: (trips: Trip[]) => void): () => void {
  const q = query(tripsCol(), where('date', '>', Date.now() - SCAN_OFFER_MS), orderBy('date', 'desc'), limit(3));
  return onSnapshot(q, (snap) => onTrips(snap.docs.map(toTrip)), () => onTrips([]));
}

let purged = false;

/** Once per session, online only: deletes up to 100 trips older than 365 days in one batch (fired). */
export function purgeOldTrips(): void {
  if (purged || !navigator.onLine) return;
  purged = true;
  // shortcut: 100 per session, enough for one trip a day
  getDocs(query(tripsCol(), where('date', '<', retentionCutoff(Date.now())), limit(100)))
    .then((snap) => {
      if (snap.empty) return;
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      fireWrite(batch.commit());
    })
    .catch(() => undefined);
}

/** Records a scanned product on a trip: the reference, its purchase (no duplicate) and the line, in one batch. An article that was
 *  not in the trip gets a line of its own, and leaves the list if it was still waiting there (`offList`). */
export function applyTripScan(
  trip: Trip,
  target: ScanTarget,
  barcode: string,
  choice: { refId: string } | { name: string },
): { trip: Trip; offList: boolean } | { error: 'max-refs' | 'max-lines' | 'not-found' } {
  const { hid, uid } = writeContext();
  const itemId = 'lineIndex' in target ? trip.lines[target.lineIndex]?.itemId : 'itemId' in target ? target.itemId : undefined;
  const item: Item | undefined =
    'newName' in target
      ? { id: doc(collection(db, 'households', hid, 'items')).id, ...newItem(target.newName, Date.now(), uid, false) }
      : getDataState().items.find((i) => i.id === itemId);
  if (!item) return { error: 'not-found' };
  const extra = !('lineIndex' in target);
  if (extra && trip.lines.length >= MAX_TRIP_LINES) return { error: 'max-lines' };
  const lineIndex = extra ? trip.lines.length : target.lineIndex;
  const withLine: Trip = extra ? { ...trip, lines: [...trip.lines, { itemId: item.id, name: item.name, refId: null, barcode: '' }] } : trip;
  const choiceArg: { refId: string } | { newRef: ProductRef } =
    'refId' in choice
      ? choice
      : {
          newRef: {
            id: doc(collection(db, 'households', hid, 'items')).id,
            name: choice.name.trim().slice(0, REF_NAME_MAX),
            barcode: normalizeBarcode(barcode),
            opinion: null,
            purchases: [],
            createdAt: Date.now(),
          },
        };
  let write;
  try {
    write = tripScanWrite(withLine, lineIndex, item, barcode, choiceArg);
  } catch (e) {
    if (e instanceof Error && e.message === 'max-refs') return { error: 'max-refs' };
    throw e;
  }
  const offList = scanTakesOffList(item, trip);
  if (write.refs || write.lines || offList) {
    const batch = writeBatch(db);
    const bought = {
      ...(extra ? { lastBoughtAt: Math.max(item.lastBoughtAt ?? 0, trip.date) } : {}),
      ...(offList ? removeFromListPatch(Date.now(), uid) : {}),
    };
    if ('newName' in target) {
      const { id, ...fields } = item;
      batch.set(itemDocRef(id), { ...fields, ...bought, refs: write.refs ?? [] });
    } else if (write.refs || extra || offList) batch.update(itemDocRef(item.id), refsPatch(write.refs ?? item.refs ?? [], bought));
    if (write.lines) batch.update(doc(tripsCol(), trip.id), { lines: write.lines });
    fireWrite(batch.commit());
  }
  return { trip: { ...trip, lines: write.lines ?? trip.lines }, offList };
}
