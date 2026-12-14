---
status: accepted
---

# Personal tasks and a per-member agenda

## Context

A member needs tasks that only they see in the app. Version 1.42 must keep reading shared tasks. Planned personal tasks should appear in the member’s own Google agenda, and the nightly backup must include them.

## Decision

Store personal tasks in `users/{uid}/tasks/{id}`. Firestore rules restrict reads and writes to that uid and apply the existing task validator. The phone combines both lists for display and keeps the source collection in memory. The creation form defaults to shared and offers « Pour moi seul ». Quick add remains shared.

Store the chosen agenda’s real id, name and selection time in `users/{uid}.personalCalendar`. Each phone syncs shared tasks first and its member’s personal tasks second using ADR 0006. Without a personal agenda, planned personal tasks stay in the app. The pickers prevent choosing the same agenda for both purposes, and the phone stops personal sync if the household later selects that agenda.

## Options rejected

- A private document in the shared collection would cause the other member’s entire 1.42 query to fail. Firestore rules cannot filter the result.
- Under `households/{hid}/members/{uid}/tasks`, the member document would be missing. The NAS exporter traverses only existing documents. Creating and joining a household already create the user document.
- The Google alias `primary` follows the connected account and cannot reliably be compared with the household agenda id. The phone looks up the real primary id instead.

## Consequences

- The owner must deploy the rules before release. Earlier clients can still write just `householdId`.
- Changing scope requires deleting and recreating the task. Undo remains available.
- NAS administrators can read personal tasks in the unencrypted export. Google Calendar sharing permissions govern who can read events in the chosen agenda.
- Two additional Firestore listeners cover the member’s user document and personal tasks. No new index or server is needed.
