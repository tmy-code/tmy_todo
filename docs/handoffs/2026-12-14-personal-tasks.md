# Personal tasks ("Pour moi seul")
From: Claude Code   Branch: claude/personal-tasks   Handoff commit: 114a6e4

## Goal
A member can create tasks only they see (enforced by `firestore.rules`), synced to their own Google agenda chosen in Réglages.
Done = the Execution Manifest below is built on this branch, all checks in "Verify" pass, the work is committed and pushed,
and "State" below says so. Do **not** open the PR, merge, or run `npm run deploy:rules`: Claude Code reviews
(manifest-reviewer, ux-reviewer), opens the PR, and the owner deploys the rules before the merge.

## State
- Built all 15 steps on `claude/personal-tasks` and included them in this handoff commit for review. Personal tasks have owner-only rules, a combined task list, separate agenda settings and independent sync. A later household agenda conflict pauses personal sync.
- Verification passed on 2026-12-14. Typecheck was clean, 195 tests passed (including 17 backup tests), and 36 Firestore emulator tests passed. Added a backup test script so the separate backup command runs the same 17 tests.
- Android bundle and Gradle debug APK built from a clean source copy without local Firebase configuration. The APK is for compilation checks only. Manifest and UX reviews passed after fixes.
- Still pending with Claude Code and the owner: review, rules deployment before release, and S25 checks with Firebase configured. No PR, merge or rules deployment in this handoff.

## Decisions (owner, 2026-12-14)
- Personal tasks are invisible to the other member (rules, not UI filters).
- The personal agenda is chosen per member in Réglages (button "Utiliser mon agenda principal", or pick another).
- Q1: no switching shared ⇄ personal after creation; "Pour moi seul" only at creation. To change, delete (Undo) and recreate.
- Q2: quick add in Tâches stays shared. Personal tasks come from the "Nouvelle tâche" form; the form starts on shared every time.
- Q3: a planned personal task with no personal agenda stays in _todo only; status "Aucun agenda perso choisi" and a banner
  in Tâches offering "Utiliser mon agenda principal" (looks up the real primary id, refuses it if it is the household agenda).

## Why `users/{uid}/tasks`
- Owner field in the shared `tasks` collection: rejected. 1.42 listens to the whole collection; rules are not filters, so
  one private doc would make the other phone's listener fail with permission-denied.
- `households/{hid}/members/{uid}/tasks`: rejected. The parent doc never exists, and the NAS export
  (`backup/firestore-export.ts`, lines ~97–121) only walks subcollections of existing docs, so these would be skipped.
  `users/{uid}` exists (create and join write it), so `users/{uid}/tasks` is exported with no code change.
- `primary` alias for the agenda: rejected (follows whatever account is connected; cannot be checked against the household agenda).

## Invariants
- Firebase Spark at zero cost, no new library, no new index.
- Task writes stay fire-and-forget through `fireWrite`/`reportWriteError`; never `await` in the UI, never `serverTimestamp()`.
- Every change that affects an event uses `calendarRev: increment(1)`, same fields for both scopes (`editWrite`, `doneWrite`,
  `tombstoneWrite`, `undeleteWrite`; a change of agenda raises the revision).
- Event ids only from `eventIdFor(taskId)`. Access token in memory only; only the agenda id and name are stored.
- Household doc, `households/{hid}.calendar` and their behaviour unchanged. Personal tasks never go to the household agenda:
  the personal picker hides it; the household picker refuses the member's personal agenda.
- A failing personal listener must not break Courses or shared Tâches: its error goes to `personalTasksError`, data still marked ready.
- Older apps (1.42) keep working: shared `tasks` docs and the household doc keep their shape; the `users/{uid}` rule still
  accepts `{householdId}` alone.
- `firestore.rules` is the only access control; every rule change gets a test in `test/rules/`.
- Screen text French, "tu". Existing classes (`chip chip-for`, `choice-chip`, `banner-*`, `field-hint`, `calendar-actions`),
  dark only, 48 px tap targets, toast with "Annuler". Icons `user`, `calendar`, `sync`. No new CSS unless truly missing.
- Files kebab-case. Public repo: tests use fake uids and agenda ids only.

## Next: Execution Manifest (build in this order)

### 1. firestore.rules — modify
- Add `function validPersonalCalendar(d)`: `!('personalCalendar' in d) || d.personalCalendar == null || (map, keys hasOnly
  ['id','name','setAt'], id string 1..300, name string ≤200, setAt int)`.
- `users/{uid}` write rule: `keys().hasOnly(['householdId','personalCalendar'])`, keep `householdId is string`,
  add `&& validPersonalCalendar(request.resource.data)`.
- After `validTask`, add:
  ```
  // Personal tasks (ADR 0007): only their owner reads or writes them.
  match /users/{uid}/tasks/{id} {
    allow read: if signedIn() && request.auth.uid == uid;
    allow write: if signedIn() && request.auth.uid == uid
      && (request.method == 'delete' || validTask(request.resource.data));
  }
  ```
- Household rules untouched.

### 2. test/rules/personal-tasks.test.ts — create
Same setup as `tasks.test.ts` (h1: alice, bob; h2: carol; `users/alice` and `users/bob` = `{householdId:'h1'}`); copy the `validTask()` helper.
1. alice can create, update with `increment(1)`, get, list `users/alice/tasks`, delete.
2. bob (same household), carol, another signed-in user and signed-out are refused on alice's tasks: get, list, create, update, delete.
3. alice cannot write into `users/bob/tasks`.
4. `validTask` enforced: empty title, extra key, `createdBy:'bob'`, `claimedBy:'bob'`, `purgeAfter` without `deletedAt` refused.
5. bob can still list `households/h1/tasks`.
6. alice can set `personalCalendar` `{id:'cal-p', name:'Perso', setAt:1}` and back to null; refused: extra key, id of 301 chars,
   `setAt:'1'`, bob writing alice's `personalCalendar`.
7. `setDoc(users/alice, {householdId:'h1'})` still succeeds.

### 3. src/shared/types.ts — modify
```ts
export type TaskScope = 'household' | 'personal';
/** What the sync needs of an agenda. */
export interface AgendaRef { id: string; name: string }
export interface HouseholdCalendar extends AgendaRef { setBy: string; setAt: number }
/** "Mon agenda perso", in users/{uid}. Only its owner reads or writes it. */
export interface PersonalCalendar extends AgendaRef { setAt: number }
export interface UserDoc { householdId: string; personalCalendar?: PersonalCalendar | null }
/** Client-only: a task with the collection it came from. `scope` is never stored. */
export interface ScopedTask extends Task { scope: TaskScope }
```

### 4. src/shared/calendar-event.ts (+ test) — modify
`planSync(t, calendar: AgendaRef | null, timeZone)`: type only. Tests: personal agenda `cal-p` gives an upsert to `cal-p`;
a task whose event sits in the household agenda while its agenda is `cal-p` gets `removeOld`.

### 5. src/shared/task-actions.ts (+ test) — modify
Types of `deleteKind(task, calendar: AgendaRef | null)` and `clearableDone(tasks, calendar: AgendaRef | null)`; logic unchanged.
`newTask` unchanged (personal callers pass `claim = false`). Test: `deleteKind` with a personal agenda.

### 6. src/shared/task-view.ts (+ test) — modify
`taskSections<T extends Task>(tasks: T[], today): { key; title; rows: T[] }[]`, `visibleTasks<T extends Task>(tasks: T[]): T[]`,
`calendarStatus(t: Task, calendar: AgendaRef | null, pending: boolean)`. Test: sections keep `scope` and merge both scopes in date order.

### 7. src/client/data.ts — modify
- `DataState` adds `personalTasks: Task[]`, `personalPending: ReadonlySet<string>`, `personalTasksError: string | null`,
  `personalCalendar: PersonalCalendar | null` (empty values in `EMPTY`).
- Add `user` and `personalTasks` to `INITIAL_READY`, `INITIAL_PENDING` and the pending sum in `recomputeSync`.
- In `startData`, two listeners with `includeMetadataChanges: true`:
  - `onSnapshot(doc(db,'users',userId))` → `personalCalendar: snap.data()?.personalCalendar ?? null`; on error
    `personalCalendar: null`, never `status:'error'`; always `markReady('user')`.
  - `onSnapshot(collection(db,'users',userId,'tasks'))` → `personalTasks`, `personalPending` (ids with `hasPendingWrites`),
    `personalTasksError: null`. On error: `pendingDocs.personalTasks = 0`; `personalTasksError` =
    `'Tes tâches perso sont indisponibles pour le moment. Réessaie plus tard.'` for permission-denied, else `readError(code)`;
    then `markReady('personalTasks')` and `recomputeSync()`.
- Simplest: widen `listen()` to take a `CollectionReference` and a key in `'items'|'shops'|'aisles'|'tasks'|'personalTasks'`,
  `'personalTasks'` handled like `'tasks'` on error. Comment: seven live listeners.

### 8. src/client/task-data.ts (+ task-data.test.ts) — modify
```ts
export function taskRef(scope: TaskScope, id: string): DocumentReference;   // household: households/{hid}/tasks/{id}; personal: users/{uid}/tasks/{id}
export function scopedTasks(s: DataState): ScopedTask[];                     // household rows then personal rows, tagged
export function agendaFor(scope: TaskScope, s: DataState): AgendaRef | null; // household.calendar | personalCalendar
export function isTaskPending(t: ScopedTask, s: DataState): boolean;         // taskPending | personalPending
export function createTask(fields: Partial<TaskFields> & { title: string }, claim?: boolean, scope?: TaskScope): string; // personal forces claim=false
export function undoQuickTask(id: string): void;                             // household only
export function saveTask(before: ScopedTask, fields: TaskFields): void;      // guard looks in its scope's list
export function setTaskDone(scope: TaskScope, id: string, done: boolean): void;
export function claimTask(id: string, claim: boolean): void;                 // household only
export function deleteTask(task: ScopedTask): { undo: () => void };          // deleteKind with agendaFor(task.scope)
export function clearDoneTasks(): { count: number; undo: () => void };       // both scopes
export function canClearDone(s: DataState): boolean;
export function startTaskCleanup(): () => void;                              // marked tasks of both scopes
export function markCalendarSynced(scope: TaskScope, id: string, rev: number, ref: CalendarEventRef | null): Promise<void>;
export function purgeTask(scope: TaskScope, id: string): void;
export function bumpOpenPlannedTasks(scope: TaskScope): void;
```
- `write(scope, id, change)` adds `increment(1)` as before; batches may mix scopes (each op uses `taskRef(scope, id)`).
- `startTaskCleanup` stops while `tasksError || personalTasksError || writeError`.
- Tests (mocks gain `personalTasks`, `personalCalendar`; `doc` returns the joined path): delete personal writes to
  `users/u2/tasks/<id>` and Undo restores; `clearDoneTasks` covers both scopes; cleanup deletes an expired personal marker;
  a personal task with a slot and a personal agenda becomes a tombstone (no `purgeAfter`).

### 9. src/client/household.ts — modify
- `setPersonalCalendar(cal: AgendaRef | null): void`: `updateDoc(doc(db,'users',uid), { personalCalendar: cal ? { id, name,
  setAt: Date.now() } : null }).catch(reportWriteError)`, then `bumpOpenPlannedTasks('personal')` if `cal` is set.
- `setHouseholdCalendar` now calls `bumpOpenPlannedTasks('household')`.

### 10. src/client/calendar/sync.ts (+ test) — modify
- `runSyncPass`/`SyncDeps` unchanged except `calendar: AgendaRef | null`. New:
```ts
export interface ScopeRun { scope: TaskScope; tasks: Task[]; pending: ReadonlySet<string>; calendar: AgendaRef | null;
  backoff: Map<string, { until: number; attempts: number }> }
export type ScopeDeps = Omit<SyncDeps, 'tasks' | 'pending' | 'calendar' | 'backoff' | 'markSynced' | 'purge'> & {
  markSynced: (scope: TaskScope, id: string, rev: number, ref: CalendarEventRef | null) => Promise<void>;
  purge: (scope: TaskScope, id: string) => void };
/** Household first, then personal. Scopes without an agenda are skipped (no entry). A 'consent' or 'offline' stop
 *  applies to the scopes after it without running them; 'noAccess' only stops its own scope. */
export function runScopes(runs: ScopeRun[], deps: ScopeDeps): Promise<Partial<Record<TaskScope, PassResult>>>;
export interface ScopeSyncState { pending: number; blocked: PassResult['blocked'] }
export interface CalendarSyncState { household: ScopeSyncState; personal: ScopeSyncState; lastSyncAt: number | null }
```
- `setState` compares all five values. One backoff `Map` per scope. `blockedAgenda: Record<TaskScope, string | null>`
  replaces `blockedCalendarId`. `pass()` builds runs only for scopes with an agenda not blocked on that same id.
  `canRun` requires `household?.calendar || personalCalendar`. `pendingCount` per scope. `onData` schedules a pass if a scope
  has an agenda and is not blocked on the same id. `retry()` clears both. Next retry delay = min of `nextRetryDelay` per map.
- Tests for `runScopes`: personal run calls `markSynced('personal', …)` and upserts to the personal agenda; consent in household →
  personal not run, blocked `'consent'`; noAccess in household → personal still runs; `calendar: null` scope not called;
  one scope's backoff does not delay the other.

### 11. src/client/calendar/CalendarSettings.tsx — modify
- `choices` becomes `{ target: TaskScope; list: WritableCalendar[] } | null`; `loadChoices(target)` reuses the token/retry code.
- Always shown (web too): `<h3 className="group-title">Mon agenda perso</h3>`, `<p>{pc ? `Mon agenda perso : « ${pc.name} »` :
  'Aucun agenda perso choisi.'}</p>`, muted line "Tes tâches « Pour moi seul » y arrivent depuis ce téléphone. L’autre membre
  du foyer ne les voit pas."
- Connected, none chosen: "Utiliser mon agenda principal" (lists agendas, finds `primary`, stores `{id, name: 'Agenda principal'}`;
  if id equals `household.calendar.id`: error "Ton agenda principal est déjà l’agenda du foyer. Choisis un autre agenda pour tes
  tâches perso."), then "Choisir un autre agenda".
- Connected, one chosen: "Changer mon agenda perso"; list puts primary first ("{name} (principal)"), leaves out the household agenda.
- On choose: `setPersonalCalendar`, toast `Mon agenda perso : « X »`.
- Household picker: picked id equal to `personalCalendar?.id` → "Cet agenda est ton agenda perso. Choisis-en un autre pour le foyer."
- Pending lines per scope: existing (`household.pending`) plus `{formatCount(n,'tâche perso en attente','tâches perso en attente')}
  pour ton agenda.` Personal noAccess: "Ton compte ne peut pas écrire dans ton agenda perso : choisis-en un autre."
- Disconnect text: "Déconnecter Google Agenda de ce téléphone ? Les tâches du foyer ne partiront plus dans l’agenda depuis ce
  téléphone, ni tes tâches perso dans ton agenda perso. Les événements déjà créés restent."
- Export a small helper `usePrimaryAsPersonal(email): Promise<string | null>` (returns an error text or null) for item 12.

### 12. src/client/calendar/CalendarBanner.tsx — modify
Nothing if `status === 'unavailable'`, or no `household.calendar` and no open planned personal task. Priority:
1. Consent (status, or `blocked==='consent'` in either scope): existing banner.
2. Household noAccess: existing banner.
3. Personal noAccess: `banner-error` "Ton compte Google ne peut pas écrire dans ton agenda perso « X ». Choisis-en un autre dans
   les Réglages." + link "Ouvrir les Réglages".
4. Disconnected and not "Plus tard": existing text if household agenda, else "Connecte ton compte Google pour que tes tâches
   perso planifiées arrivent dans ton agenda."
5. Connected, ≥1 open planned personal task, `personalCalendar` null: `banner-info` "Tes tâches perso planifiées n’ont pas encore
   d’agenda." + button "Utiliser mon agenda principal" (`usePrimaryAsPersonal`) + link "Choisir dans les Réglages". No "Plus tard".

### 13. src/client/pages/Tasks.tsx — modify
- Rows are `ScopedTask` from `scopedTasks(data)`; search and sections on the merged list.
- `toggleDone(task)` → `setTaskDone(task.scope, …)`, Undo likewise. Per row: `agendaFor(task.scope, data)`, `isTaskPending(task, data)`.
- Personal rows: `<span className="chip chip-for"><Icon name="user" /> Perso</span>` first in `chip-row`, never the claim chip.
- `canClear` uses `canClearDone(data)`.
- Errors: `tasksError` and/or `personalTasksError` banners; hide the list only when both failed. Quick add stays shared,
  disabled on `tasksError` only.

### 14. src/client/pages/TaskForm.tsx — modify
- Find the task with `visibleTasks(scopedTasks(data))` by id (route stays `#/tache/{id}`). Not found: error if either error set, else `NotFound`.
- Creation: under Titre, `choice-chips` with one `choice-chip` "Pour moi seul" (`aria-pressed`, check icon when on). On: `field-hint`
  "Visible seulement par toi, jamais par l’autre membre du foyer." and hide "Je m’en occupe". Counts in `dirty`. Save:
  `createTask(fields, false, 'personal')`.
- Edit of a personal task: replace the "Qui" block with `<p className="field-hint"><Icon name="user" /> Tâche perso : visible
  seulement par toi.</p>`. Scope not changeable. "Missing" saves recreate in the same scope.
- Personal agenda texts: `AgendaLine` noCalendar "Aucun agenda perso choisi. Va dans Réglages, section Google Agenda."; names from
  `personalCalendar`. Slot hint: no agenda "Choisis ton agenda perso dans les Réglages pour l’y ajouter."; connected
  `Elle sera ajoutée à ton agenda « X ».`; otherwise `Elle sera ajoutée à ton agenda « X » quand ce téléphone sera connecté à Google.`
- Submit disabled on the error of the task's own scope.

### 15. Docs
- `CONTEXT.md`: rows « Pour moi seul », Perso | `scope: 'personal'`, `users/{uid}/tasks` | a task only its creator sees, sent to
  their own agenda; Mon agenda perso | `users/{uid}.personalCalendar` | the member's own agenda, chosen in Réglages, synced only
  from their phone. Say Tâche covers both.
- `docs/data-model.md`: `personalCalendar` on the `users/{uid}` row; new row `users/{uid}/tasks/{id}` | `Task`; section
  "Personal tasks" (why under `users`, rules, older apps, export via `users/{uid}`, unencrypted on the NAS like the rest, no
  conversion between scopes); listeners 5 → 7, quota note.
- `docs/adr/0007-personal-tasks.md` (create, `status: accepted`): context, decision, options rejected (see "Why" above),
  consequences (rules before release; NAS admins can read the export; no scope conversion).
- `docs/adr/0006-google-calendar-from-the-phone.md`: under Consequences, "Personal tasks and their per-member agenda: ADR 0007."
- `AGENTS.md`: "Five live listeners (…)" → seven (+ user doc, personal tasks); calendar bullet: "personal tasks go to the member's
  own agenda (ADR 0007)".

When done: replace "State" above with what was built and anything left out, commit (message in English), push the branch.

## Gotchas
- Gradle in this repo needs `JAVA_HOME` on JDK 21 and `ANDROID_HOME` set to the Android SDK. `npx cap sync` leaves
  line-ending-only changes in `android/app/capacitor.build.gradle` and `android/capacitor.settings.gradle`: revert them.
- `npm run typecheck` shows pre-existing errors under `backup/*` when firebase-admin is not installed in the checkout: ignore those only.
- Google Calendar PATCH merges nested objects (see `patchBody` in `src/client/calendar/api.ts`); keep that behaviour.
- Never read `google-services.json`, keystores or `.env*`. No real emails, uids or calendar ids in code, tests or docs.
- Do not touch the shared `tasks` document shape or the household doc.

## Verify
- `npm run typecheck` (only `backup/*` errors allowed), `npm test` (all pass; 183 before this work), `npm run test:rules`
  (JDK 21 on PATH; new `personal-tasks.test.ts` plus existing `tasks.test.ts`, `household.test.ts` pass), `cd backup && npm test`.
- `npm run build:android` then `./gradlew assembleDebug` in `android/` succeeds.
- Phone tests on the S25 are done by Claude Code after review (rules must be deployed first).
