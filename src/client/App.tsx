import { useEffect, useState } from 'react';
import { signOut, useAuth, type AuthState } from './auth.ts';
import { Loading, NotFound } from './components.tsx';
import { startData, stopData, useData } from './data.ts';
import { configMissing } from './firebase.ts';
import { findHousehold, type HouseholdLookup } from './household.ts';
import { useRoute } from './router.ts';
import { HouseholdSetup } from './pages/HouseholdSetup.tsx';
import { Home } from './pages/Home.tsx';
import { ItemDetail } from './pages/ItemDetail.tsx';
import { ItemForm } from './pages/ItemForm.tsx';
import { Items } from './pages/Items.tsx';
import { Settings } from './pages/Settings.tsx';
import { ShopSettings } from './pages/ShopSettings.tsx';
import { ShopView } from './pages/ShopView.tsx';
import { Shops } from './pages/Shops.tsx';
import { SignIn } from './pages/SignIn.tsx';

type User = NonNullable<AuthState['user']>;

export function App() {
  // Without the Firebase settings nothing else can work: a developer sees this, never the owner.
  if (configMissing) {
    return (
      <main className="sign-in">
        <h1 className="wordmark">_todo</h1>
        <p className="banner banner-error">Configuration Firebase absente. Copie .env.example en .env.local, remplis-le, puis relance la compilation.</p>
      </main>
    );
  }
  return <Gate />;
}

function Gate() {
  const auth = useAuth();
  if (auth.status === 'loading') return <Loading />;
  if (auth.status === 'signedOut' || !auth.user) return <SignIn />;
  return <Household user={auth.user} />;
}

/** Finds the household of the signed-in user (saved copy first, so a cold start works offline), then starts the data. */
function Household({ user }: { user: User }) {
  const [lookup, setLookup] = useState<HouseholdLookup | null>(null);
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setOffline(false);
    setLookup(null);
    findHousehold(user.uid, user.email)
      .then((found) => alive && setLookup(found))
      .catch(() => alive && setOffline(true));
    return () => {
      alive = false;
    };
  }, [user.uid, user.email, attempt]);

  if (lookup?.kind === 'member') return <Shell user={user} householdId={lookup.householdId} />;
  return (
    <HouseholdSetup
      user={user}
      lookup={lookup}
      offline={offline}
      onRetry={() => setAttempt((n) => n + 1)}
      onReady={(householdId) => setLookup({ kind: 'member', householdId })}
    />
  );
}

function Shell({ user, householdId }: { user: User; householdId: string }) {
  const data = useData();
  useEffect(() => {
    startData(householdId, user.uid);
    return () => stopData();
  }, [householdId, user.uid]);

  if (data.status === 'error') {
    return (
      <main className="sign-in">
        <h1 className="wordmark">_todo</h1>
        <p className="banner banner-error" role="alert">
          {data.error}
        </p>
        <button type="button" className="button button-primary button-block" onClick={() => location.reload()}>
          Réessayer
        </button>
        <button type="button" className="button button-block" onClick={() => void signOut()}>
          Se déconnecter
        </button>
      </main>
    );
  }
  if (data.status === 'loading') return <Loading />;
  return <Routes user={user} householdId={householdId} />;
}

function Routes({ user, householdId }: { user: User; householdId: string }) {
  const [a, b, c] = useRoute();
  if (a === undefined) return <Home />;
  if (a === 'magasin' && b && !c) return <ShopView shopId={b} />;
  if (a === 'article' && b === 'nouveau' && !c) return <ItemForm itemId={null} />;
  if (a === 'article' && b && !c) return <ItemDetail itemId={b} />;
  if (a === 'article' && b && c === 'modifier') return <ItemForm itemId={b} />;
  if (a === 'articles' && !b) return <Items />;
  if (a === 'magasins' && !b) return <Shops />;
  if (a === 'magasins' && b && !c) return <ShopSettings shopId={b} />;
  if (a === 'reglages' && !b) return <Settings householdId={householdId} user={user} />;
  return <NotFound />;
}
