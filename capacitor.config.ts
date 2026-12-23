import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.owlcad.app',
  appName: 'OWLCAD',
  webDir: 'dist',
  backgroundColor: '#0E0F10',
  android: {
    backgroundColor: '#0E0F10',
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 600,
      launchAutoHide: true,
      backgroundColor: '#0E0F10',
      showSpinner: false,
    },
    StatusBar: { backgroundColor: '#0E0F10', style: 'DARK', overlaysWebView: false },
  },
};

export default config;
