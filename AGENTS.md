# tmy_todo

Workspace rules (hard rules, task size, PR and NAS workflow, handoff between Claude Code and Codex): `<workspace>\AGENTS.md`. Read it first if you have not. `<workspace>` is the workspace root: the `tmy_workspace` checkout this repo is cloned in (`..` from here), at any path.

A shared shopping list and tasks for a household of two, on two Android phones (and a wide screen for checking). Later versions add projects and meals (see [docs/data-model.md](docs/data-model.md)).

## Docs: read only what the task needs

| Doc | Read when |
|---|---|
| [CONTEXT.md](CONTEXT.md) | Writing code or screen text (glossary: French screen word to code name) |
| [docs/data-model.md](docs/data-model.md) | Changing what is stored in Firestore, the security rules or the backup |
| [docs/adr/](docs/adr/) | Changing the backend (Firebase, no server), photos, the Android app or the NAS backup |
| [docs/firebase-setup.md](docs/firebase-setup.md) | Setting up Firebase, the signing key, the phones or the backup key (owner steps) |

## Where the code is

- `src/shared/`: pure logic, no React and no Firebase, each file with its `*.test.ts` next to it. Put any rule you can test here (dates, sorting, what a write changes) and keep the screens thin. Types: `types.ts`; limits: `limits.ts`.
- `src/client/data.ts` (articles, shops, household) and `src/client/task-data.ts` (tasks): every Firestore write and the live listeners. Screens never call Firestore directly.
- What already exists saves itself (`useAutoSave` in `src/client/auto-save.ts`), writing only the changed fields; only a new article, task... has a save button.
- `src/client/pages/`: one screen per file; `components.tsx` and `feedback.ts` hold the shared pieces (toast with Undo, confirm dialog); `format.ts` the French dates and counts.
- Two choices of the owner differ from `DESIGN-SYSTEM.md` here: the sync badge is plain grey text with an icon, coloured only when offline, and secondary buttons have white text.
- `src/client/calendar/` (Google Agenda), `src/client/updater/` (in-app updates), `src/client/native.ts` (Android-only behaviour), `src/client/push.ts` (this phone's notification token).
- `firestore.rules` with `test/rules/`; `backup/` (NAS exporter); `scripts/` (build, phone driver, rules deploy).

Before calling a change done: `npm run typecheck` and `npm test`, plus `npm run test:rules` if the rules changed, and a check on the phone (`npm run phone`) for a screen change.

## Commands

- `npm run typecheck` (app and tests; must be clean) and `npm run typecheck:backup` (the NAS exporter; needs `npm ci --prefix backup` first).
- `npm test` (unit tests, about 2 s), `npm run test:rules` (security rules on the emulator).
- `npm run phone -- <command>`: drives _todo on the phone over adb by what is on screen (`screen`, `tap`, `toggle`, `fill`, `wait`, `shot`, `airplane`...; list at the top of `scripts/phone.mjs`). Works on the installed release app and stops if another app is in front. Use it to test on the phone, and check the agenda with the Google Calendar connector.
- `npm run deploy:rules`: owner step, before merging a rules change. Works from a worktree: it uses the main checkout's `.firebaserc`.

## Language and tone

The app is French only. Every screen speaks to the user as **"tu"** (not "vous"): "Vérifie la connexion, puis réessaie.", "Ta liste est vide." Strings are written inline in the components. Dates and numbers go through `Intl` with `fr-FR`. Code identifiers are English; the glossary in `CONTEXT.md` maps the French words.

Naming: the project, package, container and NAS folder are snake_case (`tmy_todo`, `tmy_todo_backup`); files are kebab-case English (`shop-view.ts`), except React component files in PascalCase (`ShopView.tsx`) and upper-case docs (`CONTEXT.md`).

## No server: Firebase only

The phones talk only to Firebase (Spark plan: Authentication with Google, Firestore with its offline cache), to GitHub Releases and to the Google Calendar API (`googleapis.com/calendar/v3`, `oauth2.googleapis.com/revoke`; ADR 0006) and, after a barcode scan, to Open Food Facts (`world.openfoodfacts.org/api/v2/product`, the barcode only; ADR 0009). There is no Cloud Function, no Cloud Storage and no billing account, and there must never be one: if a quota is exceeded, calls fail until the daily reset, without any charge (ADR 0001).

- The security rules (`firestore.rules`) are the **only access control**. Change them only with a test in `test/rules/`, and run `npm run test:rules` (needs a JDK 21 on `PATH`).
- **Never `await` a Firestore write in the UI.** Offline, its promise only resolves once the server answers. Fire the write, let the live listener show the result, and send the `.catch` to `reportWriteError` (`src/client/data.ts` does this for every write).
- Never use `serverTimestamp()`: timestamps are client epoch milliseconds, so they work offline.
- Write only the changed fields (`updateDoc` with a patch), never a full `setDoc` over an existing document, so two phones editing different fields do not overwrite each other.
- Quotas to keep in mind (Spark): 50 000 reads and 20 000 writes a day, 1 GiB stored, 10 GiB a month of egress. Six live listeners (household, items, shops, shared tasks, user document, personal tasks). Photos are read on demand, cache first.
- Calendar sync (ADR 0006) runs on the phones only. Personal tasks go to the member's own agenda (ADR 0007). Every change that affects an event raises `calendarRev` with `increment(1)`, never read-then-write; the sync marks it done by writing `calendarSyncedRev`. The Calendar access token lives in memory only: never in Firestore, localStorage or the logs. Event ids come from `eventIdFor`, never random.
- Photos: a small thumbnail lives in the item document, the full photo in its own `photos/{itemId}` document (ADR 0003). Limits are checked in the code (`src/shared/image-budget.ts`) and in the rules.

## This repository is public: no personal data, no secrets

The owner is not technical and relies on these rules being followed in every commit.

- **No personal data**: no names, email addresses, shopping history or exports. Use obviously fake values in tests.
- **The Firebase settings are not committed** (the gitleaks `gcp-api-key` rule flags them): they go in `.env.local` locally and in GitHub variables in CI; `google-services.json`, `.firebaserc`, service account keys and `*.jks` are gitignored. Document new variables in `.env.example` with empty values only.
- The service account key of the NAS backup exists only on the NAS (root-owned, mode 600).
- **Before every commit**, check the staged diff for anything above. If a secret or personal data was ever committed, stop and tell the owner: deleting the file does not remove it from git history.

## Android app

The phones use a sideloaded Android app (ADR 0002): Capacitor wraps the React screens, bundled in the APK. Android-only behaviour lives in `src/client/native.ts`.

- Build: `npm run build:apk` (screens, `cap sync`, then `gradlew assembleDebug`; it finds JDK 21 and the Android SDK itself, in any checkout or worktree). `npm run build:android` alone only builds the screens and syncs. `cap sync` leaves no diff: `.gitattributes` keeps its two gradle files LF. It needs `.env.local` and `android/app/google-services.json` to sign in; without them the build works and the app shows "Configuration Firebase absente".
- Test on the owner's phone over USB with `adb` (no emulator). The **debug** keystore SHA-1 and SHA-256 must be registered in the Firebase Android app, like the release ones (`docs/firebase-setup.md`), or Google sign-in fails. A debug and a release build have different signatures: uninstall one before installing the other, and let the app sync first, or unsent changes are lost.
- Google Calendar (ADR 0006): the native plugin `CalendarAuth` (`android/app/src/main/java/com/tmycode/calendarauth/`) gets the access token through Google's `AuthorizationClient`; `src/client/calendar/` holds the Calendar calls (`api.ts`), the phone's connection (`auth.ts`) and the sync (`sync.ts`); `src/shared/calendar-event.ts` decides what each task needs. It works with the OAuth clients of `docs/firebase-setup.md` step 13 and only in the Android app.
- **When a release goes out:** features wait for the daily release (`daily-release.yml`, every morning, only if the app changed). A bug fix publishes at its merge: put the `bug` label on the PR **before merging**. That release also carries the features already merged. To publish now: `gh workflow run android.yml`.
- In-app updates (ADR 0005): the updater lives in `src/client/updater/` and `android/app/src/main/java/com/tmycode/updater/`. Debug builds never update themselves. While the app is closed, a daily WorkManager job (`UpdateCheckWorker.java`) notifies once per new version; to test it on the phone, `adb shell cmd jobscheduler run -f com.tmycode.tmy_todo <job id>` (the id is in `adb shell dumpsys jobscheduler`, line `#UpdateCheckWorker#`). Each release must keep the `tmy_todo-1.N.apk` and `tmy_todo-1.N.apk.sha256` assets. **PR titles are written in French**, because they become the release notes the owner reads in the app.
- The web build (`npm run dev`) is only for development and the wide-screen check.

## NAS backup

`backup/` is a small container (`ghcr.io/tmy-code/tmy_todo_backup`) that exports Firestore to JSON and photo files on the NAS each night, read-only (ADR 0004). It also sends the notifications (ADR 0012): a worker thread (`notify-loop.ts`, rules in `notify-plan.ts`) that keeps what it has already told in `/data/notifier.json`; raise its `VERSION` whenever `sig` or an entry changes. Never log a token, a name or a title. `backup-image.yml` builds it on **every push to main with no path filter**, because `update-nas-app.ps1` waits for that commit's build. Its tests run with `npm test`.
