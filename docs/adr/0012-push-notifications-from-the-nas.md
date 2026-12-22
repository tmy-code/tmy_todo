---
status: accepted
---

# Push notifications, sent by the NAS

A member is told on their phone when the other one gives them a task or changes the shopping list. The phones receive with Firebase Cloud Messaging; the sender is the NAS container of ADR 0004, in a worker thread (`backup/notify-loop.ts`) beside the nightly export. It listens to `users`, `households` and each household's `items` and `tasks`, never writes Firestore, and needs one more permission: `cloudmessaging.messages.create`.

## What is stored

- « Qui » reuses `claimedBy` / `claimedAt`. A member can name another one; whoever wrote the change of `claimedBy` (`updatedBy`) is the assigner. It is saved with the form. `doneBy` stays self-only, and a personal task can only be claimed by its owner.
- `users/{uid}.pushTokens` (at most 10, the oldest makes room) and `users/{uid}.notify {tasks, shopping}` (a missing switch is on). The nightly export leaves the tokens out.
- `/data/notifier.json`: the last state already told, `{version, households: {hid: {items, tasks}}}`. It is written **before** sending, so a notification is never sent twice; a failed send is lost. No file, an unreadable one or another `version`: silent baseline. Raise `VERSION` whenever `sig` or an entry changes.

## What is told

- The saved state is compared with the current one, never timestamps: what is done then undone says nothing. After a stop, the first snapshot is compared with the saved state; assignments older than 24 h at start are skipped.
- Quiet time: the list is sent 120 s after its last relevant change, a task 15 s after.
- List: added, removed, or edited (name, brand, quantity, note, urgent, due date, « Pour qui », shops) on an article on the list and not ticked. Ticking never notifies nor extends the quiet time. « Terminer les courses », taking a category off the list and permanent deletion are silent. Photos, references, rayons, categories and `useCount` are ignored.
- Tasks: an open task newly given to a member by another one.
- One Android channel, `household` (« Foyer »). No automatic permission question: the one of the updater (ADR 0005) is reused, and Réglages offers to turn notifications on.
- A token FCM no longer knows is skipped in memory until the next start.
- The worker has a capped heap. If it stops, the export goes on and the worker starts again an hour later.
- Logs hold counts and error codes only, never tokens, names or titles.

## Considered Options

- **Cloud Functions** — rejected: needs billing (ADR 0001).
- **A token subcollection** — rejected: one more live listener on the phones.
- **FCM topics** — rejected: any instance of the app could subscribe.
- **Polling** — rejected: more reads and late notifications.

## Consequences

- No notification while the NAS is off (every night from 00:05 to 01:00); what changed is told when it comes back.
- Signing out removes the token from the account when online, and deletes it on the phone. Offline, the phone remembers to delete it: at the next signed-out start, or before the next account registers. Until then it can still receive the old notifications.
