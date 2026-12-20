/** Size limits of an item's categories and product references; also checked in firestore.rules (sizes only). */
export const MAX_REFS = 10;
export const MAX_PURCHASES = 12;
export const MAX_CATEGORY_IDS = 20;
export const REF_NAME_MAX = 80;
/** Products kept in the household catalogue (ADR 0010). The rules allow 600: the slack covers two phones adding at once when the map is full. */
export const MAX_CATALOGUE = 500;
/** Lines kept in one trip (docs/adr/0011); the rules allow the same. */
export const MAX_TRIP_LINES = 200;
export const TRIP_RETENTION_DAYS = 365;
