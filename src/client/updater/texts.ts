// Every French string of the updater, in one place, so the module can be copied to another app (ADR 0005).

export type UpdateErrorCode =
  | 'offline'
  | 'rate-limited'
  | 'server'
  | 'no-update-file'
  | 'no-checksum'
  | 'download-failed'
  | 'checksum-mismatch'
  | 'signature-mismatch'
  | 'invalid-apk'
  | 'not-newer'
  | 'storage'
  | 'install-not-allowed'
  | 'install-failed'
  | 'not-ready'
  | 'bad-url'
  | 'unknown';

const NO_FILE = 'Cette version n’a pas de fichier d’installation valide. Garde ta version actuelle et réessaie plus tard.';
const GENERIC = 'L’installation n’a pas abouti. Ta version actuelle reste en place. Réessaie plus tard.';

export const ERROR_TEXT: Record<UpdateErrorCode, string> = {
  offline: 'Pas de connexion. Vérifie le Wi-Fi ou les données mobiles, puis réessaie.',
  'rate-limited': 'Trop de vérifications en peu de temps. Réessaie dans une heure.',
  server: 'Le serveur des mises à jour ne répond pas. Réessaie plus tard.',
  'no-update-file': NO_FILE,
  'no-checksum': NO_FILE,
  'invalid-apk': NO_FILE,
  'download-failed': 'Le téléchargement a échoué. Vérifie la connexion, puis réessaie.',
  'checksum-mismatch': 'Le fichier téléchargé est abîmé. Touche « Réessayer ».',
  'signature-mismatch': 'Cette mise à jour n’a pas pu être vérifiée, elle n’a pas été installée. Garde ta version actuelle et préviens la personne qui gère l’app.',
  'not-newer': 'Tu as déjà cette version ou une plus récente. Rien à faire.',
  storage: 'Pas assez de place sur le téléphone. Libère de l’espace, puis réessaie.',
  'install-not-allowed': 'Android doit autoriser _todo à installer des mises à jour.',
  'install-failed': GENERIC,
  'not-ready': GENERIC,
  'bad-url': GENERIC,
  unknown: GENERIC,
};

/** The French message for an error code from the native side or the checker; an unknown code gets the generic one. */
export function updateErrorText(code: string | undefined): string {
  if (code !== undefined && Object.hasOwn(ERROR_TEXT, code)) return ERROR_TEXT[code as UpdateErrorCode];
  return ERROR_TEXT.unknown;
}

/** The texts of the Android notifications; the native side has no strings of its own. */
export interface NotificationTexts {
  channelName: string;
  downloadTitle: string;
  downloadText: string;
  readyTitle: string;
  readyText: string;
  failedTitle: string;
  failedText: string;
}

export function notificationTexts(appName: string, version: string): NotificationTexts {
  return {
    channelName: 'Mises à jour',
    downloadTitle: `${appName} ${version}`,
    downloadText: 'Téléchargement de la mise à jour',
    readyTitle: 'Mise à jour prête',
    readyText: `Touche pour installer la version ${version}.`,
    failedTitle: 'La mise à jour a échoué',
    failedText: `Ouvre ${appName} pour réessayer.`,
  };
}

/** The texts of the daily check's notification; the native side puts the version in place of {version}. */
export interface BackgroundCheckTexts {
  channelName: string;
  availableTitle: string;
  availableText: string;
}

export function backgroundCheckTexts(appName: string): BackgroundCheckTexts {
  return {
    channelName: 'Mises à jour',
    availableTitle: `${appName} {version} est disponible`,
    availableText: 'Touche pour voir les nouveautés et mettre à jour.',
  };
}

/** The app's name on screen. */
export const APP_NAME = '_todo';

/** Labels of the update screen and of the Réglages block. */
export const UI = {
  screenTitle: 'Nouvelle version',
  loading: 'Chargement…',
  upToDate: (current: string) => `Tu as la dernière version (${current}).`,
  retry: 'Réessayer',
  later: 'Plus tard',
  skip: 'Ne plus me proposer cette version',
  skipHint: 'Tu pourras toujours la retrouver dans Réglages.',
  /** One tap: download, check, then install. */
  download: 'Mettre à jour',
  install: 'Installer',
  notesTitle: 'Nouveautés',
  noNotes: 'Pas de détails pour cette version.',
  versionAndSize: (version: string, size: string) => `Version ${version} · ${size}`,
  version: (version: string) => `Version ${version}`,
  currentVersion: (current: string) => `Tu as la version ${current}.`,
  downloadingLabel: 'Téléchargement',
  downloading: 'Téléchargement…',
  downloadingProgress: (percent: string, done: string, total: string) => `Téléchargement… ${percent} (${done} sur ${total})`,
  waitingForNetwork: 'En attente de connexion…',
  hintNotifications: 'Tu peux continuer à utiliser l’app, une notification te préviendra.',
  hintNoNotifications: 'Les notifications sont désactivées : à la fin du téléchargement, ouvre Réglages puis « Installer ».',
  cancelDownload: 'Annuler le téléchargement',
  keepUsing: 'Continuer à utiliser l’app',
  verifying: 'Vérification du fichier…',
  installPermissionHint: 'Active « Autoriser depuis cette source », puis reviens ici.',
  openAndroidSettings: 'Ouvrir les réglages Android',
  settingsTitle: 'Application',
  settingsVersion: (version: string) => `Version ${version}`,
  settingsWeb: 'Version web',
  settingsTest: (version: string) => `Version ${version} (test)`,
  check: 'Vérifier les mises à jour',
  checking: 'Vérification…',
  unavailable: 'La vérification n’est pas disponible pour le moment. Ferme puis rouvre l’app.',
  testHint: 'Version de test : installe les mises à jour avec Android Studio ou adb.',
  latest: 'Tu as la dernière version.',
  available: (version: string) => `Version ${version} disponible`,
  inProgress: 'Mise à jour en cours',
  seeProgress: 'Voir la progression',
  notificationsOff: 'Active les notifications pour savoir quand une nouvelle version sort.',
  enableNotifications: 'Activer les notifications',
};
