# v2: Tâches and Google Agenda
From: Claude Code   Branch: claude/v2-tasks-handoff   Last commit: a3e9a6b (main) + this note

## Goal
Build v2 of tmy_todo: shared tasks (Tâches tab) and a one-way sync of planned tasks to the household's Google Agenda, run from the phones only. Done = two merged PRs, both titled in French (the titles become the in-app release notes):
- **PR A "Tâches partagées"**: rules, data and task screens, no calendar. Useful on its own.
- **PR B "Synchronisation avec Google Agenda"**: native auth plugin, sync engine, Réglages section. Starts with the phone spike (step 0).

## State
- Nothing of v2 is built. main has v1 (shopping lists), the in-app updater (ADR 0005) and the manifest hardening (#7).
- This design comes from Claude Code's architect agent. **The owner has not yet approved the product decisions below**: confirm them with the owner before writing code, and adjust the manifest if they change one.

## Product decisions (recommendation, to confirm with the owner)
1. **Navigation**: 4 bottom tabs: **Courses** (today's list home at `/`), **Tâches** (`/taches`), **Articles**, **Réglages**. Magasins moves into Réglages as a link. The app still opens on Courses; the update prompt stays tied to `/`. (5 tabs would break DESIGN-SYSTEM's "four entries".)
2. **Quick capture**: (a) a "+ Tâche" button in the top bar of every browsing screen opens `/tache/nouvelle` with the title focused; (b) a quick-add field at the bottom of Tâches, same pattern as the article quick add; (c) optional, recommended: an Android launcher shortcut "Nouvelle tâche". Voice = the keyboard microphone. No natural-language dates in v2.
3. **Task fields**: Titre, Lieu (free text), Note; **Quand** = date + optional time + duration (30 min, 1 h, 2 h, 3 h; default 1 h; no time = all-day); **Échéance** ("À faire avant le", date only). A deadline alone creates no calendar event; only a planned slot does.
4. **"Je m'en occupe"**: you can only claim for yourself, take a task over, or release it. No assigning, no counts, no notifications (enforced by the rules). The claim is not in the calendar event.
5. **Done task in the agenda**: keep the event, prefix "✓ ", grey (`colorId '8'`), `transparency: transparent`. Undo restores it.
6. **Done task in the app**: ticking (with Undo) moves it to a collapsed "Fait (n)" section, newest first, greyed and struck through. "Effacer les tâches faites" removes them (with Undo); their events stay. Nothing is cleared automatically.
7. **One-way sync, app → agenda.** Edits made in Google Agenda are overwritten at the next edit in the app; an event deleted in Agenda comes back at the next edit.
8. **Which agenda**: one per household, chosen in Réglages among the agendas the signed-in account can write to, stored in the household doc. Each phone connects its own Google account once. Any connected phone syncs every task. Changing the agenda moves open planned tasks.
9. **OAuth consent screen "In production", unverified** (one-time "application non validée" screen, 100-user cap). Not "Testing" (consent expires every 7 days). Scopes: `calendar.events`, `calendar.calendarlist.readonly`.
10. **No reminders** on events (`reminders: {useDefault:false, overrides:[]}` at insert only, so a reminder added by hand survives edits).
11. **Deleting a task deletes its event**, with a toast + Undo (no confirm dialog). Undo re-creates the event.

## Invariants (both PRs)
- Zero cost: Firebase Spark only. No Cloud Functions, Cloud Storage, billing, NAS or Tailscale. Phones talk only to Firebase, GitHub Releases, `https://www.googleapis.com/calendar/v3` and `https://oauth2.googleapis.com/revoke`.
- The Calendar access token lives in memory only: never in Firestore, localStorage or logs.
- **Never `await` a Firestore write in the UI**: use `fire(...)` / `reportWriteError` like v1. Timestamps are `Date.now()`, never `serverTimestamp()`. Updates are `updateDoc` patches, never a full `setDoc` over an existing doc.
- Every change that affects the event raises `calendarRev` with `increment(1)` (title, note, place, slot, done/undone, delete, undelete, agenda change). Never a read-then-`+1` (two phones offline would lose a change). Claim and due-date changes do not raise it.
- The sync engine skips tasks with `metadata.hasPendingWrites` and runs only on Android, connected to Google, online, `status==='ready'`, with an agenda chosen.
- A tasks-listener error must not put the app in the error state: Courses keeps working (e.g. rules not deployed yet). Set `tasksError` instead.
- Rules only add: `tasks` joins the allowed collections; `calendar` joins the keys a member may change on the household. Every rule change has tests in `test/rules/`. **Deploy the rules before the first v2 APK is released.**
- v1 clients must keep working: no existing field changes; `schemaVersion` stays 1; `household.calendar` is optional (`undefined`/`null` = none).
- UI: French with "tu", CONTEXT.md words, classes from `styles.css`, CSS variables only, dark only, 48 px tap targets, loading/empty/error/offline states, toast + Undo instead of confirm dialogs, forms are `entry` screens with leave guard and `sticky-actions`. Check 360 px and 1280 px.
- Public repo: no real emails, calendar ids, names or tokens in code, tests, fixtures or docs. OAuth client ids are not committed (they come from `google-services.json` / Play services). Never read `google-services.json`, `.env*`, `android-keys`, `*.jks`.
- ADRs 0001–0005 stay valid; ADR 0006 adds the Calendar exception.

## Next: PR A "Tâches partagées" (steps 1–9, 16–18 without calendar parts, 20–25, 27–29, 31–35, docs)

### 1. `firestore.rules` (modify)
- Household `update`, member branch: `affectedKeys().hasOnly(['name','invitedEmails','memberNames','calendar'])` and `validCalendar(request.resource.data)`. Join branch and `create` unchanged.
```
function validCalendar(d) {
  return !('calendar' in d) || d.calendar == null
    || (d.calendar is map && d.calendar.keys().hasOnly(['id','name','setBy','setAt'])
        && d.calendar.id is string && d.calendar.id.size() >= 1 && d.calendar.id.size() <= 300
        && d.calendar.name is string && d.calendar.name.size() <= 200
        && d.calendar.setBy is string && d.calendar.setAt is int);
}
```
- Collections: `coll in ['items','photos','shops','aisles','tasks']` for read and write, plus `&& (coll != 'tasks' || request.method == 'delete' || validTask(request.resource.data))`:
```
function isDate(s) { return s is string && s.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$'); }
function validTask(d) {
  return d.keys().hasOnly(['title','note','place','slot','dueDate','claimedBy','claimedAt','done','doneAt','doneBy',
           'deletedAt','calendarRev','calendarSyncedRev','calendarEvent','createdAt','createdBy','updatedAt','updatedBy'])
    && d.title is string && d.title.size() >= 1 && d.title.size() <= 200
    && d.note is string && d.note.size() <= 2000
    && d.place is string && d.place.size() <= 200
    && (d.slot == null || (d.slot is map && d.slot.keys().hasOnly(['date','time','durationMin']) && isDate(d.slot.date)
        && (d.slot.time == null || (d.slot.time is string && d.slot.time.matches('^[0-2][0-9]:[0-5][0-9]$')))
        && d.slot.durationMin is int && d.slot.durationMin >= 5 && d.slot.durationMin <= 1440))
    && (d.dueDate == null || isDate(d.dueDate))
    && d.done is bool
    && d.calendarRev is int && d.calendarSyncedRev is int
    && (d.calendarEvent == null || (d.calendarEvent is map && d.calendarEvent.keys().hasOnly(['calendarId','eventId'])
        && d.calendarEvent.calendarId is string && d.calendarEvent.calendarId.size() <= 300
        && d.calendarEvent.eventId is string && d.calendarEvent.eventId.size() <= 1024))
    // No assigning: claim for yourself, leave someone's claim untouched, or release it.
    && (d.claimedBy == null || d.claimedBy == request.auth.uid || (resource != null && d.claimedBy == resource.data.claimedBy))
    && (d.doneBy == null || d.doneBy == request.auth.uid || (resource != null && d.doneBy == resource.data.doneBy))
    && (resource != null || d.createdBy == request.auth.uid);
}
```
- Update the comment "v2 and later add their own collections to this list". (The `calendar` key is allowed in PR A already so the rules deploy once.)

### 2. `test/rules/household.test.ts` (modify)
Member sets/changes/clears a valid `calendar` (ok); bad shape: extra key, id > 300 chars (fail); a v1-shaped update (`name`, `invitedEmails`, `memberNames`) still ok; non-member cannot set `calendar`; the invite join cannot touch `calendar`.

### 3. `test/rules/tasks.test.ts` (create)
Same setup as `household.test.ts` (households `h1` with `alice`, `h2` with `carol`), a `validTask(over)` builder with fake values. Cases: member create/read/update/delete ok; non-member or signed out fail; empty or >200-char title fail; unknown key fail; bad `slot.date`, bad time, duration 0 or 2000 fail; badly shaped due date fail; create with another uid's `createdBy` fail; `claimedBy` = other member **fail**; = self ok; editing the title while leaving the other's claim ok; releasing to null ok; `doneBy` = other fail; `calendarRev` via `increment(1)` ok; `calendarEvent` with an extra key fail; `h2` member reading `h1/tasks` fail.

### 4. `src/shared/types.ts` (modify)
```ts
export interface HouseholdCalendar { id: string; name: string; setBy: string; setAt: number }
// In Household, add (optional, so v1-created docs still fit): calendar?: HouseholdCalendar | null;
export interface TaskSlot { date: string; /** 'HH:MM' local, null = all day */ time: string | null; durationMin: number }
export interface CalendarEventRef { calendarId: string; eventId: string }
export interface Task {
  id: string;
  title: string; note: string; place: string;
  slot: TaskSlot | null;
  /** 'YYYY-MM-DD', "À faire avant le". */
  dueDate: string | null;
  claimedBy: string | null; claimedAt: number | null;
  done: boolean; doneAt: number | null; doneBy: string | null;
  /** Set when deleted while an agenda event may exist: hidden, removed once its event is deleted. */
  deletedAt: number | null;
  calendarRev: number; calendarSyncedRev: number;
  /** Where the event currently lives; null = none. */
  calendarEvent: CalendarEventRef | null;
  createdAt: number; createdBy: string; updatedAt: number; updatedBy: string;
}
export type TaskFields = Pick<Task, 'title' | 'note' | 'place' | 'slot' | 'dueDate'>;
```
`schemaVersion` stays 1. v3 will add an optional `projectId`.

### 5. `src/shared/test-helpers.ts` (modify)
`makeTask(title: string, over?: Partial<Task>): Task`: open, unplanned, rev and synced rev 0, `createdBy: 'u1'`, timestamps 1.

### 6. `src/shared/local-date.ts` (+ test, create)
Pure wall-clock maths (UTC arithmetic on naive values):
```ts
export function todayIso(now: number, timeZone: string): string;            // 'YYYY-MM-DD' in that zone
export function addDaysIso(date: string, days: number): string;
export function addMinutesLocal(date: string, time: string, minutes: number): { date: string; time: string };
export function compareIso(a: string, b: string): number;
```
Tests: month/year rollover, minutes past midnight, `todayIso` near midnight UTC for `Europe/Paris`.

### 7. `src/shared/task-actions.ts` (+ test, create)
Pure patches, like `list-actions.ts`; the client adds `increment(1)` when `bumpRev`.
```ts
export type TaskPatch = Partial<Omit<Task, 'id' | 'calendarRev'>>;
export interface TaskWrite { patch: TaskPatch; bumpRev: boolean }
export function newTask(fields: Partial<TaskFields> & { title: string }, now: number, uid: string, claim: boolean): Omit<Task, 'id'>;
export function editWrite(before: Task, fields: TaskFields, now: number, uid: string): TaskWrite;   // only changed fields
export function doneWrite(done: boolean, now: number, uid: string): TaskWrite;                     // bumpRev true
export function claimWrite(claim: boolean, now: number, uid: string): TaskWrite;                  // bumpRev false
export function deleteKind(task: Task, calendar: HouseholdCalendar | null): 'hard' | 'tombstone';
export function tombstoneWrite(now: number, uid: string): TaskWrite;                               // deletedAt, bumpRev
export function undeleteWrite(now: number, uid: string): TaskWrite;                                // deletedAt null, bumpRev
export function clearableDone(tasks: Task[]): Task[];  // done && !deletedAt && calendarRev === calendarSyncedRev
export function slotEquals(a: TaskSlot | null, b: TaskSlot | null): boolean;
```
`newTask`: `calendarRev` 1 if a slot is given else 0, `calendarSyncedRev` 0; trims title and place. `editWrite.bumpRev` only if title, note, place or slot changed. `deleteKind` = `'tombstone'` when `calendarEvent != null` or (`slot != null` and `calendar != null`), else `'hard'`. Test every function, including a due-date-only edit (no bump) and `clearableDone` leaving out unsynced tasks.

### 8. `src/shared/task-view.ts` (+ test, create)
```ts
export interface TaskSection { key: 'today' | 'upcoming' | 'someday' | 'done'; title: string; rows: Task[] }
export function visibleTasks(tasks: Task[]): Task[];                    // drops tombstones
export function taskSections(tasks: Task[], today: string): TaskSection[];
export function effectiveDate(t: Task): string | null;                 // slot?.date ?? dueDate
export type CalendarStatus = 'none' | 'noCalendar' | 'waiting' | 'synced';
export function calendarStatus(t: Task, calendar: HouseholdCalendar | null, pending: boolean): CalendarStatus;
```
Open tasks: "Aujourd'hui" if `effectiveDate <= today`, "Prochainement" if later, "Sans date" otherwise. "Fait": done, by `doneAt` desc. Sort by date, then `slot.time` (null first), then `createdAt`; "Sans date" by `createdAt` desc. Omit empty sections. `calendarStatus`: `none` (no slot, no event), `noCalendar` (slot, no agenda), `waiting` (`calendarRev > calendarSyncedRev` or pending), else `synced`.

### 16. `src/client/data.ts` (modify)
Fifth listener on `households/{hid}/tasks`; `DataState` gains:
```ts
tasks: Task[];                         // including tombstones; screens use visibleTasks()
taskPending: ReadonlySet<string>;      // ids with metadata.hasPendingWrites
tasksError: string | null;             // a tasks listener error does NOT set status 'error'
```
`ready` and `pendingDocs` get a `tasks` key counted in `recomputeSync`; on listener error set `tasksError` (via `readError`) and `markReady('tasks')`. Export `writeContext(): {hid, uid}` (throws if no data running), `fireWrite(p)` (= existing `fire`), `getDataState()`, `subscribeData(l)`.

### 17. `src/client/task-data.ts` (create)
All task writes, never awaited; adds `calendarRev: increment(1)` when `bumpRev`.
```ts
export function createTask(fields: Partial<TaskFields> & { title: string }, claim?: boolean): string;
export function saveTask(id: string, fields: TaskFields): void;
export function setTaskDone(id: string, done: boolean): void;
export function claimTask(id: string, claim: boolean): void;
export function deleteTask(task: Task): { undo: () => void };   // hard or tombstone (deleteKind); undo = setDoc back or undeleteWrite
export function clearDoneTasks(): { count: number; undo: () => void }; // hard-delete clearableDone, batches of 400
// Engine only (PR B):
export function markCalendarSynced(id: string, rev: number, ref: CalendarEventRef | null): Promise<void>;
export function purgeTask(id: string): void;
export function bumpOpenPlannedTasks(): void;   // after an agenda change: increment rev on open tasks with a slot (batch)
```
In PR A, `deleteKind` always sees `calendar == null` unless one is set, so deletes are hard; the engine functions can land in PR B.

### 20. `src/client/format.ts` (modify)
`formatSlot(slot, today)` → "Aujourd'hui · 18:00", "Demain", "sam. 14 déc. · 10:00–11:00"; `formatDue(date, today)` → "Avant le 20 déc.". `Intl` `fr-FR`, 24 h.

### 21. `src/client/icons.tsx` (modify)
Add `task` (square with tick, tab icon), `calendar`, `pin`, same stroke style.

### 22. `src/client/native.ts` (modify)
`onAppResume(cb): () => void` via `App.addListener('resume')`, no-op in the browser. Optional (decision 2c): in `initAndroidApp`, `App.addListener('appUrlOpen')`; `com.tmycode.tmy_todo://tache/nouvelle` → `navigate('/tache/nouvelle')`.

### 23. `src/client/components.tsx` (modify)
`SECTIONS`: Courses `/` (list), Tâches `/taches` (task), Articles `/articles` (cart), Réglages `/reglages` (settings). `sectionOf`: `taches`/`tache` → tasks; `magasins` → settings. `Layout`: in `topbar-end` before `SyncBadge`, `<GuardedLink className="button button-small topbar-add" to="/tache/nouvelle" aria-label="Nouvelle tâche"><Icon name="plus"/><span>Tâche</span></GuardedLink>`, hidden when `entry`; 48 px tap height.

### 24. `src/client/pages/QuickAdd.tsx` (modify)
Export `useKeyboardOffset` (no behaviour change).

### 25. `src/client/pages/TaskQuickAdd.tsx` (create)
`form.quick-add`, label "Ajouter une tâche", placeholder "Récupérer le colis, rendez-vous…". Enter → `createTask({title})`, toast `« X » ajoutée` with "Annuler" (hard delete), clear, keep focus. Reuses `useKeyboardOffset` and the `quick-add-focused` body class.

### 27. `src/client/pages/Tasks.tsx` (create)
`Layout title="Tâches"` (h1 visually hidden like Home). Above the list: `tasksError` as `banner-error`, then `CalendarBanner` (PR B). Sections with `h2.section-title`; "Fait" is a collapsed `<details>` "Fait (n)". Row (`ul.list > li > div.item-line`): 48 px tick `icon-button`, `aria-pressed={done}`, label "Marquer « X » comme fait" → `setTaskDone` + toast "Fait" with Annuler; `a.item-text` to `#/tache/{id}` with title, sub-line (`formatSlot · place` or `formatDue`), chips: `chip-by` "Je m'en occupe" / "{prénom} s'en occupe"; past due → warning chip "Échéance passée" (icon + text); waiting sync → neutral chip with `sync` icon "Agenda en attente" (PR B). Done rows: `task-done`. In "Fait": button "Effacer les tâches faites" → `clearDoneTasks()`, toast "n tâches effacées" + Annuler. Empty: "Aucune tâche. Ajoute-en une juste en dessous." `TaskQuickAdd` at the bottom.

### 28. `src/client/pages/TaskDetail.tsx` (create)
`Layout back="/taches"`, `titleAction` pencil → `/tache/{id}/modifier`. Shows Quand (calendar icon), Où (pin), Échéance, Note, claim line, agenda status line (PR B: "Dans l'agenda « X »" / "En attente d'envoi à l'agenda « X »" / "Aucun agenda choisi : Réglages > Google Agenda"). Actions: primary "Marquer comme fait" / "Remettre à faire"; "Je m'en occupe" / "Je ne m'en occupe plus"; separated danger "Supprimer la tâche" → `deleteTask`, go to `/taches`, toast + Annuler. Missing or tombstoned → `NotFound`.

### 29. `src/client/pages/TaskForm.tsx` (create)
`Layout entry`, "Nouvelle tâche" / "Modifier la tâche"; leave guard and `sticky-actions` "Enregistrer" copied from ItemForm. Fields: Titre (autofocus on new, required, ≤ 200); **Quand**: `type="date"` with `ChoiceChips` "Aujourd'hui"/"Demain", `type="time"` optional with hint "Vide : toute la journée", Durée `ChoiceChips` 30 min/1 h/2 h/3 h only when a time is set, "Retirer du planning"; **Où**: Lieu; **Échéance**: `type="date"` "À faire avant le"; Note: textarea behind "Ajouter une note"; new task only: toggle "Je m'en occupe". Hint under Quand (PR B): "Elle sera ajoutée à l'agenda « X »." / "Choisis un agenda dans Réglages pour l'y ajouter." Save: new → `createTask`, go to `/taches`; edit → `saveTask`, go back. On a phone, date and time side by side, max 2 inputs per row.

### 31. `src/client/pages/Settings.tsx` (modify)
"Magasins" row linking to `/magasins` (chevron) under a new "Courses" heading next to Rayons. (PR B: `<CalendarSettings householdId email={user.email} />` before "Compte"; extend `user` prop with `email`.)

### 32. `Shops.tsx`, `ShopSettings.tsx`, `Home.tsx` (modify)
Shops: `Layout back="/reglages"`. ShopSettings back stays `/magasins`. Home empty text: "Aucun magasin pour le moment. Ajoute-en un dans Réglages > Magasins."

### 33. `src/client/App.tsx` (modify)
Routes: `taches` → `<Tasks/>`, `tache/nouvelle` → `<TaskForm taskId={null}/>`, `tache/:id` → `<TaskDetail/>`, `tache/:id/modifier` → `<TaskForm/>`. (PR B: in `Shell`, `startCalendarSync(user.email)` after `startData`, stop in cleanup.)

### 34. `src/client/auth.ts` (modify, PR B)
`signOut()` calls `stopCalendarSync()` and `forgetCalendarLocally()` before wiping the cache.

### 35. `src/client/styles.css` (modify)
`.task-done .item-name, .task-done .item-sub`: `text-2` + line-through; tick button reuses `.shop-row-checked .tick`. `.topbar-add`: compact pill, 48 px tap height, hidden under `body.quick-add-focused` like the tab bar. `details` summary styled like `section-title`. `.tabbar` stays `repeat(4, 1fr)`. Variables only.

### 36. Optional (decision 2c): launcher shortcut
`android/app/src/main/res/xml/shortcuts.xml` (one static shortcut "Nouvelle tâche", `ACTION_VIEW`, data `com.tmycode.tmy_todo://tache/nouvelle`, target `MainActivity`), `<meta-data android:name="android.app.shortcuts">` and an intent filter for that scheme on `MainActivity`, label in `res/values/strings.xml`. Keep the hardening from #7.

### Docs for PR A
- `CONTEXT.md` glossary rows: Tâche `task`; Quand / Planifier `slot`; Lieu `place`; Échéance / À faire avant le `dueDate`; Je m'en occupe `claimedBy`; Fait `done`; Effacer les tâches faites `clearDoneTasks`; Agenda du foyer `household.calendar`; Courses (tab) = the list home.
- `docs/data-model.md`: `households/{hid}.calendar`, the `tasks/{id}` row, rev/tombstone rules, five listeners, expected quota (< 100 task writes a day), rewrite "Future versions" (v3 `projectId`).
- `docs/adr/0004`: under Consequences, "v2 `tasks` are exported by the generic exporter with no code change; tombstones included."
- `AGENTS.md`: five live listeners.

## Next: PR B "Synchronisation avec Google Agenda"

### 0. Phone spike first (nothing committed)
On the owner's S25 with a throwaway debug build, check: (a) `AuthorizationClient.authorize` returns a token with no screen on the second call; (b) `fetch` from the WebView (`https://localhost`) to `https://www.googleapis.com/calendar/v3/...` with `Authorization: Bearer` passes CORS; (c) `events.insert` with a fixed `id`, delete, insert again → 409, then `events.patch {status:'confirmed'}` restores it. If (c) fails, use `eventIdFor(taskId, generation)` with `calendarEventGen:int` on the task, and tell the owner before going further. Needs the owner's Google Cloud setup (Owner steps) done first.

### 9. `src/shared/calendar-event.ts` (+ test, create)
```ts
export const CALENDAR_SCOPES = ['https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly'] as const;
export interface EventBody {
  summary: string; location?: string; description: string;
  start: { date: string } | { dateTime: string; timeZone: string };
  end:   { date: string } | { dateTime: string; timeZone: string };
  colorId: string | null; transparency: 'opaque' | 'transparent'; status: 'confirmed';
  extendedProperties: { private: { tmyTodoTaskId: string } };
}
export function eventIdFor(taskId: string): string;  // 'todo' + base32hex(utf8(taskId)), lowercase, no padding
export function eventBody(task: Task, timeZone: string): EventBody;  // requires task.slot
export const INSERT_ONLY = { reminders: { useDefault: false, overrides: [] } } as const;
export type SyncAction =
  | { kind: 'upsert'; target: CalendarEventRef; body: EventBody; removeOld: CalendarEventRef | null }
  | { kind: 'remove'; target: CalendarEventRef; thenPurge: boolean }
  | { kind: 'purge' }
  | { kind: 'markSynced' };
export function needsSync(t: Task, pending: boolean): boolean;   // !pending && (calendarRev > calendarSyncedRev || deletedAt != null)
export function planSync(t: Task, calendar: HouseholdCalendar | null): SyncAction | null; // null = cannot act (no agenda)
```
`planSync` in order: (1) tombstone with no agenda and no `calendarEvent` → `purge`; tombstone otherwise → `remove` on `calendarEvent ?? {calendar.id, eventIdFor(id)}`, `thenPurge: true`; (2) no agenda → `null`; (3) slot → `upsert`, `target = {calendar.id, calendarEvent?.calendarId === calendar.id ? calendarEvent.eventId : eventIdFor(id)}`, `removeOld` = `calendarEvent` if in another agenda; (4) no slot but `calendarEvent` → `remove`, `thenPurge: false`; (5) else `markSynced`.
`eventBody`: summary `(done ? '✓ ' : '') + title`; `location` = place, omitted when empty; description = note + `\n\n— tâche _todo` (or that line alone); all-day: `date` to `addDaysIso(date, 1)`; timed: `'YYYY-MM-DDTHH:MM:00'` in `timeZone`, end = `addMinutesLocal(date, time, durationMin)`; done → `colorId '8'`, `transparent`; open → `colorId null`, `opaque`.
Tests: `eventIdFor` charset `^[a-v0-9]{5,1024}$`, deterministic, no collisions; all-day and timed slots incl. past midnight; done prefix; table of every `planSync` branch.

### 10. `android/variables.gradle`, `android/app/build.gradle` (modify)
`playServicesAuthVersion` + `implementation "com.google.android.gms:play-services-auth:$playServicesAuthVersion"`. Use the version the auth plugin already resolves (`./gradlew :app:dependencies | findstr play-services-auth`), ≥ 21.0.

### 11. `android/app/src/main/java/com/tmycode/calendarauth/CalendarAuthPlugin.java` (create)
`@CapacitorPlugin(name = "CalendarAuth")`:
- `authorize({ scopes, account?, interactive })` → `{ accessToken, grantedScopes }`; rejects `consent-required` (needs consent, not interactive), `cancelled`, `scope-denied` (Calendar unticked on Google's granular consent), `failed`.
- `clearToken({ token })` → `{}`, `GoogleAuthUtil.clearToken` off the main thread.
- `AuthorizationRequest` with the scopes, `setAccount(new Account(account, "com.google"))` when given. If `hasResolution()`: not interactive → reject `consent-required`; else launch the `PendingIntent`'s IntentSender via an `ActivityResultLauncher<IntentSenderRequest>` registered in `load()` (runs during `BridgeActivity.onCreate`), read with `getAuthorizationResultFromIntent`. Check `grantedScopes` contains `calendar.events`. One pending call at a time (second → `failed`). Never log the token. Imports none of the app's classes.
Why native: `@capacitor-firebase/authentication`'s `signInWithGoogle({scopes})` returns a token but cannot refresh silently, so the account chooser would come back every hour.

### 12. `MainActivity.java` (modify)
`registerPlugin(com.tmycode.calendarauth.CalendarAuthPlugin.class);` before `super.onCreate`, next to the updater line.

### 13. `src/client/calendar/plugin.ts` (create)
```ts
export interface CalendarAuthPlugin {
  authorize(o: { scopes: string[]; account?: string; interactive: boolean }): Promise<{ accessToken: string; grantedScopes: string[] }>;
  clearToken(o: { token: string }): Promise<void>;
}
export const CalendarAuth: CalendarAuthPlugin; // registerPlugin('CalendarAuth'); no web implementation
```

### 14. `src/client/calendar/auth.ts` (create)
```ts
export type CalendarAuthStatus = 'unavailable' | 'disconnected' | 'connected' | 'needsConsent';
export class CalendarAuthError extends Error { code: 'consent-required' | 'cancelled' | 'scope-denied' | 'failed' | 'unavailable' }
export function useCalendarAuth(): { status: CalendarAuthStatus };
export function calendarAuthStatus(): CalendarAuthStatus;
export function subscribeCalendarAuth(l: () => void): () => void;
export async function connectCalendar(email: string): Promise<void>;     // interactive; sets flag 'tmy_todo.calendar' = uid
export async function getCalendarToken(email: string): Promise<string>;  // silent; cache reused up to 50 min
export async function invalidateCalendarToken(): Promise<void>;          // after a 401: clearToken + drop the cache
export async function disconnectCalendar(): Promise<void>;               // POST oauth2.googleapis.com/revoke, clear flag and cache
export function forgetCalendarLocally(): void;                           // used by signOut, no network
```
`unavailable` when `!isAndroidApp`. A silent `consent-required` → `needsConsent`; the consent screen never opens without a tap. The localStorage flag is keyed by uid, like `HOUSEHOLD_KEY`.

### 15. `src/client/calendar/api.ts` (+ test, create)
```ts
export class CalendarApiError extends Error { status: number; reason: string | null; kind: 'auth' | 'noAccess' | 'notFound' | 'conflict' | 'retry' | 'network' }
export interface WritableCalendar { id: string; name: string; primary: boolean }
export interface CalendarApi {
  listWritableCalendars(token: string): Promise<WritableCalendar[]>;   // calendarList?minAccessRole=writer, follows pages
  upsertEvent(token: string, ref: CalendarEventRef, body: EventBody, knownToExist: boolean): Promise<void>;
  deleteEvent(token: string, ref: CalendarEventRef): Promise<void>;     // 404/410 count as success
}
export function createCalendarApi(fetchFn?: typeof fetch): CalendarApi;
```
`upsertEvent`: if `knownToExist` PATCH first (404/410 → insert); insert = POST `events` with `{...body, ...INSERT_ONLY, id}`; 409 → PATCH full body with `status:'confirmed'`. Path parts `encodeURIComponent`; base `https://www.googleapis.com/calendar/v3`, no API key. Errors: 401 `auth`; 403 rate-limit reason, 429, 5xx `retry`; other 403, or 404 on insert/calendar, `noAccess`; `TypeError` from fetch `network`. Tests: 409 → patch confirmed; patch 404 → insert; delete 410 resolves; error mapping; calendar list paging.

### 18. `src/client/household.ts` (modify)
`setHouseholdCalendar(hid, cal: Omit<HouseholdCalendar,'setBy'|'setAt'> | null): void`: `updateDoc` `{ calendar }` with `setBy`/`setAt`, then `bumpOpenPlannedTasks()`.

### 19. `src/client/calendar/sync.ts` (+ test, create)
```ts
export interface SyncDeps {
  tasks: Task[]; pending: ReadonlySet<string>; calendar: HouseholdCalendar | null; timeZone: string; now: number;
  api: CalendarApi; token: () => Promise<string>; invalidate: () => Promise<void>;
  markSynced: (id: string, rev: number, ref: CalendarEventRef | null) => Promise<void>;
  purge: (id: string) => void;
  backoff: Map<string, { until: number; attempts: number }>;
}
export interface PassResult { acted: number; blocked: null | 'consent' | 'noAccess' | 'offline'; more: boolean }
export async function runSyncPass(d: SyncDeps): Promise<PassResult>;
export interface CalendarSyncState { pending: number; blocked: PassResult['blocked']; lastSyncAt: number | null }
export function useCalendarSync(): CalendarSyncState;
export function startCalendarSync(email: string): void;   // subscribes to data, auth, window 'online', onAppResume
export function stopCalendarSync(): void;
```
`runSyncPass`: at most 25 tasks where `needsSync` and backoff ended, oldest `updatedAt` first. Per `planSync`: `upsert` → delete `removeOld` if any, `upsertEvent(knownToExist = calendarEvent?.eventId === target.eventId)`, then `markSynced(id, task.calendarRev, target)` **not awaited**, whose `.catch` on `not-found` (task deleted meanwhile) deletes the target event; `remove` → delete, then `purge` if `thenPurge` else `markSynced(id, rev, null)`; `purge` → purge; `markSynced` → `markSynced(id, rev, null)`. Errors: `auth` → `invalidate()`, retry once, then blocked `'consent'` if the token throws `consent-required`; `noAccess` → stop, blocked `'noAccess'`; `network` → stop, `'offline'`; `retry` → backoff 30 s × 2^attempts, max 30 min. Triggers: data/auth change, `online`, app resume, 1.5 s debounce, one pass at a time, another pass 2 s later if `more`; only when auth `connected`, `navigator.onLine`, `status==='ready'`, agenda chosen. Tests (fake API and writers): skips pending; upsert then `markSynced` with the rev read; tombstone delete then purge; `markSynced` rejecting `not-found` deletes the event; 401 invalidate + one retry; `noAccess` stops; backoff respected; agenda change deletes `removeOld` first; two concurrent passes on one task → one insert and one 409 + patch.

### 26. `src/client/calendar/CalendarBanner.tsx` (create)
For Tâches. `needsConsent` or blocked `consent`: `banner-warn` "Google Agenda doit être reconnecté sur ce téléphone." + "Reconnecter" (interactive `connectCalendar`). Blocked `noAccess`: `banner-error` "Ton compte Google ne peut pas écrire dans l'agenda « {name} ». Vérifie qu'il est partagé avec toi, ou choisis un autre agenda dans Réglages." `disconnected` with an agenda chosen and not dismissed: `banner-info` "Connecte ton compte Google pour que les tâches planifiées arrivent dans l'agenda « {name} »." + "Connecter" / "Plus tard" (dismissed 30 days in localStorage). Otherwise nothing.

### 30. `src/client/calendar/CalendarSettings.tsx` (create)
"Google Agenda" section in Réglages. `unavailable`: "Google Agenda se connecte seulement dans l'app Android." This phone `disconnected`: short explanation + "Connecter mon compte Google"; say up front that Google shows "application non validée" once: touch "Paramètres avancés", then "Accéder à _todo", and tick Agenda. Connected: "Agenda du foyer : « X »" (or none); "Choisir l'agenda" loads `listWritableCalendars`, `ChoiceChips`, choosing calls `setHouseholdCalendar`; "n tâches en attente pour l'agenda" when pending; "Déconnecter ce téléphone" plain button + `confirmAction`. List-loading errors: `banner-error` with the next step.

### Docs for PR B
- `docs/adr/0006-google-calendar-from-the-phone.md` (accepted): sync from the phone with `AuthorizationClient` (and why not `signInWithGoogle({scopes})`); production-unverified, not Testing; scopes; rev/synced-rev with `increment`; deterministic event ids; tombstones; one-way sync; done = ✓, grey, transparent; no reminders; token in memory only. Rejected: Cloud Functions (billing), NAS (Tailscale), `signInWithGoogle` scopes (chooser every hour), web OAuth client + PKCE + refresh token on device (client secret, secret storage), Apps Script (second deployment, own quotas and consent).
- `AGENTS.md`: "The phones talk only to Firebase, GitHub Releases and the Google Calendar API (ADR 0006)"; calendar sync rules in the "No server" bullets (rev with `increment`, token never stored).
- `docs/firebase-setup.md`: step 13 "Google Agenda (v2)" = the Owner steps below.

## Owner steps (before PR B's spike)
1. Google Cloud console, the Firebase project: APIs & Services > Library > enable **Google Calendar API**.
2. Google Auth Platform: **Audience** External, **Publish app** ("In production"), do **not** submit for verification; **Data access**: add `.../auth/calendar.events` and `.../auth/calendar.calendarlist.readonly`; **Branding**: app name `_todo`.
3. **Credentials**: check the Android OAuth clients exist for the release **and** debug SHA-1 (Firebase made them in setup step 7). The browser key restriction from step 10 stays: Calendar calls use OAuth, not the key.
4. In Google Agenda, check both accounts can edit ("Apporter des modifications") the family agenda.
5. `npm run deploy:rules` **before** installing the first v2 release.
6. On each phone: Réglages > Google Agenda > Connecter, accept "application non validée", tick Agenda; then one person chooses the agenda.

## Gotchas
- PR titles in French (release notes). Write "tmy_todo" in docs, never "TMY Todo"; the screen name is `_todo`.
- The Edit tool may be blocked by a hook in this repo for Claude Code; Codex is unaffected.
- One phone may stay on an older version for days: rules must accept v1 writes, and v1 must ignore `tasks`.
- `increment(1)` for `calendarRev`, never read-then-write.
- Don't add Cloud Functions, Storage or anything needing billing, even "just for v2".
- Release order: deploy rules → merge PR A (release goes out through the in-app updater) → owner's Google Cloud setup → spike → merge PR B. The NAS backup image needs no change.
- Delete this note in the PR that finishes v2 (PR B).

## Verify
- `npm run typecheck` and `npm test` pass (new: `src/shared/local-date.test.ts`, `task-actions.test.ts`, `task-view.test.ts`, `calendar-event.test.ts`, `src/client/calendar/api.test.ts`, `sync.test.ts`).
- `npm run test:rules` passes (needs JDK 21): `test/rules/tasks.test.ts` and the new `household.test.ts` cases.
- `npm run build:android`, then `./gradlew assembleDebug` in `android/` with `JAVA_HOME` on JDK 21: BUILD SUCCESSFUL.
- Screens at 360 px and 1280 px: empty, error and offline states; the keyboard never covers a quick-add field. UX review (workspace `ux-reviewer` rules) on Tâches, TaskDetail, TaskForm and the Réglages section.
- On the S25 (PR B), with the owner: plan a timed task → event in the family agenda; edit → it moves; tick → "✓ ", grey; untick; unplan → event gone; delete with Undo; plan offline then go online → one sync; both phones edit offline then reconnect → one event with the final state; revoke access in the Google account → "Reconnecter" banner; one phone still on v1 → Courses works on both; choose another agenda → open planned events move.
