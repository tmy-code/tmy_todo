---
status: accepted
---

# Shopping history and yearly archive

The household wants to see each shopping trip (when, where, what), note afterwards which product was bought by scanning it, and keep a yearly record on the NAS.

## Decision

A collection `households/{hid}/trips/{tripId}`: one document per « Terminer les courses », `{date, shopId, finishedBy, lines[{itemId, name, refId, barcode}]}` (`date` is the client epoch ms of the finish, at most 200 lines). `finishShopping` writes it in the same batch as the item patches, and Annuler deletes it in the same batch.

- The screens « Historique » (`/historique`) and « Sortie » (`/historique/<id>`) read trips on demand, cache first then server, 20 per page. The permanent listeners stay six; « Sortie » follows its one trip while it is open, so two phones scanning together keep each other's lines.
- « Scanner les produits » (Android app) matches a scan to a line, or creates a reference, records the purchase on the reference without duplicate (`insertPurchase`, same `at` as the trip) and updates the line, in one batch. The scanner opens again after each product until it is closed. A product bought without being on the list adds a line.
- The scan happens at home, after the shopping: for two days the home screen offers each recent trip (« Scanner les produits », at most three), on both phones, until it is hidden on that phone. A listener limited to those three trips runs only while the home screen is open; it also follows Annuler.
- A scanned article was bought: if it was still on the list, unticked, since before the trip, it leaves the list. Added after the trip, it stays.
- The app keeps one year: when the history screen opens, once per session and online, trips older than 365 days are deleted (up to 100).
- The NAS container builds a yearly archive (`archive/courses-<year>.json` and `.csv` for Excel) from each night's export folder, so it costs no Firestore read. Archived trips are never removed.
- A category can no longer be ticked on its own in a shop: the user picks at least one article (or types one). Unticking an already ticked category still works, and `newTrip` leaves categories out as a safety net for older apps.

## Rejected

- **Trips inside the household or item documents**: unbounded growth of documents read by the listeners.
- **A seventh permanent listener on `trips`**: the cost ADRs 0008 and 0010 rejected, for a screen opened rarely.
- **A Cloud Function purge**: no server and no billing (ADR 0001).

## Consequences

- Older apps ignore `trips`; no existing field changes; schema version stays 1. Older apps that finish a shopping record no trip.
- The rules (`trips` in the allowed list, `validTrip`) must be deployed before the release (`npm run deploy:rules`).
- Writes: +1 per finish and per Annuler; a scan is at most 2 writes. Reads: a history page is at most 20.
- The archive is unencrypted on the NAS, like the export (ADR 0004).
