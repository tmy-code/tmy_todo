---
status: accepted
---

# Firebase (Spark plan) with one shared household, no server of our own

The shopping list is shared by two people on two phones, in the shop, on mobile data. The other apps reach the NAS over Tailscale, but the second person has no Tailscale and should not need it. So the app's data lives in Firebase: Authentication with Google, and Firestore with its offline cache, on the free Spark plan. One household document lists the member uids; everything else lives under `households/{hid}/` and the security rules restrict it to the members. The second person joins through an invitation by email.

## Considered Options

- **A server on the NAS, like the other apps** — rejected: the second phone would need Tailscale (or the NAS exposed to the internet), and the list is useless when the NAS or the VPN is down.
- **A paid backend, or Firebase Blaze** — rejected: the app must cost nothing and must never be able to run up a bill.
- **Cloud Functions and Cloud Storage** — not available on Spark without billing. Photos go in Firestore documents (ADR 0003); every rule is enforced by the security rules instead of server code.
- **Sync through a file or a shared note** — rejected: no real-time updates, no offline queue, conflicts to solve by hand.

## Consequences

- There is no server to maintain and the phones work offline: Firestore's persistent cache and its queue of unsent writes are the whole outbox. Nothing is awaited by the screens.
- The security rules are the only access control. They are tested on the Firestore emulator (`npm run test:rules`).
- On Spark there is no budget alert: exceeding a quota makes calls fail until the daily reset, without any charge. The app shows a calm error banner. Expected use stays under 5% of every quota.
- The data is outside the NAS, so a nightly read-only export brings a copy back (ADR 0004).
- The Firebase web settings are public client config, but they are kept out of git and injected at build time (ADR 0002).
