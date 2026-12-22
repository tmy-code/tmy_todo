import { App } from '@capacitor/app';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { FirebaseMessaging } from '@capacitor-firebase/messaging';
import { BarcodeFormat, BarcodeScanner } from '@capacitor-mlkit/barcode-scanning';
import { notificationRoute } from '../shared/notification-route.ts';
import { cancelConfirm } from './feedback.ts';
import { navigate } from './router.ts';

// What only the Android app does (ADR 0002). In the browser every function here falls back to the web behaviour.

export const isAndroidApp = Capacitor.isNativePlatform();

export function onAppResume(cb: () => void): () => void {
  if (!isAndroidApp) return () => {};
  const handle = App.addListener('resume', cb);
  return () => { void handle.then((listener) => listener.remove()); };
}

async function openShortcut(url?: string) {
  if (url !== 'tmytodo://tache/nouvelle' || location.hash === '#/tache/nouvelle') return;
  if (await leaveAllowed()) navigate('/tache/nouvelle');
}

let leaveGuard: (() => Promise<boolean>) | null = null;

/** A screen with unsaved input sets a guard that asks before leaving; pass null to remove it. */
export function setLeaveGuard(guard: (() => Promise<boolean>) | null): void {
  leaveGuard = guard;
}

/** True when the user may leave the current screen (no guard, or the guard's question was answered "leave"). */
export async function leaveAllowed(): Promise<boolean> {
  return leaveGuard ? leaveGuard() : true;
}

const LAST_NOTIFICATION = 'tmy_todo.lastNotification';

async function openNotification({ id, data }: { id?: string; data?: unknown }) {
  // Android can replay the tap's intent when it recreates the activity.
  if (id) {
    if (localStorage.getItem(LAST_NOTIFICATION) === id) return;
    localStorage.setItem(LAST_NOTIFICATION, id);
  }
  const route = notificationRoute(data);
  if (route && (await leaveAllowed())) navigate(route);
}

/** Android's back button goes back one screen, and leaves the app from the home screen. */
export function initAndroidApp(): void {
  if (!isAndroidApp) return;
  void App.addListener('appUrlOpen', ({ url }) => openShortcut(url));
  void App.getLaunchUrl().then((launch) => openShortcut(launch?.url));
  void FirebaseMessaging.addListener('notificationActionPerformed', ({ notification }) => void openNotification(notification)).catch(() => undefined);
  void StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
  void StatusBar.setBackgroundColor({ color: '#000000' }).catch(() => undefined);
  void App.addListener('backButton', () => {
    // An open question is closed first, instead of navigating behind it.
    if (cancelConfirm()) return;
    void leaveAllowed().then((ok) => {
      if (!ok) return;
      if (location.hash === '' || location.hash === '#/' || location.hash === '#') void App.exitApp();
      else history.back();
    });
  });
}

/** Asks Google for the user's identity on the phone. Throws `Error('cancelled')` when the user closes the Google screen. */
export async function googleIdToken(): Promise<string> {
  try {
    const result = await FirebaseAuthentication.signInWithGoogle();
    const token = result.credential?.idToken;
    if (!token) throw new Error('no-token');
    return token;
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    if (/cancel/i.test(text) || /12501/.test(text)) throw new Error('cancelled');
    throw e;
  }
}

export async function signOutNative(): Promise<void> {
  if (!isAndroidApp) return;
  await FirebaseAuthentication.signOut().catch(() => undefined);
}

/**
 * Reads a product barcode with Google's ready-made scanner (on the phone, no camera permission, no online lookup).
 * Null when the user cancels. Throws 'module-installing' while Google Play services downloads the scanner the first time.
 */
export async function scanBarcode(): Promise<string | null> {
  if (!isAndroidApp) return null;
  const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
  if (!available) {
    void BarcodeScanner.installGoogleBarcodeScannerModule().catch(() => undefined);
    throw new Error('module-installing');
  }
  try {
    const { barcodes } = await BarcodeScanner.scan({
      formats: [BarcodeFormat.Ean13, BarcodeFormat.Ean8, BarcodeFormat.UpcA, BarcodeFormat.UpcE, BarcodeFormat.Itf],
    });
    return barcodes[0]?.rawValue ?? null;
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    if (/cancel/i.test(text)) return null;
    throw e;
  }
}

/** A picture from the camera or the gallery, or null when the user cancels. In the browser, a file chooser. */
export async function pickPhoto(source: 'camera' | 'gallery'): Promise<Blob | null> {
  if (isAndroidApp) {
    try {
      const photo = await Camera.getPhoto({
        resultType: CameraResultType.Uri,
        source: source === 'camera' ? CameraSource.Camera : CameraSource.Photos,
        quality: 90,
        width: 2048,
        correctOrientation: true,
      });
      if (!photo.webPath) return null;
      return await (await fetch(photo.webPath)).blob();
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      if (/cancel/i.test(text)) return null;
      throw e;
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (source === 'camera') input.setAttribute('capture', 'environment');
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}
