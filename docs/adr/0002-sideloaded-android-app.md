---
status: accepted
---

# Sideloaded Android app with the screens bundled in a signed APK

On the phones the app is a native Android app: Capacitor wraps the React screens, bundled inside the APK, so the app always opens offline. Firestore keeps its offline copy and its queue of unsent writes in the app's own storage, which Android only clears if the app is uninstalled or its data is wiped. The browser build is only for development and for checking a wide screen.

GitHub Actions builds and signs the APK (each morning if the app changed, or at the merge of a bug fix) and attaches it to a public GitHub Release; the phones install updates from inside the app (ADR 0005), and Obtainium still works. The repository is public, so neither needs a token.

Google sign-in uses the native account chooser (`@capacitor-firebase/authentication`, with `skipNativeAuth`), then hands the ID token to the Firebase web SDK: Firebase's popup sign-in does not work in the Android WebView. On the phone, Firebase Auth is created with `initializeAuth` and plain IndexedDB persistence, never `getAuth()`, whose popup resolver hangs in the WebView.

## Considered Options

- **Installable web app** — rejected: no reliable native Google sign-in or camera, and the browser can clear its storage.
- **Rewrite in Kotlin** — rejected: a second app to maintain for no gain over the React screens.

## Consequences

- The Firebase web settings (`apiKey`, `appId`…) are public client configuration by design (access is controlled by the security rules, not by the key) but they are unavoidably inside the APK. They are kept out of git, because gitleaks flags the key, and injected at build time: `.env.local` locally, GitHub variables (`VITE_FIREBASE_*`) and the secret `GOOGLE_SERVICES_JSON_BASE64` in CI. Restricting the key's APIs in Google Cloud limits its use.
- Google sign-in only works for builds whose signing certificate SHA-1 and SHA-256 are registered in the Firebase Android app: the release key and the debug key. Missing the release one fails only in the Obtainium build.
- A debug build and a release build have different signatures: uninstall one before installing the other, and let the app sync first, or unsent changes are lost.
- The signing key is kept as a GitHub secret and in the owner's encrypted backup. Losing it means reinstalling the app.
- The Android app ID `com.tmycode.tmy_todo` can never change without a reinstall.
