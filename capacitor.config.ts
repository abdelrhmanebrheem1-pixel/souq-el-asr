import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.hyperaltahara.store',
  appName: 'هايبر الطاهرة',
  webDir: 'public',
  server: {
    // The current store is served by the Cloudflare Worker.
    // This keeps storefront and API requests on the same origin.
    url: 'https://souq-el-asr.landmark1.workers.dev',
    cleartext: false,
    allowNavigation: ['souq-el-asr.landmark1.workers.dev'],
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
  },
};

export default config;
