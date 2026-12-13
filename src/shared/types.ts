// The data model: the shape of the Firestore documents (docs/data-model.md). `id` is the document id and is not stored.

export type ShopKind = 'store' | 'online';

export interface Household {
  name: string;
  memberUids: string[];
  memberNames: Record<string, string>;
  invitedEmails: string[];
  createdAt: number;
  createdBy: string;
  schemaVersion: 1;
}

export interface UserDoc {
  householdId: string;
}

export interface Aisle {
  id: string;
  name: string;
  defaultOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface Shop {
  id: string;
  name: string;
  kind: ShopKind;
  aisleOrder: string[];
  sortOrder: number;
  archived: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Item {
  id: string;
  name: string;
  nameKey: string;
  brand: string;
  quantity: string;
  note: string;
  aisleId: string | null;
  shopIds: string[];
  /** `data:image/webp;base64,...`, at most 16 000 characters. */
  thumb: string | null;
  /** 0 = no photo; bumped on each new photo. */
  photoVersion: number;
  onList: boolean;
  listAddedAt: number | null;
  listAddedBy: string | null;
  checked: boolean;
  checkedAt: number | null;
  checkedBy: string | null;
  checkedShopId: string | null;
  /** Marked "Urgent": shown first. Missing in older documents (read as false). */
  urgent: boolean;
  /** "À acheter avant le": a local date `YYYY-MM-DD`, or null. Missing in older documents (read as null). */
  dueDate: string | null;
  useCount: number;
  lastBoughtAt: number | null;
  createdAt: number;
  createdBy: string;
  updatedAt: number;
  updatedBy: string;
}

/** The full photo of an item. The document id is the item id. */
export interface Photo {
  version: number;
  data: string;
  width: number;
  height: number;
  updatedAt: number;
}

export type ItemFields = Pick<Item, 'name' | 'brand' | 'quantity' | 'note' | 'aisleId' | 'shopIds' | 'urgent' | 'dueDate'>;
