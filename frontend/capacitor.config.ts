import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.chordmagic.app',
  appName: 'GuitarChordMagic',
  webDir: 'dist',
  server: {
    androidScheme: 'http',
    allowNavigation: ['121.43.59.139']
  }
};

export default config;
