import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'in.jeemaincbt.app',
  appName: 'JEE Main CBT',
  webDir: 'www',
  server: {
    // Use https scheme so IndexedDB, cookies, and Firebase requests behave cleanly
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#F5F3EE',
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    StatusBar: {
      // LIGHT style = dark clock/icons on warm-paper #F5F3EE header background
      style: 'LIGHT',
      backgroundColor: '#F5F3EE',
      overlaysWebView: false,
    },
    SplashScreen: {
      launchShowDuration: 250,
      launchAutoHide: true,
      backgroundColor: '#F5F3EE',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
  },
};

export default config;
