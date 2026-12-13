import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { initAndroidApp, isAndroidApp } from './native.ts';
import { initUpdater } from './updater/store.ts';
import './tokens.css';
import './styles.css';

// The Android app bundles its screens, so it has no service worker: Firestore's own cache keeps the data offline.
if (isAndroidApp) initAndroidApp();
// In-app updates (ADR 0005): fire and forget, the app never waits for it.
if (isAndroidApp) initUpdater();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
