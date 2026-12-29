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
  calendar?: HouseholdCalendar | null;
  /** People of the household without an account (a child…), `{id: prénom}`. Missing in older documents. */
  otherNames?: Record<string, string>;
  /** Household product catalogue (ADR 0010). Missing in older documents. */
  products?: ProductCatalogue;
}

/** A product the household scanned or named (ADR 0010). `at`: client epoch ms of the last write. */
export interface CatalogueEntry {
  name: string;
  at: number;
}

/** Barcode (digits, as normalizeBarcode returns them) to entry. */
export type ProductCatalogue = Record<string, CatalogueEntry>;

export type TaskScope = 'household' | 'personal';

/** What the sync needs of an agenda. */
export interface AgendaRef {
  id: string;
  name: string;
}

/** "Mon agenda perso", in users/{uid}. Only its owner reads or writes it. */
export interface PersonalCalendar extends AgendaRef {
  setAt: number;
}

export interface HouseholdCalendar extends AgendaRef {
  setBy: string;
  setAt: number;
}

export interface TaskSlot {
  date: string;
  /** Local HH:MM, null for the whole day. */
  time: string | null;
  durationMin: number;
}

export interface CalendarEventRef {
  calendarId: string;
  eventId: string;
}

export interface Task {
  id: string;
  title: string;
  note: string;
  place: string;
  slot: TaskSlot | null;
  /** Local YYYY-MM-DD, independent of the planned slot. */
  dueDate: string | null;
  claimedBy: string | null;
  claimedAt: number | null;
  done: boolean;
  doneAt: number | null;
  doneBy: string | null;
  /** Hidden, awaiting either physical deletion or removal of its calendar event. */
  deletedAt: number | null;
  /** Delete after the Undo window without touching any event. */
  purgeAfter?: number | null;
  calendarRev: number;
  calendarSyncedRev: number;
  calendarEvent: CalendarEventRef | null;
  createdAt: number;
  createdBy: string;
  updatedAt: number;
  updatedBy: string;
}

/** Client-only: a task with its source collection. The scope is never stored. */
export interface ScopedTask extends Task {
  scope: TaskScope;
}

export type TaskFields = Pick<Task, 'title' | 'note' | 'place' | 'slot' | 'dueDate' | 'claimedBy'>;

/** What a member wants to be told about on their phones (ADR 0012). */
export interface NotifyPrefs {
  tasks: boolean;
  shopping: boolean;
}

export interface UserDoc {
  householdId: string;
  personalCalendar?: PersonalCalendar | null;
  /** A missing key means true. */
  notify?: Partial<NotifyPrefs>;
  /** FCM tokens of this member's phones, at most 10, oldest first. */
  pushTokens?: string[];
}

/** A rayon of one shop. Its position in Shop.aisles is the walking order. */
export interface ShopAisle {
  id: string;
  name: string;
}

export interface Shop {
  id: string;
  name: string;
  kind: ShopKind;
  /** This shop's rayons in walking order. Missing in older documents (read as []). */
  aisles: ShopAisle[];
  /** Legacy (household-wide rayons): always [] now; still written on new shops because older apps read it. */
  aisleOrder: string[];
  sortOrder: number;
  archived: boolean;
  createdAt: number;
  updatedAt: number;
}

export type ItemKind = 'article' | 'category';
export type RefOpinion = 'liked' | 'disliked' | null;

/** One time a product reference was bought. */
export interface RefPurchase {
  at: number;
  shopId: string | null;
}

/** A product reference of an article: "Marque Exemple 500 g", with the household's opinion and when it was bought. */
export interface ProductRef {
  id: string;
  /** 1 to 80 characters. */
  name: string;
  /** '' or 8, 12, 13 or 14 digits. */
  barcode: string;
  opinion: RefOpinion;
  /** Oldest first, at most 12. */
  purchases: RefPurchase[];
  createdAt: number;
}

export interface Item {
  id: string;
  name: string;
  nameKey: string;
  brand: string;
  quantity: string;
  note: string;
  /** Legacy, always null: kept so older apps can save their form. */
  aisleId: string | null;
  /** "Rayon chez …": shopId -> ShopAisle.id. Missing in older documents (read as {}). Unknown ids mean no rayon. */
  aisleByShop: Record<string, string>;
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
  /** "Pour quand": a local date `YYYY-MM-DD`, or null. Missing in older documents (read as null). */
  dueDate: string | null;
  /** "Pour qui": a member uid or an `otherNames` id; null for everyone. Kept from one time on the list to the next.
   *  Missing in older documents (read as null). */
  forWhom: string | null;
  /** 'category' groups articles (Choisir). Missing in older documents (read as 'article'). */
  kind: ItemKind;
  /** The categories an article belongs to, at most 20. Missing in older documents (read as []). */
  categoryIds: string[];
  /** The product references of an article, at most 10. Missing in older documents (read as []). */
  refs: ProductRef[];
  /** The reference taken while the article is ticked; only counts while `checked`. Missing in older documents (read as null). */
  checkedRefId: string | null;
  /** "Produit demandé": the exact reference to buy this time, null for any. Only counts while on the list, cleared like `urgent`.
   *  Missing in older documents (read as null). */
  wantedRefId: string | null;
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

export type ItemFields = Pick<Item, 'name' | 'brand' | 'quantity' | 'note' | 'aisleByShop' | 'shopIds' | 'urgent' | 'dueDate' | 'forWhom'>;

/** One article of a « Sortie de courses », snapshotted at finish time; refId/barcode can be set later by a scan. */
export interface TripLine {
  itemId: string;
  name: string;
  refId: string | null;
  barcode: string;
}

/** households/{hid}/trips/{id} (docs/adr/0011). `date`: client epoch ms of « Terminer les courses ». */
export interface Trip {
  id: string;
  date: number;
  shopId: string | null;
  finishedBy: string;
  lines: TripLine[];
}
