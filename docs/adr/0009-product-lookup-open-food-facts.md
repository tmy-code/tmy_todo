---
status: accepted
---

# Product name from Open Food Facts after a barcode scan

After « Scanner le code-barres » on a reference whose name is empty, the phone asks Open Food Facts for the product and fills in the name (first brand + product name, at most 80 characters). This adds a host to "the phones talk only to Firebase, GitHub and Google Calendar" (ADR 0001, 0006): `https://world.openfoodfacts.org/api/v2/product/<barcode>`.

## How it works

- **What is sent.** The barcode only, in the URL, without cookies or referrer. No account, no key, no name, no history. Open Food Facts is a free, open database: there is no billing and no charge is possible (ADR 0001).
- **When.** Only after a successful scan, and only if the name is empty. A typed barcode is not looked up. A name typed while the lookup runs is never overwritten.
- **Answer.** `src/shared/product-lookup.ts` (`nameFromLookup`, tested) reads `product_name_fr`, `product_name` and `brands`. The name is filled in the form and saved only when the user saves.
- **Failures.** Unknown product: a toast « Produit inconnu, tape son nom. ». Offline, an error or no answer in 5 s: nothing changes and no message, the user types the name as before.
- **Storage.** The found name is also kept in the household catalogue, and a barcode already in the catalogue is not looked up (ADR 0010).

## Rejected

- **UPCitemdb, other commercial APIs**: free quotas are small, coverage is mostly American, and a key would have to ship in the APK.
- **GS1 (Verified by GS1)**: paid.
- **Open Beauty Facts / Open Products Facts as well**: smaller databases; can be added later as a second call if food-only proves too narrow.

## Consequences

- Food products sold in France are mostly found; household and cosmetic products mostly are not.
- The photo of the product is not fetched: references have no thumbnail yet (ADR 0008, phase 2).
