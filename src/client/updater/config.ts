// The only app-specific settings of the updater (ADR 0005). Copy the module to another app and change this file and texts.ts.

export interface UpdaterConfig {
  /** GitHub "owner/name" of the repository that publishes the releases. */
  repo: string;
  /** The APK asset name; the first group is its version. */
  apkName: RegExp;
  /** At most one automatic check per this many milliseconds. */
  checkIntervalMs: number;
  /** Prefix of the localStorage keys. */
  storagePrefix: string;
  /** The hash route of the "Nouvelle version" screen. */
  screenPath: string;
}

export const updaterConfig: UpdaterConfig = {
  repo: 'tmy-code/tmy_todo',
  apkName: /^tmy_todo-(\d+(?:\.\d+)*)\.apk$/,
  checkIntervalMs: 6 * 60 * 60 * 1000,
  storagePrefix: 'tmy_todo.updater.',
  screenPath: '/reglages/mise-a-jour',
};
