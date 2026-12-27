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
    backgroundColor: '#F4F7FC',
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    StatusBar: {
      // LIGHT style = dark clock/icons on light #F4F7FC header background
      style: 'LIGHT',
      backgroundColor: '#F4F7FC',
      overlaysWebView: false,
    },
    SplashScreen: {
      launchShowDuration: 300,
      launchAutoHide: true,
      backgroundColor: '#F4F7FC',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
  },
};

export default config;
