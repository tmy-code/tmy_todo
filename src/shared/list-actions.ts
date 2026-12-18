import type { Item } from './types.ts';
import { normalize } from './text.ts';

/** The fields a write changes. `useCount` is never set here: the client adds `increment(1)` when adding to the list. */
export type Patch = Partial<Omit<Item, 'id' | 'useCount'>>;

const UNCHECKED = { checked: false, checkedAt: null, checkedBy: null, checkedShopId: null } as const;
/** "Urgent" and the due date belong to one time on the list: cleared once bought or taken off. */
const NO_PRIORITY = { urgent: false, dueDate: null } as const;

/** Puts an item on the shopping list, freshly unticked. */
export function addToListPatch(now: number, uid: string): Patch {
  return { onList: true, ...UNCHECKED, listAddedAt: now, listAddedBy: uid, updatedAt: now, updatedBy: uid };
}

/** Takes an item off the list without buying it. */
export function removeFromListPatch(now: number, uid: string): Patch {
  return { onList: false, ...UNCHECKED, ...NO_PRIORITY, updatedAt: now, updatedBy: uid };
}

/** Ticks or unticks an item, remembering in which shop. */
export function checkPatch(checked: boolean, shopId: string, now: number, uid: string): Patch {
  if (!checked) return { ...UNCHECKED, updatedAt: now, updatedBy: uid };
  return { checked: true, checkedAt: now, checkedBy: uid, checkedShopId: shopId, updatedAt: now, updatedBy: uid };
}

/** The items "Terminer les courses" clears: those ticked in that shop, or every ticked item when no shop is given. */
export function finishTargets(items: Item[], shopId: string | null): Item[] {
  return items.filter((i) => i.onList && i.checked && (shopId === null || i.checkedShopId === shopId));
}

/** Takes a bought item off the list and remembers when it was bought. */
export function finishPatch(item: Item, now: number, uid: string): Patch {
  return { onList: false, ...UNCHECKED, ...NO_PRIORITY, lastBoughtAt: item.checkedAt ?? now, updatedAt: now, updatedBy: uid };
}

/** The list fields exactly as they were, to undo a removal or a "Terminer les courses". */
export function restorePatch(item: Item): Patch {
  return {
    onList: item.onList,
    listAddedAt: item.listAddedAt,
    listAddedBy: item.listAddedBy,
    checked: item.checked,
    checkedAt: item.checkedAt,
    checkedBy: item.checkedBy,
    checkedShopId: item.checkedShopId,
    urgent: item.urgent,
    dueDate: item.dueDate,
    lastBoughtAt: item.lastBoughtAt,
    updatedAt: item.updatedAt,
    updatedBy: item.updatedBy,
  };
}

/** A new item known only by its name, on the list or not. */
export function newItem(name: string, now: number, uid: string, onList: boolean): Omit<Item, 'id'> {
  const trimmed = name.trim();
  return {
    name: trimmed,
    nameKey: normalize(trimmed),
    brand: '',
    quantity: '',
    note: '',
    aisleId: null,
    aisleByShop: {},
    shopIds: [],
    thumb: null,
    photoVersion: 0,
    onList,
    listAddedAt: onList ? now : null,
    listAddedBy: onList ? uid : null,
    checked: false,
    checkedAt: null,
    checkedBy: null,
    checkedShopId: null,
    urgent: false,
    dueDate: null,
    forWhom: null,
    useCount: onList ? 1 : 0,
    lastBoughtAt: null,
    createdAt: now,
    createdBy: uid,
    updatedAt: now,
    updatedBy: uid,
  };
}
