---
status: accepted
---

# Photos live in Firestore documents: a thumbnail in the item, the full photo apart

Cloud Storage needs a billing account, so photos go in Firestore, as data URI text compressed on the phone (WebP, JPEG as a fallback). Putting a roughly 100 KB photo in the item document would make every cold start download every photo: with 300 items that is about 30 MB each time, on mobile data in the shop, and it would use up the monthly egress quota.

So the item document holds only a small thumbnail (`thumb`, 128 px WebP, at most 16 000 characters, about 5 KB), and the full photo lives in its own document `households/{hid}/photos/{itemId}` (target about 140 000 characters, 300 000 at most). The full photo is loaded only when the article is opened, from the phone's cache when its `version` matches the item's `photoVersion`, from the server otherwise. The photo document is written in the same batch as the item.

## Considered Options

- **Photo inside the item document** — rejected for the egress and start-up cost above.
- **Cloud Storage** — rejected: needs billing.
- **A server on the NAS holding the photos** — rejected: the second phone has no access to the NAS (ADR 0001).

## Consequences

- The list, the shop views and the item memory only ever read thumbnails.
- A photo is only visible in full once online, unless it was opened before on that phone ("Photo disponible une fois en ligne").
- The limits are checked in the code (`src/shared/image-budget.ts`) and in the security rules.
- `photoVersion` only goes up, so a copy cached on a phone can never look current by accident.
- The NAS backup writes the full photos as files, one per item and version (ADR 0004).
