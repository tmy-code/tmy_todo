import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  getDocFromCache,
  increment,
  onSnapshot,
  setDoc,
  updateDoc,
  writeBatch,
  type CollectionReference,
  type DocumentData,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { useSyncExternalStore } from 'react';
import { addToListPatch, checkPatch, chooseRefPatch, finishPatch, finishTargets, newCategory, newItem, removeFromListPatch, restorePatch } from '../shared/list-actions.ts';
import { MAX_CATEGORY_IDS, REF_NAME_MAX } from '../shared/limits.ts';
import { addRef, appendPurchase, normalizeBarcode, removePurchase, removeRef, updateRef, wantedRef } from '../shared/product-refs.ts';
import { newTrip } from '../shared/trips.ts';
import { availableIn } from '../shared/shop-view.ts';
import type { LegacyAislePlan } from '../shared/legacy-aisles.ts';
import { collator, normalize } from '../shared/text.ts';
import type { Household, Item, ItemFields, ItemKind, NotifyPrefs, PersonalCalendar, Photo, ProductRef, RefOpinion, Shop, ShopKind, Task, UserDoc } from '../shared/types.ts';
import { db } from './firebase.ts';

export interface SyncInfo {
  tone: 'synced' | 'syncing' | 'offline';
  pending: number;
}

export interface DataState {
  status: 'loading' | 'ready' | 'error';
  household: Household | null;
  items: Item[];
  shops: Shop[];
  tasks: Task[];
  taskPending: ReadonlySet<string>;
  tasksError: string | null;
  personalTasks: Task[];
  personalPending: ReadonlySet<string>;
  personalTasksError: string | null;
  personalCalendar: PersonalCalendar | null;
  notify: NotifyPrefs;
  pushTokens: string[];
  /** The server has answered for the shared tasks at least once: an unknown task really does not exist. */
  tasksLive: boolean;
  sync: SyncInfo;
  writeError: string | null;
  /** What went wrong while reading, when `status` is 'error'. */
  error: string | null;
}

export type PhotoChange = { kind: 'set'; data: string; thumb: string; width: number; height: number } | { kind: 'remove' };

const WRITE_ERROR = "La modification n’a pas pu être enregistrée. Vérifie la connexion, puis réessaie.";
/** Firestore says "from cache" until the server answers; a moment of that at start-up is not "offline". */
const CACHE_GRACE_MS = 4000;
const BATCH_LIMIT = 400;

const EMPTY: DataState = {
  status: 'loading',
  household: null,
  items: [],
  shops: [],
  tasks: [],
  taskPending: new Set(),
  tasksError: null,
  personalTasks: [],
  personalPending: new Set(),
  personalTasksError: null,
  personalCalendar: null,
  notify: { tasks: true, shopping: true },
  pushTokens: [],
  tasksLive: false,
  sync: { tone: 'syncing', pending: 0 },
  writeError: null,
  error: null,
};

let state: DataState = EMPTY;
const listeners = new Set<() => void>();
let hid: string | null = null;
let uid = '';
let unsubs: Unsubscribe[] = [];
const INITIAL_READY = { household: false, items: false, shops: false, tasks: false, user: false, personalTasks: false };
const INITIAL_PENDING = { household: 0, items: 0, shops: 0, tasks: 0, user: 0, personalTasks: 0 };
let ready = { ...INITIAL_READY };
let pendingDocs = { ...INITIAL_PENDING };
let fromCache = false;
let cacheSince = 0;
let graceTimer: ReturnType<typeof setTimeout> | undefined;
let online = typeof navigator === 'undefined' ? true : navigator.onLine;

function emit(patch: Partial<DataState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function recomputeSync(): void {
  const pending = Object.values(pendingDocs).reduce((sum, count) => sum + count, 0);
  const cacheOnly = fromCache && Date.now() - cacheSince >= CACHE_GRACE_MS;
  const tone: SyncInfo['tone'] = !online || cacheOnly ? 'offline' : pending > 0 ? 'syncing' : 'synced';
  if (tone !== state.sync.tone || pending !== state.sync.pending) emit({ sync: { tone, pending } });
  clearTimeout(graceTimer);
  if (fromCache && online && !cacheOnly) graceTimer = setTimeout(recomputeSync, CACHE_GRACE_MS - (Date.now() - cacheSince) + 20);
}

function markReady(key: keyof typeof ready): void {
  ready[key] = true;
  if (state.status !== 'error' && Object.values(ready).every(Boolean)) emit({ status: 'ready' });
}

function readError(code: string): string {
  if (code === 'permission-denied') return "Ton compte n’a pas accès à ce foyer. Déconnecte-toi, puis reconnecte-toi avec la bonne adresse.";
  if (code === 'resource-exhausted') return "La limite d’utilisation gratuite du jour est atteinte. Réessaie demain.";
  return 'Les données ne se chargent pas. Vérifie la connexion internet, puis réessaie.';
}

function listen(
  col: 'items' | 'shops' | 'tasks' | 'personalTasks',
  ref: CollectionReference,
  apply: (snap: QuerySnapshot<DocumentData>) => void,
): Unsubscribe {
  return onSnapshot(
    ref,
    { includeMetadataChanges: true },
    (snap) => {
      pendingDocs[col] = snap.docs.filter((d) => d.metadata.hasPendingWrites).length;
      if (col === 'items') {
        const was = fromCache;
        fromCache = snap.metadata.fromCache;
        if (fromCache && !was) cacheSince = Date.now();
      }
      apply(snap);
      markReady(col);
      recomputeSync();
    },
    (error) => {
      if (col !== 'tasks' && col !== 'personalTasks') return emit({ status: 'error', error: readError(error.code) });
      // Older rules may still deny one collection. Keep shopping and the other tasks available.
      pendingDocs[col] = 0;
      const denied = col === 'tasks'
        ? 'Les tâches sont indisponibles pour ce foyer. Réessaie plus tard.'
        : 'Tes tâches perso sont indisponibles pour le moment. Réessaie plus tard.';
      const message = error.code === 'permission-denied' ? denied : readError(error.code);
      if (col === 'tasks') emit({ tasks: [], tasksError: message, taskPending: new Set() });
      else emit({ personalTasks: [], personalTasksError: message, personalPending: new Set() });
      markReady(col);
      recomputeSync();
    },
  );
}

/** Starts six live listeners (categories and product references live inside the items, ADR 0008): household, items, shops, shared tasks, user and personal tasks. */
export function startData(householdId: string, userId: string): void {
  stopData();
  hid = householdId;
  uid = userId;
  unsubs = [
    onSnapshot(
      doc(db, 'households', householdId),
      { includeMetadataChanges: true },
      (snap) => {
        pendingDocs.household = snap.metadata.hasPendingWrites ? 1 : 0;
        emit({ household: snap.exists() ? (snap.data() as Household) : null });
        markReady('household');
        recomputeSync();
      },
      (error) => emit({ status: 'error', error: readError(error.code) }),
    ),
    onSnapshot(
      doc(db, 'users', userId),
      { includeMetadataChanges: true },
      (snap) => {
        pendingDocs.user = snap.metadata.hasPendingWrites ? 1 : 0;
        const user = snap.data() as Partial<UserDoc> | undefined;
        emit({
          personalCalendar: user?.personalCalendar ?? null,
          notify: { tasks: user?.notify?.tasks !== false, shopping: user?.notify?.shopping !== false },
          pushTokens: user?.pushTokens ?? [],
        });
        markReady('user');
        recomputeSync();
      },
      () => {
        pendingDocs.user = 0;
        emit({ personalCalendar: null, notify: EMPTY.notify, pushTokens: [] });
        markReady('user');
        recomputeSync();
      },
    ),
    listen('items', col('items'), (snap) => {
      // Documents written before "urgent", the due date, "Pour qui", the rayon per shop, categories and references lack those fields.
      const items = snap.docs.map((d) => ({ urgent: false, dueDate: null, forWhom: null, aisleByShop: {}, kind: 'article', categoryIds: [], refs: [], checkedRefId: null, wantedRefId: null, ...(d.data() as Partial<Item>), id: d.id }) as Item);
      items.sort((a, b) => collator.compare(a.name, b.name));
      emit({ items });
    }),
    listen('shops', col('shops'), (snap) => {
      const shops = snap.docs.map((d) => ({ aisles: [], aisleOrder: [], ...(d.data() as Partial<Shop>), id: d.id }) as Shop);
      shops.sort((a, b) => a.sortOrder - b.sortOrder || collator.compare(a.name, b.name));
      emit({ shops });
    }),
    listen('tasks', col('tasks'), (snap) => {
      const tasks = snap.docs.map((d) => ({ ...(d.data() as Omit<Task, 'id'>), id: d.id }));
      const taskPending = new Set(snap.docs.filter((d) => d.metadata.hasPendingWrites).map((d) => d.id));
      emit({ tasks, taskPending, tasksError: null, tasksLive: state.tasksLive || !snap.metadata.fromCache });
    }),
    listen('personalTasks', collection(db, 'users', userId, 'tasks'), (snap) => {
      const personalTasks = snap.docs.map((d) => ({ ...(d.data() as Omit<Task, 'id'>), id: d.id }));
      const personalPending = new Set(snap.docs.filter((d) => d.metadata.hasPendingWrites).map((d) => d.id));
      emit({ personalTasks, personalPending, personalTasksError: null });
    }),
  ];
  window.addEventListener('online', onNetwork);
  window.addEventListener('offline', onNetwork);
}

function onNetwork(): void {
  online = navigator.onLine;
  recomputeSync();
}

export function stopData(): void {
  unsubs.forEach((u) => u());
  unsubs = [];
  clearTimeout(graceTimer);
  window.removeEventListener('online', onNetwork);
  window.removeEventListener('offline', onNetwork);
  hid = null;
  ready = { ...INITIAL_READY };
  pendingDocs = { ...INITIAL_PENDING };
  fromCache = false;
  state = EMPTY;
  listeners.forEach((l) => l());
}

export function writeContext(): { hid: string; uid: string } {
  if (!hid) throw new Error('No active household');
  return { hid, uid };
}

export function getDataState(): DataState {
  return state;
}

export function subscribeData(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useData(): DataState {
  return useSyncExternalStore(subscribeData, getDataState);
}

/** Where a failed write ends up: a banner. Writes are never awaited by the screens (offline they only resolve once sent). */
export function reportWriteError(): void {
  emit({ writeError: WRITE_ERROR });
}

export function dismissWriteError(): void {
  emit({ writeError: null });
}

function fire(promise: Promise<unknown>): void {
  promise.catch(reportWriteError);
}

export { fire as fireWrite };

function col(name: 'items' | 'shops' | 'aisles' | 'photos' | 'tasks' | 'trips') {
  return collection(db, 'households', hid!, name);
}

function itemRef(id: string) {
  return doc(db, 'households', hid!, 'items', id);
}

export { itemRef as itemDocRef };

function findItem(id: string): Item | undefined {
  return state.items.find((i) => i.id === id);
}

/** Puts an item on the list; with `addShopId`, also makes it available in that shop (added from its view); with `wantedRefId`,
 *  asks for that exact product. */
export function addToList(itemId: string, addShopId?: string, wantedRefId: string | null = null): void {
  const shop = addShopId ? { shopIds: arrayUnion(addShopId) } : {};
  fire(updateDoc(itemRef(itemId), { ...addToListPatch(Date.now(), uid, wantedRefId), useCount: increment(1), ...shop }));
}

/** Asks for one exact product of an article already on the list, or for any with null. `shop` also makes the article available
 *  in a shop (asked from its view), or takes that back. */
export function setWantedRef(itemId: string, wantedRefId: string | null, shop?: { add: string } | { remove: string }): void {
  const shopIds = shop ? { shopIds: 'add' in shop ? arrayUnion(shop.add) : arrayRemove(shop.remove) } : {};
  fire(updateDoc(itemRef(itemId), { wantedRefId, ...shopIds, updatedAt: Date.now(), updatedBy: uid }));
}

/** Creates an item known only by its name and puts it on the list, in `shopId` when added from that shop's view. Returns its id. */
export function createItemOnList(name: string, shopId?: string, kind: ItemKind = 'article'): string {
  const id = doc(col('items')).id;
  const create = kind === 'category' ? newCategory : newItem;
  fire(setDoc(itemRef(id), { ...create(name, Date.now(), uid, true), shopIds: shopId ? [shopId] : [] }));
  return id;
}

/** Takes an item off the list without buying it. */
export function removeFromList(itemId: string): void {
  fire(updateDoc(itemRef(itemId), removeFromListPatch(Date.now(), uid)));
}

/** Undoes "add to the list": off the list again, and not counted as a use. */
export function undoAddToList(itemId: string, addedShopId?: string): void {
  const shop = addedShopId ? { shopIds: arrayRemove(addedShopId) } : {};
  fire(updateDoc(itemRef(itemId), { ...removeFromListPatch(Date.now(), uid), useCount: increment(-1), ...shop }));
}

/** Puts an item back on the list exactly as it was (the Undo of removing it). */
export function restoreItem(before: Item): void {
  fire(updateDoc(itemRef(before.id), restorePatch(before)));
}

/** Ticks or unticks an item bought in a shop. The exact product wanted counts as the one taken, until another is chosen. */
export function setChecked(itemId: string, checked: boolean, shopId: string): void {
  const item = findItem(itemId);
  fire(updateDoc(itemRef(itemId), checkPatch(checked, shopId, Date.now(), uid, item ? (wantedRef(item)?.id ?? null) : null)));
}

/** Clears what was ticked (in one shop, or everywhere when `shopId` is null) from the list, in one batch. */
export function finishShopping(shopId: string | null): { count: number; tripId: string | null; undo: () => void } {
  const targets = finishTargets(state.items, shopId);
  const now = Date.now();
  type Op = (b: ReturnType<typeof writeBatch>) => void;
  // The trip (history, ADR 0011) is written in the same batch as the items, and Annuler deletes it in the same batch.
  const trip = newTrip(targets, shopId, now, uid);
  const tripRef = trip ? doc(col('trips')) : null;
  inBatches([
    ...(tripRef ? [((b) => b.set(tripRef, trip)) as Op] : []),
    ...targets.map((item): Op => (b) => b.update(itemRef(item.id), finishPatch(item, now, uid))),
  ]);
  return {
    count: targets.length,
    tripId: tripRef?.id ?? null,
    undo: () =>
      inBatches([
        ...(tripRef ? [((b) => b.delete(tripRef)) as Op] : []),
        ...targets.map((item): Op => (b) => b.update(itemRef(item.id), restorePatch(item))),
      ]),
  };
}

/** Adds a new or removed photo to a batch, and returns the item fields that go with it. */
function photoWrite(batch: ReturnType<typeof writeBatch>, itemId: string, photo: PhotoChange | undefined, now: number): Partial<Pick<Item, 'thumb' | 'photoVersion'>> {
  if (!photo) return {};
  const photoRef = doc(db, 'households', hid!, 'photos', itemId);
  if (photo.kind === 'remove') {
    batch.delete(photoRef);
    return { thumb: null, photoVersion: 0 };
  }
  // Always above the previous version, even after a removal, so a copy cached on a phone can never look current.
  const version = Math.max((findItem(itemId)?.photoVersion ?? 0) + 1, Math.floor(now / 1000));
  const document: Photo = { version, data: photo.data, width: photo.width, height: photo.height, updatedAt: now };
  batch.set(photoRef, document);
  return { thumb: photo.thumb, photoVersion: version };
}

/** Creates an item, not on the list. Returns its id. */
export function createItem(fields: ItemFields, opts: { kind?: ItemKind; photo?: PhotoChange; categoryIds?: string[] }): string {
  const now = Date.now();
  const id = doc(col('items')).id;
  const batch = writeBatch(db);
  const fresh = opts.kind === 'category' ? newCategory(fields.name, now, uid, false) : newItem(fields.name, now, uid, false);
  batch.set(itemRef(id), { ...fresh, ...fields, name: fresh.name, ...photoWrite(batch, id, opts.photo, now), categoryIds: opts.categoryIds ?? [] });
  fire(batch.commit());
  return id;
}

/** Edits an item: writes only what changed, so two phones editing different fields do not overwrite each other. */
export function updateItem(id: string, changes: Partial<ItemFields>, opts: { photo?: PhotoChange; categoryIds?: { before: string[]; after: string[] } } = {}): void {
  // Deleted on the other phone meanwhile: there is nothing left to edit.
  if (!findItem(id)) return;
  const { before, after } = opts.categoryIds ?? { before: [], after: [] };
  const added = after.filter((c) => !before.includes(c));
  const removed = before.filter((c) => !after.includes(c));
  if (Object.keys(changes).length === 0 && !opts.photo && added.length === 0 && removed.length === 0) return;
  // Only what changed, so two phones changing different categories do not undo each other.
  let categoryFields: Record<string, unknown> = {};
  if (added.length > 0 && removed.length > 0) categoryFields = { categoryIds: after };
  else if (added.length > 0) categoryFields = { categoryIds: arrayUnion(...added) };
  else if (removed.length > 0) categoryFields = { categoryIds: arrayRemove(...removed) };
  const now = Date.now();
  const batch = writeBatch(db);
  const nameKey = changes.name === undefined ? {} : { nameKey: normalize(changes.name) };
  batch.update(itemRef(id), { ...changes, ...nameKey, ...photoWrite(batch, id, opts.photo, now), ...categoryFields, updatedAt: now, updatedBy: uid });
  fire(batch.commit());
}

/** Deletes an item and its photo. */
export function deleteItem(id: string): void {
  const batch = writeBatch(db);
  batch.delete(itemRef(id));
  batch.delete(doc(db, 'households', hid!, 'photos', id));
  fire(batch.commit());
}

export function createShop(name: string, kind: ShopKind): string {
  const now = Date.now();
  const id = doc(col('shops')).id;
  const shop: Omit<Shop, 'id'> = {
    name: name.trim(),
    kind,
    aisles: [],
    aisleOrder: [],
    sortOrder: state.shops.reduce((max, s) => Math.max(max, s.sortOrder), -1) + 1,
    archived: false,
    createdAt: now,
    updatedAt: now,
  };
  fire(setDoc(doc(db, 'households', hid!, 'shops', id), shop));
  return id;
}

export function updateShop(id: string, patch: Partial<Pick<Shop, 'name' | 'kind' | 'aisles' | 'sortOrder' | 'archived'>>): void {
  fire(updateDoc(doc(db, 'households', hid!, 'shops', id), { ...patch, updatedAt: Date.now() }));
}

/** A fresh id for a rayon of a shop. */
export function newAisleId(): string {
  return doc(col('shops')).id;
}

/** The ids of the old household-wide rayon documents, read from the server once. Throws Error('offline') when it cannot. */
export async function readLegacyAisleIds(): Promise<string[]> {
  if (!hid || (typeof navigator !== 'undefined' && !navigator.onLine)) throw new Error('offline');
  try {
    const snap = await getDocs(col('aisles'));
    return snap.docs.map((d) => d.id);
  } catch {
    throw new Error('offline');
  }
}

/**
 * One-time cleanup: deletes the old rayon documents, sets aisleId to null on items and aisleOrder to [] on shops.
 * Batches of at most BATCH_LIMIT, fired (never awaited).
 */
export function clearLegacyAisles(plan: LegacyAislePlan): void {
  const now = Date.now();
  const ops: ((batch: ReturnType<typeof writeBatch>) => void)[] = [
    ...plan.aisleIds.map((id) => (b: ReturnType<typeof writeBatch>) => b.delete(doc(db, 'households', hid!, 'aisles', id))),
    ...plan.itemIds.map((id) => (b: ReturnType<typeof writeBatch>) => b.update(itemRef(id), { aisleId: null, updatedAt: now, updatedBy: uid })),
    ...plan.shopIds.map((id) => (b: ReturnType<typeof writeBatch>) => b.update(doc(db, 'households', hid!, 'shops', id), { aisleOrder: [], updatedAt: now })),
  ];
  for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + BATCH_LIMIT)) op(batch);
    fire(batch.commit());
  }
}

/** The full photo of an item: from the phone's copy when it is the current version, else from the server. Null if unavailable. */
export async function loadPhoto(itemId: string, version: number): Promise<string | null> {
  if (!hid || version === 0) return null;
  const ref = doc(db, 'households', hid, 'photos', itemId);
  try {
    const cached = await getDocFromCache(ref);
    if (cached.exists() && (cached.data() as Photo).version === version) return (cached.data() as Photo).data;
  } catch {
    // Not in the phone's copy.
  }
  if (!navigator.onLine) return null;
  try {
    const snap = await getDoc(ref);
    return snap.exists() ? (snap.data() as Photo).data : null;
  } catch {
    return null;
  }
}

/** Runs write operations in batches of at most BATCH_LIMIT, each batch fired. */
function inBatches(ops: ((batch: ReturnType<typeof writeBatch>) => void)[]): void {
  for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + BATCH_LIMIT)) op(batch);
    fire(batch.commit());
  }
}

/** Puts articles in or out of a category: `before` and `after` are the member article ids. Only the changed articles are written. */
export function setCategoryMembers(categoryId: string, before: string[], after: string[]): void {
  const now = Date.now();
  const meta = { updatedAt: now, updatedBy: uid };
  const added = after.filter((id) => !before.includes(id) && (findItem(id)?.categoryIds ?? []).length < MAX_CATEGORY_IDS);
  const removed = before.filter((id) => !after.includes(id));
  inBatches([
    ...added.map((id) => (b: ReturnType<typeof writeBatch>) => b.update(itemRef(id), { categoryIds: arrayUnion(categoryId), ...meta })),
    ...removed.map((id) => (b: ReturnType<typeof writeBatch>) => b.update(itemRef(id), { categoryIds: arrayRemove(categoryId), ...meta })),
  ]);
}

/** Deletes a category; its articles stay and lose it from their `categoryIds`. */
export function deleteCategory(categoryId: string): void {
  const now = Date.now();
  const members = state.items.filter((i) => (i.categoryIds ?? []).includes(categoryId));
  inBatches([
    (b) => b.delete(itemRef(categoryId)),
    ...members.map((m) => (b: ReturnType<typeof writeBatch>) => b.update(itemRef(m.id), { categoryIds: arrayRemove(categoryId), updatedAt: now, updatedBy: uid })),
  ]);
}

/** Creates an article, not on the list, already in a category. Returns its id. */
export function createArticleInCategory(name: string, categoryId: string): string {
  const id = doc(col('items')).id;
  fire(setDoc(itemRef(id), { ...newItem(name, Date.now(), uid, false), categoryIds: [categoryId] }));
  return id;
}

/**
 * Picks articles of a category, in one batch. At home (`shopId` null) they go on the list, with the category's "Urgent" and date
 * when they have none; in a shop they are ticked there (and made available in it). The category itself leaves the list at home
 * or is ticked in the shop. The undo puts every document back as it was.
 */
export function chooseFromCategory(
  categoryId: string,
  articleIds: string[],
  shopId: string | null,
  newNames: string[] = [],
): { undo: () => void } {
  const now = Date.now();
  const category = findItem(categoryId);
  const articles = articleIds.map((id) => findItem(id)).filter((a): a is Item => a !== undefined);
  const writes: { before: Item; patch: Record<string, unknown>; undoExtra: Record<string, unknown> }[] = [];
  for (const a of articles) {
    const patch: Record<string, unknown> = {};
    const undoExtra: Record<string, unknown> = {};
    const adding = !a.onList;
    if (adding) {
      Object.assign(patch, addToListPatch(now, uid), { useCount: increment(1) });
      undoExtra.useCount = increment(-1);
    }
    if (shopId === null) {
      if (!adding) continue;
      if (category?.urgent && !a.urgent) patch.urgent = true;
      if (category?.dueDate && !a.dueDate) patch.dueDate = category.dueDate;
    } else {
      Object.assign(patch, checkPatch(true, shopId, now, uid, wantedRef(a)?.id ?? null));
      if (!availableIn(a, shopId)) {
        patch.shopIds = arrayUnion(shopId);
        undoExtra.shopIds = arrayRemove(shopId);
      }
    }
    writes.push({ before: a, patch, undoExtra });
  }
  if (category?.onList) {
    const patch = shopId === null ? removeFromListPatch(now, uid) : checkPatch(true, shopId, now, uid);
    writes.push({ before: category, patch, undoExtra: {} });
  }
  // Articles typed in « Autre article » are created here, already chosen: the live list does not know them yet.
  const created = newNames
    .map((n) => n.trim())
    .filter((n) => n !== '')
    .map((name) => {
      const data: Record<string, unknown> = { ...newItem(name, now, uid, true), categoryIds: [categoryId] };
      if (shopId === null) {
        if (category?.urgent) data.urgent = true;
        if (category?.dueDate) data.dueDate = category.dueDate;
      } else {
        Object.assign(data, checkPatch(true, shopId, now, uid), { shopIds: [shopId] });
      }
      return { id: doc(col('items')).id, data };
    });
  inBatches([
    ...writes.map((w) => (b: ReturnType<typeof writeBatch>) => b.update(itemRef(w.before.id), w.patch)),
    ...created.map((c) => (b: ReturnType<typeof writeBatch>) => b.set(itemRef(c.id), c.data)),
  ]);
  return {
    undo: () =>
      inBatches([
        ...writes.map((w) => (b: ReturnType<typeof writeBatch>) => b.update(itemRef(w.before.id), { ...restorePatch(w.before), ...w.undoExtra })),
        ...created.map((c) => (b: ReturnType<typeof writeBatch>) => b.delete(itemRef(c.id))),
      ]),
  };
}

/** Chooses (or clears, with null) the reference taken for a ticked article. */
export function chooseRef(itemId: string, refId: string | null): void {
  fire(updateDoc(itemRef(itemId), chooseRefPatch(refId, Date.now(), uid)));
}

export function refsPatch(refs: ProductRef[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { refs, ...extra, updatedAt: Date.now(), updatedBy: uid };
}

function knownItem(itemId: string): Item {
  const item = findItem(itemId);
  if (!item) throw new Error('not-found');
  return item;
}

/** Adds a product reference to an article (the `refs` array is rebuilt from the live item), optionally taking it now. Returns its id. */
export function addProductRef(itemId: string, f: { name: string; barcode: string; opinion: RefOpinion }, choose: boolean): string {
  const item = knownItem(itemId);
  const id = doc(col('items')).id;
  const ref: ProductRef = {
    id,
    name: f.name.trim().slice(0, REF_NAME_MAX),
    barcode: normalizeBarcode(f.barcode),
    opinion: f.opinion,
    purchases: [],
    createdAt: Date.now(),
  };
  fire(updateDoc(itemRef(itemId), refsPatch(addRef(item.refs ?? [], ref), choose ? { checkedRefId: id } : {})));
  return id;
}

export function updateProductRef(itemId: string, refId: string, patch: Partial<Pick<ProductRef, 'name' | 'barcode' | 'opinion' | 'purchases'>>): void {
  const item = knownItem(itemId);
  const clean = {
    ...patch,
    ...(patch.name !== undefined ? { name: patch.name.trim().slice(0, REF_NAME_MAX) } : {}),
    ...(patch.barcode !== undefined ? { barcode: normalizeBarcode(patch.barcode) } : {}),
  };
  fire(updateDoc(itemRef(itemId), refsPatch(updateRef(item.refs ?? [], refId, clean))));
}

/** Removes a reference (and clears the one taken if it was that one). Returns the removed reference, for the Undo. */
export function deleteProductRef(itemId: string, refId: string): ProductRef | null {
  const item = knownItem(itemId);
  const removed = (item.refs ?? []).find((r) => r.id === refId) ?? null;
  if (!removed) return null;
  fire(updateDoc(itemRef(itemId), refsPatch(removeRef(item.refs, refId), item.checkedRefId === refId ? { checkedRefId: null } : {})));
  return removed;
}

/** The Undo of deleting a reference: the references as they were. */
export function restoreProductRefs(itemId: string, refs: ProductRef[], checkedRefId?: string | null): void {
  fire(updateDoc(itemRef(itemId), refsPatch(refs, checkedRefId === undefined ? {} : { checkedRefId })));
}

/** Notes a purchase of a reference now (outside "Terminer les courses"). */
export function recordPurchase(itemId: string, refId: string, shopId: string | null): void {
  const item = knownItem(itemId);
  fire(updateDoc(itemRef(itemId), refsPatch(appendPurchase(item.refs ?? [], refId, { at: Date.now(), shopId }))));
}

export function deletePurchase(itemId: string, refId: string, at: number): void {
  const item = knownItem(itemId);
  fire(updateDoc(itemRef(itemId), refsPatch(removePurchase(item.refs ?? [], refId, at))));
}
