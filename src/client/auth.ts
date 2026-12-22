import { clearIndexedDbPersistence, terminate } from 'firebase/firestore';
import { GoogleAuthProvider, onAuthStateChanged, signInWithCredential, signInWithPopup } from 'firebase/auth';
import { useSyncExternalStore } from 'react';
import { forgetCalendarLocally } from './calendar/auth.ts';
import { stopCalendarSync } from './calendar/sync.ts';
import { stopData } from './data.ts';
import { auth, db } from './firebase.ts';
import { HOUSEHOLD_KEY } from './household.ts';
import { googleIdToken, isAndroidApp, signOutNative } from './native.ts';
import { unregisterPush } from './push.ts';

export interface AuthState {
  status: 'loading' | 'signedOut' | 'signedIn';
  user: { uid: string; email: string; displayName: string } | null;
}

let state: AuthState = { status: 'loading', user: null };
const listeners = new Set<() => void>();
let watching = false;

function watch(): void {
  if (watching) return;
  watching = true;
  // Fires from the saved sign-in even with no connection, so a cold start offline still opens the list.
  onAuthStateChanged(auth, (user) => {
    state = user
      ? { status: 'signedIn', user: { uid: user.uid, email: (user.email ?? '').toLowerCase(), displayName: user.displayName ?? '' } }
      : { status: 'signedOut', user: null };
    listeners.forEach((l) => l());
  });
}

export function useAuth(): AuthState {
  return useSyncExternalStore(
    (listener) => {
      watch();
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

/** Opens Google's sign-in: the phone's own account chooser in the app, a popup in the browser. */
export async function signIn(): Promise<void> {
  if (isAndroidApp) {
    const idToken = await googleIdToken();
    await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
  } else {
    await signInWithPopup(auth, new GoogleAuthProvider());
  }
}

/** Signs out and wipes the phone's copy of the data: the next account starts clean. Unsent changes are lost. */
export async function signOut(): Promise<void> {
  stopCalendarSync();
  forgetCalendarLocally();
  // Needs the database and the household, so before both are stopped.
  await unregisterPush();
  stopData();
  try {
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } catch {
    // The cache could not be wiped; signing out still goes on.
  }
  localStorage.removeItem(HOUSEHOLD_KEY);
  await signOutNative();
  await auth.signOut();
  location.reload();
}
