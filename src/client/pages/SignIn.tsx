import { useState } from 'react';
import { signIn } from '../auth.ts';
import { FormError } from '../components.tsx';

/** The first screen when nobody is signed in: one button, Google's own sign-in. */
export function SignIn() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    setError(null);
    if (!navigator.onLine) {
      setError('Pas de connexion internet. La première connexion en a besoin.');
      return;
    }
    setBusy(true);
    try {
      await signIn();
    } catch (e) {
      if (!(e instanceof Error && e.message === 'cancelled')) {
        setError("La connexion avec Google n’a pas abouti. Vérifie la connexion internet, puis réessaie.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="sign-in">
      <h1 className="wordmark">_todo</h1>
      <p>Les courses du foyer, partagées entre les deux téléphones.</p>
      <FormError error={error} />
      <button type="button" className="button button-primary button-block" disabled={busy} onClick={() => void go()}>
        {busy ? 'Connexion…' : 'Se connecter avec Google'}
      </button>
    </main>
  );
}
