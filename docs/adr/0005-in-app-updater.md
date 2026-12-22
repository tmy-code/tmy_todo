---
status: accepted
---

# In-app updater, installing signed APKs from GitHub Releases

The app updates itself, like Mihon: it checks GitHub Releases, shows what is new, downloads the APK and hands it to Android's installer. Obtainium still works, but the owner no longer needs to open another app.

## Why not only Obtainium

Obtainium works, but it is a second app to open, with its own screens and a vocabulary the owner does not know. The in-app flow shows the release notes in French, in the app's own look, and installs in two taps. The first release that contains the updater still has to be installed through Obtainium or adb; after that Obtainium is optional.

## How it works

- **Check:** `api.github.com/repos/tmy-code/tmy_todo/releases/latest`. It allows CORS and needs no token (the repository is public). Unauthenticated calls are limited to 60 an hour per address, so the app checks when it opens and when it comes back to the foreground, at most once every 6 hours (Mihon's interval). Releases are never marked prerelease, because `/releases/latest` skips them. Automatic checks never show an error; only a manual check does.
- **Debug builds are excluded:** a debug build has another signature, so Android would refuse the update. Réglages explains it and disables the button.
- **Download:** Android's `DownloadManager`. It gives a system progress notification for free, keeps going when the app is left or killed, resumes after a lost connection and needs no storage permission when it writes to the app's own external folder. An own downloader or WorkManager would add code, a foreground service and a notification to maintain. A receiver finishes the job when the download ends, even if the app is not running.
- **Checks before the installer opens:** the file's SHA-256 must equal the `tmy_todo-1.N.apk.sha256` asset that the workflow publishes; then the archive's package name must be the app's, its version code must be newer, and its signing certificates must equal the installed app's. A wrong key then shows a clear French message instead of Android's generic error. Only an APK that passed is ever handed to the installer; nothing downloaded is executed or loaded in the WebView.
- **Install:** `ACTION_VIEW` on the APK through a FileProvider of its own (authority `<applicationId>.updater`, only the private `files/updates/` folder), as Mihon does. The user must allow "Install unknown apps" for the app once; the screen explains it and sends the user to Android's settings page.
- **One tap (added later):** « Mettre à jour » downloads, checks the SHA-256 and installs with no other tap in the app. The install goes through a `PackageInstaller` session (`UpdateInstaller.java`, result in `UpdateInstallReceiver.java`) with `USER_ACTION_NOT_REQUIRED` and the `UPDATE_PACKAGES_WITHOUT_USER_ACTION` permission. A session makes the app its own installer of record, so from Android 12 the next updates need no Android confirmation window; the first session install, while the system installer is still the installer of record, shows it once. If a session cannot be created, the app falls back to `ACTION_VIEW`. If the download ends while the app is in the background, the install starts when the user comes back. Same code as tmy_fitness (verified there, 1.87 → 1.89). `ACTION_VIEW` above stays the fallback.
- **Notification while the app is closed (added later):** a daily WorkManager job (`UpdateCheckWorker.java`, network required) asks GitHub for the latest release, with the same tests as `parseRelease`, and shows « _todo 1.N est disponible » the first time it sees a newer version. A tap opens the update screen. No notification for a skipped version, for one the update screen already showed (`markSeen`), while a download or install runs, or in a debug build. The TS side schedules it at each start (`configureBackgroundCheck`, policy KEEP) and gives it the repository, the APK pattern and the French texts, so the native side still has no strings. Errors are silent and never retried before the next day: one call a day stays far under GitHub's 60 an hour. It needs the notification permission (Android 13+): when it is missing, Réglages > Notifications shows « Activer les notifications » (ADR 0012). Considered instead: a Firebase Cloud Messaging push sent by the release workflow. It is instant, but needs the Messaging SDK, every phone's token stored in Firestore (a rules change), and a service account key in GitHub's secrets; a delay of up to a day is fine for an update.
- **Release notes:** the workflow writes the PR titles since the previous release. **PR titles are written in French**, so the notes the owner reads in the app are French.
- **Security:** no token in the app. The TS side accepts only download URLs under `https://github.com/tmy-code/tmy_todo/releases/download/`; the native side refuses any other host and any file name that is not a plain `.apk`.

## Portability

The module is built to be copied to `tmy_garage` and `tmy_fitness`:

- Copy as they are: `android/app/src/main/java/com/tmycode/updater/*.java` (with the `androidx.work:work-runtime` dependency), `res/xml/updater_paths.xml`, `res/drawable/ic_stat_update.xml`, the manifest block, the `registerPlugin` line in `MainActivity`, `src/client/updater/*`, `.banner-info` and the workflow steps.
- Change per app: `config.ts` (repo, APK name, storage prefix, screen path), the app name given to `notificationTexts`, the import paths of `UpdateScreen` and `UpdateSettings`. `tmy_garage` is bilingual, so its `texts.ts` must point to `i18n.ts`.

## Consequences

- The release workflow must keep publishing `tmy_todo-1.N.apk` and its `.sha256`; a release without them is ignored by the app.
- The update screen is inside the signed-in routes. If a broken release stopped sign-in, the fix would come through Obtainium or adb.
- Losing the signing key (ADR 0002) means no update can be installed over the existing app: the screen then shows the signature message.
