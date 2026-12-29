import type { Item, ItemFields } from './types.ts';
import { appendPurchase } from './product-refs.ts';
import { sameAisleMap } from './shop-aisles.ts';
import { normalize } from './text.ts';

/** The fields a write changes. `useCount` is never set here: the client adds `increment(1)` when adding to the list. */
export type Patch = Partial<Omit<Item, 'id' | 'useCount'>>;

const UNCHECKED = { checked: false, checkedAt: null, checkedBy: null, checkedShopId: null, checkedRefId: null } as const;
/** "Urgent", the due date and the exact product wanted belong to one time on the list: cleared once bought or taken off. */
const ONE_TIME_CLEARED = { urgent: false, dueDate: null, wantedRefId: null } as const;

/** Puts an item on the shopping list, freshly unticked; with `wantedRefId`, that exact product is wanted. */
export function addToListPatch(now: number, uid: string, wantedRefId: string | null = null): Patch {
  return { onList: true, ...UNCHECKED, wantedRefId, listAddedAt: now, listAddedBy: uid, updatedAt: now, updatedBy: uid };
}

/** Takes an item off the list without buying it. */
export function removeFromListPatch(now: number, uid: string): Patch {
  return { onList: false, ...UNCHECKED, ...ONE_TIME_CLEARED, updatedAt: now, updatedBy: uid };
}

/** Ticks or unticks an item, remembering in which shop and, when it is already known, which reference was taken. */
export function checkPatch(checked: boolean, shopId: string, now: number, uid: string, refId: string | null = null): Patch {
  if (!checked) return { ...UNCHECKED, updatedAt: now, updatedBy: uid };
  return { checked: true, checkedAt: now, checkedBy: uid, checkedShopId: shopId, checkedRefId: refId, updatedAt: now, updatedBy: uid };
}

/** The items "Terminer les courses" clears: those ticked in that shop, or every ticked item when no shop is given. */
export function finishTargets(items: Item[], shopId: string | null): Item[] {
  return items.filter((i) => i.onList && i.checked && (shopId === null || i.checkedShopId === shopId));
}

/** Takes a bought item off the list and remembers when it was bought. */
export function finishPatch(item: Item, now: number, uid: string): Patch {
  const at = item.checkedAt ?? now;
  // The purchase of the reference taken is recorded in the same write, so Annuler undoes it too.
  const refs = item.checkedRefId ? { refs: appendPurchase(item.refs ?? [], item.checkedRefId, { at, shopId: item.checkedShopId }) } : {};
  return { onList: false, ...UNCHECKED, ...ONE_TIME_CLEARED, ...refs, lastBoughtAt: at, updatedAt: now, updatedBy: uid };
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
    checkedRefId: item.checkedRefId ?? null,
    ...(item.checked && item.checkedRefId ? { refs: item.refs } : {}),
    urgent: item.urgent,
    dueDate: item.dueDate,
    wantedRefId: item.wantedRefId ?? null,
    lastBoughtAt: item.lastBoughtAt,
    updatedAt: item.updatedAt,
    updatedBy: item.updatedBy,
  };
}

/** What an edit changes, so only that is written. A blank name is left out: the old one stays. */
export function itemChanges(before: ItemFields, after: ItemFields): Partial<ItemFields> {
  const next = { ...after, name: after.name.trim() || before.name };
  const changed = (Object.keys(next) as (keyof ItemFields)[]).filter((key) =>
    key === 'aisleByShop' ? !sameAisleMap(before.aisleByShop, next.aisleByShop) : JSON.stringify(before[key]) !== JSON.stringify(next[key]),
  );
  return Object.fromEntries(changed.map((key) => [key, next[key]]));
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
    kind: 'article',
    categoryIds: [],
    refs: [],
    checkedRefId: null,
    wantedRefId: null,
    useCount: onList ? 1 : 0,
    lastBoughtAt: null,
    createdAt: now,
    createdBy: uid,
    updatedAt: now,
    updatedBy: uid,
  };
}

/** A new category: an item of kind 'category', on the list or not. */
export function newCategory(name: string, now: number, uid: string, onList: boolean): Omit<Item, 'id'> {
  return { ...newItem(name, now, uid, onList), kind: 'category' };
}

/** Chooses (or clears, with null) the reference taken for an item that is ticked. */
export function chooseRefPatch(refId: string | null, now: number, uid: string): Patch {
  return { checkedRefId: refId, updatedAt: now, updatedBy: uid };
}
