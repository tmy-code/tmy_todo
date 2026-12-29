import type { Item, ProductRef, Shop, Task } from './types.ts';
import { normalize } from './text.ts';

/** A complete Item for tests, with only what a test cares about overridden. */
export function makeItem(name: string, over: Partial<Item> = {}): Item {
  return {
    id: over.id ?? `id-${name}`,
    name,
    nameKey: normalize(name),
    brand: '',
    quantity: '',
    note: '',
    aisleId: null,
    aisleByShop: {},
    shopIds: [],
    thumb: null,
    photoVersion: 0,
    onList: false,
    listAddedAt: null,
    listAddedBy: null,
    checked: false,
    checkedAt: null,
    checkedBy: null,
    checkedShopId: null,
    urgent: false,
    dueDate: null,
    forWhom: null,
    kind: 'article',
    categoryIds: [],
    refs: [],
    checkedRefId: null,
    wantedRefId: null,
    useCount: 0,
    lastBoughtAt: null,
    createdAt: 1,
    createdBy: 'u1',
    updatedAt: 1,
    updatedBy: 'u1',
    ...over,
  };
}

export function makeShop(id: string, over: Partial<Shop> = {}): Shop {
  return { id, name: id, kind: 'store', aisles: [], aisleOrder: [], sortOrder: 0, archived: false, createdAt: 1, updatedAt: 1, ...over };
}

export function makeTask(title: string, over: Partial<Task> = {}): Task {
  return {
    id: `id-${title}`, title, note: '', place: '', slot: null, dueDate: null,
    claimedBy: null, claimedAt: null, done: false, doneBy: null, doneAt: null,
    deletedAt: null, calendarRev: 0, calendarSyncedRev: 0, calendarEvent: null,
    createdAt: 1, createdBy: 'u1', updatedAt: 1, updatedBy: 'u1',
    ...over,
  };
}

export function makeRef(name: string, over: Partial<ProductRef> = {}): ProductRef {
  return { id: over.id ?? `ref-${name}`, name, barcode: '', opinion: null, purchases: [], createdAt: 1, ...over };
}
