import { isAndroidApp } from '../native.ts';
import { checkNow, enableNotifications, updateNow, useUpdater } from './store.ts';
import { UI, updateErrorText } from './texts.ts';

/** The "Application" block of Réglages: the version and the manual check for an update (ADR 0005). */
export function UpdateSettings() {
  const u = useUpdater();
  const version = u.build?.versionName ?? '';

  if (!isAndroidApp) {
    return (
      <>
        <h2 className="section-title">{UI.settingsTitle}</h2>
        <p className="version">{UI.settingsWeb}</p>
      </>
    );
  }

  if (u.build?.debuggable) {
    return (
      <>
        <h2 className="section-title">{UI.settingsTitle}</h2>
        <p className="version">{UI.settingsTest(version)}</p>
        <button type="button" className="button button-block" disabled>
          {UI.check}
        </button>
        <p className="field-hint">{UI.testHint}</p>
      </>
    );
  }

  const checking = u.check.status === 'checking';
  const busy = u.download.status !== 'idle' && u.download.status !== 'failed';
  const release = u.check.status === 'available' ? u.check.release : null;

  return (
    <>
      <h2 className="section-title">{UI.settingsTitle}</h2>
      {version ? <p className="version">{UI.settingsVersion(version)}</p> : null}
      <button type="button" className="button button-block" disabled={checking || !u.enabled} onClick={() => void checkNow(true)}>
        {checking ? UI.checking : UI.check}
      </button>
      {!u.enabled && !checking ? <p className="field-hint">{UI.unavailable}</p> : null}
      <div role="status">
        {u.check.status === 'up-to-date' && !busy ? <p className="banner banner-ok">{UI.latest}</p> : null}
        {u.check.status === 'error' ? <p className="banner banner-error">{updateErrorText(u.check.code)}</p> : null}
        {busy || release ? (
          <>
            <p>{busy ? UI.inProgress : UI.available(release?.version ?? '')}</p>
            <button type="button" className="button button-primary button-block" onClick={updateNow}>
              {u.download.status === 'ready' ? UI.install : busy ? UI.seeProgress : UI.download}
            </button>
          </>
        ) : null}
      </div>
      {u.enabled && (u.notificationPermission === 'prompt' || u.notificationPermission === 'denied') ? (
        <>
          <p className="field-hint">{UI.notificationsOff}</p>
          <button type="button" className="button button-block" onClick={() => void enableNotifications()}>
            {UI.enableNotifications}
          </button>
        </>
      ) : null}
    </>
  );
}
