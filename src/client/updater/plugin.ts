import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { BackgroundCheckTexts, NotificationTexts } from './texts.ts';

// The typed binding of the native AppUpdater plugin (android/.../com/tmycode/updater). There is no web implementation: the
// store never calls it when the app does not run on Android.

export interface BuildInfo {
  versionName: string;
  versionCode: number;
  debuggable: boolean;
}

export interface DownloadState {
  status: 'idle' | 'downloading' | 'verifying' | 'ready' | 'failed';
  version?: string;
  bytes?: number;
  total?: number;
  waitingForNetwork?: boolean;
  /** The error code when the status is "failed". */
  code?: string;
}

export type NotificationPermission = 'granted' | 'denied' | 'prompt';

export interface AppUpdaterPlugin {
  getBuildInfo(): Promise<BuildInfo>;
  startDownload(o: {
    version: string;
    apkUrl: string;
    sha256Url: string;
    fileName: string;
    texts: NotificationTexts;
    /** The only origin the files may come from; GitHub when left out (tmy_budget passes its server). */
    allowedOrigin?: string;
  }): Promise<void>;
  getDownloadState(): Promise<DownloadState>;
  cancelDownload(): Promise<void>;
  canInstall(): Promise<{ allowed: boolean }>;
  openInstallSettings(): Promise<void>;
  install(): Promise<void>;
  takeInstallRequest(): Promise<{ requested: boolean }>;
  /** Schedules the daily check while the app is closed; `seenVersion` is a version the app has shown itself. */
  configureBackgroundCheck(o: {
    repo: string;
    /** The source of `UpdaterConfig.apkName` (a Java regex too). */
    apkName: string;
    skippedVersion: string;
    seenVersion: string;
    texts: BackgroundCheckTexts;
  }): Promise<void>;
  openNotificationSettings(): Promise<void>;
  getNotificationPermission(): Promise<{ state: NotificationPermission }>;
  requestNotificationPermission(): Promise<{ state: NotificationPermission }>;
  addListener(e: 'downloadStateChanged', f: (s: DownloadState) => void): Promise<PluginListenerHandle>;
  addListener(e: 'installRequested', f: () => void): Promise<PluginListenerHandle>;
}

export const AppUpdater = registerPlugin<AppUpdaterPlugin>('AppUpdater');

/** The error code of a rejected native call, when there is one. */
export function errorCode(e: unknown): string | undefined {
  if (typeof e === 'object' && e !== null && 'code' in e) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return undefined;
}
