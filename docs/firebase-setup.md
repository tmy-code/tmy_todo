# Firebase setup (owner steps)

Do these once, in order. Nothing here is automated: the Firebase project, the keys and the phones are yours. Never click "Upgrade" and never link a billing account to the project: the free Spark plan stops working at its quota instead of charging.

1. **Firebase project.** On console.firebase.google.com, create a project (for example "tmy-todo"). Turn Google Analytics off.
2. **Firestore.** Build > Firestore Database > Create database, **Production mode**, location **`europe-west9`** (Paris). The location cannot be changed afterwards.
3. **Authentication.** Build > Authentication > Sign-in method > Google > Enable (support email: yours). `localhost` is already an authorised domain for the web development build.
4. **GitHub repository.** `tmy-code/tmy_todo` (public).
5. **Signing key.** Run `powershell -ExecutionPolicy Bypass -File C:\tmy_workspace\infra\android\new-signing-key.ps1 -App tmy_todo`. It creates `C:\tmy_workspace\android-keys\tmy_todo.jks` and the repository secrets.
6. **SHA fingerprints.** With `keytool -list -v`:
   - release: `-keystore C:\tmy_workspace\android-keys\tmy_todo.jks -alias tmy_todo`;
   - debug: `-keystore %USERPROFILE%\.android\debug.keystore -alias androiddebugkey -storepass android` (the file exists after the first debug build).
7. **Android app in Firebase.** Project settings > Add app > Android: package `com.tmycode.tmy_todo`, nickname `_todo`. Add **both SHA-1 and both SHA-256** (release and debug): this creates the Android OAuth clients that Google sign-in needs.
   - **Then** download `google-services.json` and put it at `C:\tmy_workspace\tmy_todo\android\app\google-services.json` (gitignored). Download it again if you add a fingerprint later.
   - For GitHub Actions: `[Convert]::ToBase64String([IO.File]::ReadAllBytes('C:\...\google-services.json')) | gh secret set GOOGLE_SERVICES_JSON_BASE64 --repo tmy-code/tmy_todo`.
8. **Web app in Firebase.** Add app > Web (nickname `_todo web`, no Firebase Hosting). Copy the `firebaseConfig` values:
   - into `C:\tmy_workspace\tmy_todo\.env.local` as `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` and `VITE_FIREBASE_MESSAGING_SENDER_ID` (see `.env.example`);
   - into GitHub, for each of the five: `gh variable set VITE_FIREBASE_API_KEY --repo tmy-code/tmy_todo` (it asks for the value).

   These are public client values, not secrets (the security rules protect the data), but they stay out of git.
9. **Security rules.** `npx firebase-tools login`, then `npx firebase-tools use --add` (writes the gitignored `.firebaserc`), then `npm run deploy:rules` (from the main checkout or any worktree of it: the script reads the main checkout's `.firebaserc`). Redeploy whenever `firestore.rules` changes.
10. **API key restriction** (recommended). Google Cloud console > APIs & Services > Credentials > "Browser key (auto created by Firebase)" > API restrictions: Identity Toolkit API, Token Service API, Cloud Firestore API, Firebase Installations API.
11. **Backup service account** (the nightly export to the NAS, ADR 0004).
    1. Google Cloud console > IAM & Admin > Service accounts > create `tmy-todo-backup` with the role **Cloud Datastore Viewer** (`roles/datastore.viewer`) and nothing else (step 14 adds the one for the notifications).
    2. Keys > Add key > JSON.
    3. Run `C:\tmy_workspace\infra\nas\Set todo backup key.cmd` and give it the path of the downloaded file.
    4. Delete the downloaded file.
    5. Run `C:\tmy_workspace\infra\nas\Update todo-backup on NAS.cmd`.
    6. After the first run of the `Backup image` workflow, set the GitHub package `tmy_todo_backup` to **public** (Packages > tmy_todo_backup > Package settings), so the NAS can pull it.
12. **Phones.**
    1. On your phone, install the APK from the GitHub Release with Obtainium (the repository is public: no token needed), sign in with Google and create the household.
    2. In Réglages > Inviter, type your partner's Google email address.
    3. On her phone, install Obtainium and the app, sign in with that Google account, then touch "Rejoindre le foyer".
13. **Google Agenda (v2).** Planned tasks go to a shared Google agenda from the phones (ADR 0006). Nothing is billed.
    1. Google Cloud console, the Firebase project: APIs & Services > Library > enable **Google Calendar API**.
    2. Google Auth Platform: **Audience** External, then **Publish app** ("In production"). Do **not** submit it for verification (it stays "unverified", limited to 100 users, and shows "application non validée" once per phone). Do not leave it in "Testing": the access would expire every 7 days. **Data access**: add `.../auth/calendar.events` and `.../auth/calendar.calendarlist.readonly`. **Branding**: app name `_todo`.
    3. Credentials: check that the Android OAuth clients exist for the release **and** the debug SHA-1 (step 7 made them). The browser key restriction of step 10 stays: Calendar calls use OAuth, not the key.
    4. In Google Agenda, check that both accounts can edit ("Apporter des modifications") the family agenda.
    5. `npm run deploy:rules` **before** installing the first release with tasks.
    6. On each phone: Réglages > Google Agenda > Connecter mon compte Google. On "application non validée", touch "Paramètres avancés", then "Accéder à _todo", and tick Agenda. Then one person chooses the agenda.
14. **Notifications** (ADR 0012). The NAS sends them with the account of step 11. Nothing is billed; never link a billing account.
    1. Google Cloud console, the Firebase project: APIs & Services > Library > check that **Firebase Cloud Messaging API** is enabled.
    2. IAM & Admin > Roles > **Create role** « tmy_todo notifications » with the single permission `cloudmessaging.messages.create`.
    3. IAM > `tmy-todo-backup` > Edit > **add** that role. Keep Cloud Datastore Viewer; the key file does not change. (Instead of steps 2 and 3, the predefined role `roles/firebasecloudmessaging.admin` also works.)
    4. APIs & Services > Credentials > the Android key: if it is restricted, also allow **Firebase Installations API** and **FCM Registration API**.
