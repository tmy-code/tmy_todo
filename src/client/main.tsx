import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { initAndroidApp, isAndroidApp } from './native.ts';
import { initScroll } from './router.ts';
import { initUpdater } from './updater/store.ts';
import './tokens.css';
import './styles.css';

// The Android app bundles its screens, so it has no service worker: Firestore's own cache keeps the data offline.
if (isAndroidApp) initAndroidApp();
// In-app updates (ADR 0005): fire and forget, the app never waits for it.
if (isAndroidApp) initUpdater();

// While a field that opens the keyboard has the focus, body gets "typing": on a phone the menu then steps aside (styles.css).
const TYPED = 'textarea, [contenteditable], input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=file], [type=range], [type=color])';
document.addEventListener('focusin', (e) => document.body.classList.toggle('typing', e.target instanceof Element && e.target.matches(TYPED)));
document.addEventListener('focusout', () => document.body.classList.remove('typing'));

initScroll();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
