# Context: words used on screen and in code

The app is in French; code uses the English names on the right. Use the French word in every screen text.

| On screen (French) | In code | Meaning |
|---|---|---|
| Courses | `Home`, `/` | The shopping list and shops to visit. The app opens here. |
| Tâche | `task` (`Task`) | A shared task for either household member or a personal task. |
| « Pour moi seul », Perso | `scope: 'personal'`, `users/{uid}/tasks` | Only its creator sees it in the app. Planned tasks go to their own agenda. |
| Mon agenda perso | `users/{uid}.personalCalendar` | The member’s own agenda, chosen in Réglages and synced only from their phone. |
| Quand | `slot` | A date, optionally with a local time and duration. No time means all day. |
| Lieu | `place` | Free text for where to do the task. |
| À faire avant le, En retard | `dueDate` | A task deadline independent of its planned date. « En retard » once it has passed. |
| Qui | `claimedBy` | The member in charge of a task: « Personne », « Moi » (formerly the « Je m’en occupe » button) or the other member. |
| Confier | `claimedBy` set by someone else | To give a task to the other member; they can be told. |
| Notifications | `users/{uid}.notify`, `pushTokens` | What this member is told on their phones: « Tâche confiée », « Liste des courses modifiée » (ADR 0012). |
| Fait | `done` | A completed task, kept in the collapsed section until cleared. |
| Effacer les tâches faites | `clearDoneTasks` | Removes completed tasks from the list, with Undo. |
| Agenda du foyer | `household.calendar` | The shared Google agenda that planned shared tasks are sent to, chosen in Réglages > Google Agenda. Each phone connects its own Google account. |
| Google Agenda | `CalendarAuth`, `calendar/sync.ts` | One-way sync of planned tasks (app to agenda), run from the phones. Done tasks stay as « ✓ … », grey. « Agenda en attente » marks a task not sent yet. |
| Liste | `list`, `onList` | The shopping list: the articles to buy now. An article is "on the list" when `onList` is true. |
| Article | `item` (`Item`) | Something that can be bought. The memory of all articles is kept, so it can be added again in two taps. |
| Articles (the memory) | `items` | Every article ever created, on the list or not. |
| Magasin | `shop` (`Shop`) | A place to buy: physique (`kind: 'store'`) or en ligne (`kind: 'online'`). |
| Rayon | `aisle` (`ShopAisle`) | A section of one shop, set up in that shop's page (`Shop.aisles`). |
| Ordre des rayons | `Shop.aisles` | The order of `Shop.aisles`: how that shop's rayons are walked. Set per shop. |
| Rayon chez … | `aisleByShop` | An article's rayon in one shop (`shopId` to rayon id). |
| Sans rayon | `NO_AISLE` | The section of the articles with no rayon (or a deleted one) in a shop. |
| À acheter | `TO_BUY` | The single section of a shop that has no rayons. |
| Effacer les anciens rayons | `clearLegacyAisles` | One-time cleanup of the old household-wide rayons. |
| Catégorie | `kind: 'category'` | An item that groups articles (« Petit déjeuner »). It goes on the list and is ticked like an article. |
| Articles de la catégorie | `categoryIds` | On each article: the ids of the categories it belongs to (at most 20). |
| Choisir | `CategoryPicker`, `chooseFromCategory` | The screen to pick which articles of a category to buy: at home they go on the list, in a shop they are ticked. |
| Historique | `History`, `/historique` | The trips of « Terminer les courses », newest first, kept one year in the app (ADR 0011). |
| Sortie de courses | `Trip`, `households/{hid}/trips` | One « Terminer les courses »: date, shop, who, the articles bought. Screen « Sortie » (`TripView`). |
| Scanner les produits | `applyTripScan`, `matchScan` | On a trip, scan what was bought: it sets the reference and records the purchase; the scanner opens again after each product (Android app only). For two days after a trip, the home screen offers it (`ScanOffers`). |
| Autre article (Sortie) | `ScanTarget` | A scanned product bought without being on the list: its article, known or new, is added to the trip. |
| Référence | `ProductRef`, `refs` | A product of an article (« Marque Exemple 500 g »), at most 10 per article. |
| A plu, N’a pas plu | `opinion` (`'liked'`, `'disliked'`) | The household's opinion of a reference (one for both). |
| Achats | `purchases` | When (and where) a reference was bought, at most 12, recorded by « Terminer les courses ». |
| Catalogue des produits | `household.products`, `rememberProduct` | The household's barcode → product name list, shared by both phones; filled by scans and saved references (ADR 0010). |
| Code-barres | `barcode` | The digits of a reference's barcode (8, 12, 13 or 14), typed or scanned with « Scanner le code-barres » (Android app only). A scan fills an empty name from the catalogue, else from Open Food Facts (`lookupProductName`). |
| Produit demandé, « Ce produit : … » | `wantedRefId`, `wantedRef` | The exact reference to buy this time. Without one, « D’habitude : … » only recalls the usual reference (`preferredRef`). Cleared like `urgent`. |
| Produit pris | `checkedRefId` | The reference taken while the article is ticked. |
| Acheté il y a… | `formatSince` | How long ago an article was last bought (« Jamais acheté » if never). |
| Foyer | `household` | The two people who share the list. Both members see shared tasks. |
| Coché, Acheté | `checked` | An article ticked in a shop while shopping. |
| Urgent | `urgent` | An article to buy first: shown with a red chip, at the top of its aisle. Cleared once bought or taken off the list. |
| Pour quand (Aujourd’hui, Choisir date), échéance | `dueDate` | A date (`YYYY-MM-DD`) by which to buy the article. Overdue or within two days, it goes to the top of its aisle like an urgent one. Cleared like `urgent`. |
| Pour qui | `forWhom` | Who an article is for: « Moi », the other member, or a person without an account (`otherNames`). Null means « Tout le monde » (no chip). Kept on the article for next time. |
| Autres personnes | `household.otherNames` | People of the household without an account (a child…), added in Réglages, who can be chosen in « Pour qui ». |
| Terminer les courses | `finishShopping` | Takes the articles ticked in this shop off the list. |
| Magasins (Courses) | shop picker | The home screen's buttons, on one line that scrolls sideways on a phone: one per shop with articles on the list (a shop with none is left out), physical shops first, then online shops, marked « En ligne ». |
| Ajout rapide | quick add (`QuickAdd`, `suggestLevels`) | The field at the bottom of the home screen. It suggests categories, articles and exact products (« Produit »), and creates an article or a category. In a shop it opens from the « + » next to « Terminer les courses ». |
| Ajouter une tâche | `TaskQuickAdd`, `parseTask` | The field at the bottom of Tâches. It reads natural French (« demain 9h », « pendant 45 min », « avant vendredi », `@lieu`, `#perso`, `!moi`) into the task's fields; recognized words are highlighted and shown as chips that can be dismissed. |
| Magasin non choisi | no shop (`shopIds` empty) | An article with no shop appears in every shop, under this heading. |
| Plus de détails | `ItemForm` | The folded part of the article form: Photo, Marque, Note, Catégories, Références. Closed, it names what is filled. |
| Photo | `thumb`, `photos/{itemId}` | A small thumbnail in the article, the full photo in its own document. |
