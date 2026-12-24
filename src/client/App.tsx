import { useEffect, useState } from 'react';
import { signOut, useAuth, type AuthState } from './auth.ts';
import { startCalendarSync, stopCalendarSync } from './calendar/sync.ts';
import { Loading, NotFound } from './components.tsx';
import { startData, stopData, useData } from './data.ts';
import { configMissing } from './firebase.ts';
import { findHousehold, type HouseholdLookup } from './household.ts';
import { forgetPushToken, usePushRegistration } from './push.ts';
import { navigate, useRoute, useRouteScroll } from './router.ts';
import { CategoryForm } from './pages/CategoryForm.tsx';
import { CategoryPicker } from './pages/CategoryPicker.tsx';
import { HouseholdSetup } from './pages/HouseholdSetup.tsx';
import { History } from './pages/History.tsx';
import { Home } from './pages/Home.tsx';
import { ItemForm } from './pages/ItemForm.tsx';
import { Items } from './pages/Items.tsx';
import { ProductRefForm } from './pages/ProductRefForm.tsx';
import { Settings } from './pages/Settings.tsx';
import { ShopSettings } from './pages/ShopSettings.tsx';
import { ShopView } from './pages/ShopView.tsx';
import { Shops } from './pages/Shops.tsx';
import { SignIn } from './pages/SignIn.tsx';
import { TripView } from './pages/TripView.tsx';
import { Tasks } from './pages/Tasks.tsx';
import { TaskForm } from './pages/TaskForm.tsx';
import { startTaskCleanup } from './task-data.ts';
import { updaterConfig } from './updater/config.ts';
import { shouldOpenUpdateScreen } from './updater/release.ts';
import { markPrompted, skippedVersion, useUpdater } from './updater/store.ts';
import { UpdateScreen } from './updater/UpdateScreen.tsx';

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
  // Also covers a sign-out made offline, where the token could not be removed from the account.
  useEffect(() => {
    if (auth.status === 'signedOut') forgetPushToken();
  }, [auth.status]);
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
    const stopCleanup = startTaskCleanup();
    startCalendarSync(user.email);
    return () => {
      stopCalendarSync();
      stopCleanup();
      stopData();
    };
  }, [householdId, user.uid, user.email]);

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
  return <Routes key={`${user.uid}/${householdId}`} user={user} householdId={householdId} />;
}

/** True while the user is typing: a field has the focus, or a text field on screen (the quick-add one) has text. */
function userIsTyping(): boolean {
  const el = document.activeElement;
  if (el instanceof HTMLElement) {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || el.isContentEditable) return true;
  }
  return Array.from(document.querySelectorAll('main input, main textarea')).some(
    (field) => (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && field.type !== 'checkbox' && field.type !== 'radio' && field.value.trim() !== '',
  );
}

/** Opens the "Nouvelle version" screen by itself, only from the home screen and once per session (ADR 0005).
 *  Home has a text field (quick add): it waits until nothing is focused and the field is empty, never interrupting typing. */
function useAutoUpdatePrompt(route: string[]) {
  const updater = useUpdater();
  const [, setTick] = useState(0);
  const release = updater.check.status === 'available' ? updater.check.release : null;
  const open = shouldOpenUpdateScreen({
    route,
    release,
    // A failure of an earlier session must not hide a new release.
    downloadStatus: updater.download.status === 'failed' ? 'idle' : updater.download.status,
    skippedVersion: skippedVersion(),
    promptedThisSession: updater.promptedThisSession,
    // Home has no leave guard; typing is checked below.
    leaveGuarded: false,
  });

  // Look again when the focus leaves a field or the text changes.
  useEffect(() => {
    if (!open) return;
    const again = () => setTimeout(() => setTick((n) => n + 1), 0);
    document.addEventListener('focusout', again);
    document.addEventListener('input', again);
    return () => {
      document.removeEventListener('focusout', again);
      document.removeEventListener('input', again);
    };
  }, [open]);

  useEffect(() => {
    if (!open || userIsTyping()) return;
    markPrompted(true);
    navigate(updaterConfig.screenPath);
  });
}

function Routes({ user, householdId }: { user: User; householdId: string }) {
  const route = useRoute();
  // Keep the quick-add draft while visiting another screen, scoped to this account and household.
  const [taskDraft, setTaskDraft] = useState('');
  useRouteScroll(route);
  useAutoUpdatePrompt(route);
  usePushRegistration();
  const [a, b, c, d] = route;
  if (a === undefined) return <Home />;
  if (a === 'taches' && !b) return <Tasks draft={taskDraft} onDraftChange={setTaskDraft} />;
  if (a === 'tache' && b === 'nouvelle' && !c) return <TaskForm taskId={null} />;
  if (a === 'tache' && b && (!c || (c === 'modifier' && route.length === 3))) return <TaskForm key={b} taskId={b} />;
  if (a === 'historique' && !b) return <History />;
  if (a === 'historique' && b && !c) return <TripView key={b} tripId={b} />;
  if (a === 'magasin' && b && !c) return <ShopView shopId={b} />;
  if (a === 'article' && b === 'nouveau' && !c) return <ItemForm itemId={null} />;
  if (a === 'article' && b && c === 'reference' && d && route.length === 4) return <ProductRefForm key={`${b}/${d}`} itemId={b} refId={d} />;
  if (a === 'categorie' && b === 'nouvelle' && !c) return <CategoryForm itemId={null} />;
  if (a === 'categorie' && b && !c) return <CategoryForm key={b} itemId={b} />;
  if (a === 'choisir' && b && route.length <= 3) return <CategoryPicker key={`${b}/${c ?? ''}`} categoryId={b} shopId={c ?? null} />;
  if (a === 'article' && b && (!c || (c === 'modifier' && route.length === 3))) return <ItemForm key={b} itemId={b} />;
  if (a === 'articles' && !b) return <Items />;
  if (a === 'magasins' && !b) return <Shops />;
  if (a === 'magasins' && b && !c) return <ShopSettings shopId={b} />;
  if (a === 'reglages' && b === 'mise-a-jour' && !c) return <UpdateScreen />;
  if (a === 'reglages' && !b) return <Settings householdId={householdId} user={user} />;
  return <NotFound />;
}
