import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, indexedDBLocalPersistence, initializeAuth, type Auth } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, type Firestore } from 'firebase/firestore';
import { isAndroidApp } from './native.ts';

// The Firebase web settings are public client config (access is controlled by firestore.rules), but they are kept out of git
// and injected at build time from `.env.local` (see .env.example).
const env = import.meta.env;
const settings = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
};

/** True when a build was made without the Firebase settings: the app only says so (a developer case). */
export const configMissing: boolean = Object.values(settings).some((v) => !v);

// Without settings the SDK would throw on import. Inert stand-ins keep the module loadable; App stops on `configMissing`
// before anything uses them.
const config = configMissing ? { apiKey: 'config-missing', projectId: 'config-missing', appId: 'config-missing' } : settings;

export const app: FirebaseApp = initializeApp(config);

// On the phone, `getAuth()` loads a popup resolver that hangs in the WebView: initialise with plain persistence instead.
export const auth: Auth = isAndroidApp ? initializeAuth(app, { persistence: indexedDBLocalPersistence }) : getAuth(app);

const CACHE_BYTES = 200 * 1024 * 1024;

/** Firestore with its offline cache: the cache and its queue of unsent writes are the app's whole outbox. */
export const db: Firestore = initializeFirestore(app, {
  localCache: persistentLocalCache({
    // Multi-tab manager on Android too: after the app is killed and reopened within seconds, the old process may still hold
    // the cache lease; the single-tab manager then gives up and falls back to memory (no offline), this one waits for the lease.
    tabManager: persistentMultipleTabManager(),
    cacheSizeBytes: CACHE_BYTES,
  }),
});
