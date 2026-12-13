import { useState } from 'react';
import { FeedbackHosts, FormError } from '../components.tsx';
import { confirmAction } from '../feedback.ts';
import { createHousehold, joinHousehold, type HouseholdLookup } from '../household.ts';
import { signOut } from '../auth.ts';

/** Shown to a signed-in person who has no household yet: join the one they were invited to, or create it. */
export function HouseholdSetup({
  user,
  lookup,
  offline,
  onRetry,
  onReady,
}: {
  user: { uid: string; email: string; displayName: string };
  lookup: Exclude<HouseholdLookup, { kind: 'member' }> | null;
  offline: boolean;
  onRetry: () => void;
  onReady: (householdId: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join(householdId: string) {
    setBusy(true);
    setError(null);
    try {
      await joinHousehold(householdId, user.uid, user.email, user.displayName);
      onReady(householdId);
    } catch {
      setError("Impossible de rejoindre le foyer. Vérifie la connexion internet, puis réessaie.");
      setBusy(false);
    }
  }

  async function create() {
    const ok = await confirmAction('Créer un nouveau foyer ? Ton partenaire ne le verra pas s’il en a déjà un.', {
      confirm: 'Créer le foyer',
      cancel: 'Annuler',
      danger: false,
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      onReady(await createHousehold(user.uid, user.displayName));
    } catch {
      setError('Impossible de créer le foyer. Vérifie la connexion internet, puis réessaie.');
      setBusy(false);
    }
  }

  if (offline) {
    return (
      <main className="sign-in">
        <h1 className="wordmark">_todo</h1>
        <p>Pas de connexion internet. La première connexion en a besoin.</p>
        <button type="button" className="button button-primary button-block" onClick={onRetry}>
          Réessayer
        </button>
      </main>
    );
  }

  if (!lookup) {
    return (
      <main className="sign-in">
        <h1 className="wordmark">_todo</h1>
        <p className="muted loading">Recherche de ton foyer…</p>
      </main>
    );
  }

  return (
    <>
    <main className="sign-in">
      <h1 className="wordmark">_todo</h1>
      <FormError error={error} />
      {lookup.kind === 'invited' ? (
        <>
          <p>{lookup.inviter} t’a invité(e) dans son foyer.</p>
          <button type="button" className="button button-primary button-block" disabled={busy} onClick={() => void join(lookup.householdId)}>
            Rejoindre le foyer de {lookup.inviter}
          </button>
        </>
      ) : (
        <>
          <p className="muted">
            Si ton partenaire a déjà créé le foyer, demande-lui de t’inviter avec l’adresse {user.email}, puis touche Réessayer.
          </p>
          <button type="button" className="button button-primary button-block" onClick={onRetry}>
            Réessayer
          </button>
          <button type="button" className="button button-block" disabled={busy} onClick={() => void create()}>
            {busy ? 'Création du foyer…' : 'Créer notre foyer'}
          </button>
        </>
      )}
      <button type="button" className="button button-block" onClick={() => void signOut()}>
        Changer de compte
      </button>
    </main>
    <FeedbackHosts />
    </>
  );
}
