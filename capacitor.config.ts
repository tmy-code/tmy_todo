import type { CapacitorConfig } from '@capacitor/cli';

// The Android app (ADR 0002). The screens are bundled from `npm run build:android`. The Firebase settings are injected at
// build time and never written here.
const config: CapacitorConfig = {
  appId: 'com.tmycode.tmy_todo',
  appName: '_todo',
  webDir: 'dist/android',
  plugins: {
    SplashScreen: { launchShowDuration: 0, backgroundColor: '#000000' },
    FirebaseAuthentication: { skipNativeAuth: true, providers: ['google.com'] },
  },
};

export default config;
