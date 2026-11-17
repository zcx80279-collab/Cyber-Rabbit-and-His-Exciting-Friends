import type {CapacitorConfig} from '@capacitor/cli';
const config: CapacitorConfig = {
  appId: 'com.chacha.magicrabbit.mobile', appName: '사이버토끼OS', webDir: 'dist',
  android: {backgroundColor: '#050208', allowMixedContent: false},
  server: {androidScheme: 'https', hostname: 'localhost'},
};
export default config;
