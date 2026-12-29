---
status: accepted
---

# Categories and product references inside the items

## Context

The household buys by category (« petit déjeuner ») and chooses the article each time, wanting variety. It also wants to remember which product reference of an article was bought and liked, to buy it again.

## Decision

A category is an item with `kind: 'category'`. The membership is on the article (`categoryIds[]`). The product references are a bounded array `refs[]` inside the article, with at most 12 `purchases` each. The reference taken while shopping is `checkedRefId`, part of the tick state. « Terminer les courses » adds the purchase in the write it already makes, so recording history costs no extra write and Annuler covers it. Limits: 20 categories per article, 10 references, 12 purchases per reference (oldest dropped), name 80 characters, barcode 8, 12, 13 or 14 digits (the code only, no lookup). The rules check the sizes of `kind`, `categoryIds`, `refs` and `checkedRefId`; the code checks the content of `refs`.

## Options rejected

- A `categories/` collection: a seventh listener, an entry in the rules' allowed list, the list logic (rayons, Urgent, date, ticking, finishing) written twice, and older apps would not see a category on the list.
- A `products/` collection: the same listener and rules cost, and one extra write per purchase.
- References as documents of their own: the same costs, plus one read per article.

## Consequences

- No new collection, no new listener (still six), no change to the NAS exporter.
- An article weighs at most about 6.5 KB (10 references with 12 purchases each). If both phones edit the references of one article at the same moment, the last write wins; accepted for two people.
- Older apps show a category as a plain article and ignore the new fields; a purchase is not recorded if they finish the shopping.
- Phase 2: a thumbnail per reference inline (at most 16 000 characters, like `thumb`); never a `photos/` document, because the NAS exporter only saves `photos/{itemId}`.
- Phase 3 (done): scanning the barcode with `@capacitor-mlkit/barcode-scanning`, on the device, with no online lookup. It uses Google's ready-made scanner (`scan()`, from Google Play services): no camera permission and no scanner screen of our own; the module is downloaded at install (`barcode_ui` in the manifest) or on the first scan. A scan then looks up the product name on Open Food Facts (ADR 0009).
- The list accepts the three levels: a category, an article, or one exact reference of an article (`wantedRefId`). It is one reference at a time per article: two flavours wanted together are two articles, because an article is ticked once.
