---
status: accepted
---

# Household product catalogue

The owner wants every scanned product kept for later, shared by both phones, even when the reference is never saved.

## Decision

A bounded map `products` in the household document: `{barcode: {name, at}}` (barcode digits only, name 1 to 80 characters, `at` client epoch ms of the last write). The code keeps at most 500 entries (`MAX_CATALOGUE`) and the rules allow 600; when a new barcode would pass 500, the same patch removes the entries with the oldest `at`.

- A scan looks in the catalogue first, then asks Open Food Facts (ADR 0009). A barcode found in the catalogue is not looked up.
- `rememberProduct(barcode, name, 'lookup')` never replaces an existing entry. `'user'` (saving a reference with a barcode) does.
- Writes are `updateDoc` patches on `products.<barcode>` (`deleteField()` to evict), never the whole map.

## Rejected

- **A `products/{barcode}` collection read on demand**: a miss offline when the other phone scanned, one read per scan, a new rules entry.
- **A `products/` collection with a 7th listener**: the cost ADR 0008 rejected.
- **Deriving it from saved references**: cannot keep scans that were never saved.
- **Local storage on each phone**: not shared, not backed up.

## Consequences

- Still six listeners, no new collection, schema version 1.
- About one write per new scanned product and one per renamed saved reference, and one household read per phone per write. The household document (at most about 70 KB when full) is re-sent on each catalogue write: negligible egress.
- The last write wins per barcode.
- An invited user who has not joined yet can read the catalogue (like the rest of the household document).
- The NAS export includes it unchanged (`backup/firestore-export.ts` copies household documents as they are).
- Older apps ignore it.
- There is no screen to browse or edit it: fix a name by saving a reference.
