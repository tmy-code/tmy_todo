import { ChoiceChips } from '../components.tsx';
import { useData } from '../data.ts';
import { setNotifyPrefs } from '../household.ts';
import { isAndroidApp } from '../native.ts';
import { enableNotifications, useUpdater } from '../updater/store.ts';

const CHOICES = [
  { value: 'tasks', label: 'Tâche confiée' },
  { value: 'shopping', label: 'Liste des courses modifiée' },
];

/** What this member is told about (docs/adr/0012), and whether this phone lets notifications through. */
export function NotificationSettings() {
  const { notify } = useData();
  const { notificationPermission } = useUpdater();
  const value = CHOICES.map((c) => c.value).filter((v) => notify[v as keyof typeof notify]);
  const blocked = isAndroidApp && (notificationPermission === 'prompt' || notificationPermission === 'denied');

  return (
    <>
      <h2 className="section-title">Notifications</h2>
      <div className="field">
        <p className="field-label">Me prévenir</p>
        <ChoiceChips
          multiple
          label="Me prévenir"
          options={CHOICES}
          value={value}
          onChange={(next) => setNotifyPrefs({ tasks: next.includes('tasks'), shopping: next.includes('shopping') })}
        />
      </div>
      <p className="field-hint">Quand l’autre membre du foyer te confie une tâche ou change la liste. Tes propres changements n’envoient rien.</p>
      {blocked ? (
        <>
          <p>Les notifications sont désactivées sur ce téléphone, y compris celles des mises à jour.</p>
          <button type="button" className="button button-block" onClick={() => void enableNotifications()}>
            Activer les notifications
          </button>
        </>
      ) : null}
      {!isAndroidApp ? <p className="field-hint">Les notifications arrivent sur ton téléphone Android.</p> : null}
    </>
  );
}
