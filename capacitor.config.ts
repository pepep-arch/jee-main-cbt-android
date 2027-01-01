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
      // overlaysWebView: true prevents StatusBar from fighting Android edge-to-edge / sticky
      // immersive fullscreen configured in MainActivity (bars stay hidden and reveal transiently
      // on edge swipe). LIGHT style = dark icons when swiped open over light surfaces.
      style: 'LIGHT',
      backgroundColor: '#00000000',
      overlaysWebView: true,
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
