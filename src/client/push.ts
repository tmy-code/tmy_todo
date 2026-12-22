import { FirebaseMessaging, Importance } from '@capacitor-firebase/messaging';
import { arrayRemove, arrayUnion, doc, updateDoc } from 'firebase/firestore';
import { useEffect } from 'react';
import { getDataState, useData, writeContext } from './data.ts';
import { db } from './firebase.ts';
import { isAndroidApp, onAppResume } from './native.ts';
import { useUpdater } from './updater/store.ts';

// This phone's FCM token in users/{uid}.pushTokens (docs/adr/0012); the NAS sends the notifications.

const MAX_TOKENS = 10;
/** How long signing out waits for the server to drop the token. */
const SIGN_OUT_WAIT_MS = 2000;
/** Set until Google has dropped the token of the account that signed out: deleting it needs the network. */
const FORGET_KEY = 'tmy_todo.forgetPushToken';

let token: string | null = null;
let signingOut = false;

export async function registerPush(): Promise<void> {
  if (!isAndroidApp || signingOut) return;
  try {
    const { uid } = writeContext();
    // Android 7 has no channels: the call says "unavailable".
    await FirebaseMessaging.createChannel({ id: 'household', name: 'Foyer', importance: Importance.Default }).catch(() => undefined);
    // The previous account signed out offline: a new token, or this phone would still get its notifications.
    if (localStorage.getItem(FORGET_KEY)) await deletePushToken();
    const next = (await FirebaseMessaging.getToken()).token;
    if (signingOut || writeContext().uid !== uid) return;
    token = next;
    const known = getDataState().pushTokens;
    if (known.includes(next)) return;
    // At the limit, the oldest makes room.
    const pushTokens = known.length >= MAX_TOKENS ? [...known, next].slice(-MAX_TOKENS) : arrayUnion(next);
    // Silent: nothing the user can do, and the next opening tries again.
    updateDoc(doc(db, 'users', uid), { pushTokens }).catch(() => undefined);
  } catch {
    // A build without google-services.json has no messaging.
  }
}

/** Before signing out: the account stops sending to this phone. Never throws, and offline does not wait. */
export async function unregisterPush(): Promise<void> {
  signingOut = true;
  if (!token || !navigator.onLine) return;
  try {
    // The one write that is awaited: bounded, and the database is wiped right after.
    await Promise.race([
      updateDoc(doc(db, 'users', writeContext().uid), { pushTokens: arrayRemove(token) }),
      new Promise((resolve) => setTimeout(resolve, SIGN_OUT_WAIT_MS)),
    ]);
  } catch {
    // forgetPushToken still makes the token dead.
  }
}

async function deletePushToken(): Promise<void> {
  await FirebaseMessaging.deleteToken();
  localStorage.removeItem(FORGET_KEY);
}

export function forgetPushToken(): void {
  if (!isAndroidApp) return;
  localStorage.setItem(FORGET_KEY, '1');
  deletePushToken().catch(() => undefined);
}

/** Registers once the data is there and notifications are allowed, and again when the app comes back. */
export function usePushRegistration(): void {
  const { status } = useData();
  const { notificationPermission } = useUpdater();
  const active = status === 'ready' && notificationPermission === 'granted';
  useEffect(() => {
    if (!active) return;
    void registerPush();
    return onAppResume(() => void registerPush());
  }, [active]);
}
