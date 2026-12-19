---
status: accepted
---

# Google Agenda from the phones: one-way sync of planned tasks

A task with a date (its `slot`) appears as an event in the household's Google agenda. The sync runs on the phones, straight against the Google Calendar API, so the app keeps needing no server of its own (ADR 0001). This is an exception (the other is Open Food Facts, ADR 0009) to "the phones talk only to Firebase and GitHub": `https://www.googleapis.com/calendar/v3` and, to disconnect, `https://oauth2.googleapis.com/revoke`.

## How it works

- **One-way, app to agenda.** A change made in Google Agenda is overwritten by the next edit in the app, and an event deleted there comes back at the next edit. A task with only a deadline (`dueDate`) never creates an event; only a planned slot does. The claim ("Je m'en occupe") is not in the event. No reminders are set: `reminders` is sent on insert only, so one added by hand survives later edits.
- **Which agenda.** One per household, in `households/{hid}.calendar` (`{id, name, setBy, setAt}`), chosen in Réglages among the agendas the signed-in account can write to. Each phone connects its own Google account once; any connected phone syncs every task. Choosing another agenda raises `calendarRev` of every open planned task, so they move.
- **Access token.** The native plugin `CalendarAuth` asks Google's `AuthorizationClient` for a token. The first call shows Google's consent screen; later calls return a fresh token with no screen (verified on the owner's phone). The token lives in the web layer's memory only (reused for 50 minutes): never in Firestore, localStorage or the logs. A localStorage flag keyed by user only remembers that this phone is connected. When Google needs the user again the screen never opens by itself: a banner in Tâches and the Réglages section offer "Reconnecter". `grantedScopes` also contains the identity scopes, so the code checks that it contains `calendar.events`, never that it equals the request.
- **Scopes.** `calendar.events` and `calendar.calendarlist.readonly`.
- **Consent screen: "In production", unverified.** A one-time "application non validée" screen (Paramètres avancés, then Accéder à _todo) and a 100-user cap, which a household of two never reaches. Not "Testing", where the consent expires every 7 days.
- **Revision and synced revision.** A change that affects the event (title, note, place, slot, done or undone, delete, undelete, agenda change) does `calendarRev: increment(1)`, never read-then-add, so two phones editing offline both count. Claims and deadlines do not. A phone that synced writes `calendarSyncedRev` (the revision it read) and `calendarEvent` (`{calendarId, eventId}`). A task waits while `calendarRev > calendarSyncedRev`. Tasks with a write not yet sent (`hasPendingWrites`) are skipped, and so are tasks with an Undo timer (`purgeAfter`).
- **Deterministic event ids.** `eventIdFor(taskId)` = `todo` + base32hex of the task id: two phones syncing the same task insert the same id, the second gets 409 and patches. After a deletion Google keeps the id as a cancelled event: inserting it again returns 409, and a patch with `status: 'confirmed'` brings it back (checked on a phone), so no generation counter is needed.
- **Tombstones.** Deleting a task whose event may exist hides it with `deletedAt`. A phone deletes the event, then the task. It waits until the Undo toast is gone, so Undo still finds the task. Undo raises the revision, which creates the event again.
- **Done.** The event stays, its title starts with "✓ ", it is grey (`colorId` 8) and `transparent` (not busy). Undoing restores it. "Effacer les tâches faites" removes the tasks from the app and leaves their events.
- **Failures.** A refused token (401) is forgotten once and the call repeated. No access to the agenda (403, 404) stops the sync with a banner naming the agenda. Rate limits, server errors and a refused request make that task wait 30 s, doubling up to 30 min; other tasks go on. Offline, the sync waits for the network. A pass handles at most 25 tasks.

## Rejected

- **Cloud Functions** (a server-side sync): needs the billing plan, against ADR 0001.
- **A sync on the NAS**: the second person has no Tailscale, and the NAS would become a dependency of the phones.
- **`signInWithGoogle({scopes})` of `@capacitor-firebase/authentication`**: it returns a token but cannot refresh it silently, so the account chooser would come back every hour.
- **A web OAuth client with PKCE and a refresh token on the phone**: it needs a client secret and secure storage of a long-lived token.
- **Google Apps Script**: a second deployment with its own quotas and consent.

## Consequences

- The owner turns on the Calendar API and publishes the consent screen once (`docs/firebase-setup.md` step 13). The rules must be deployed before the first release that has tasks.
- Calendar sync only exists in the Android app; the web build says so in Réglages.
- The app adds `com.google.android.gms:play-services-auth` and the plugin `com.tmycode.calendarauth.CalendarAuthPlugin`, registered by hand in `MainActivity` like the updater.
- If Google changes the unverified-app rules, the fallback is to submit the consent screen for verification (the Calendar scopes are sensitive, not restricted).
- Personal tasks and their per-member agenda: ADR 0007.
