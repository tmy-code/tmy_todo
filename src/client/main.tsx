import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { initAndroidApp, isAndroidApp } from './native.ts';
import './tokens.css';
import './styles.css';

// The Android app bundles its screens, so it has no service worker: Firestore's own cache keeps the data offline.
if (isAndroidApp) initAndroidApp();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
