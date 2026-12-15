import 'react-native-url-polyfill/auto';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';
import { localDemo, supabaseUrl, supabaseKey } from '../runtimeConfig';
import { resolveAuthConfig } from './config';
import { createSecureSessionStorage } from './secureSessionStorage';
import { createAuthService } from '../services/authService';
import { restoreLocalDemoAccount } from './localDemoAccount';
let configurationError = '';
const config = (() => {
  try { return resolveAuthConfig(supabaseUrl, supabaseKey); }
  catch (error) { configurationError = (error as Error).message; return null; }
})();
export const supabaseConfig = config;
const nativeStorage = createSecureSessionStorage({
  getItemAsync: key => SecureStore.getItemAsync(key),
  setItemAsync: (key, value) => SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }),
  deleteItemAsync: key => SecureStore.deleteItemAsync(key),
});
export const supabase = config && !localDemo ? createClient(config.url, config.key, {
  auth: {
    ...(Platform.OS !== 'web' ? { storage: nativeStorage } : {}),
    persistSession: true, autoRefreshToken: true, detectSessionInUrl: false,
  },
}) : null;
export const authService = createAuthService(supabase, localDemo ? restoreLocalDemoAccount : undefined);
export const authConfigurationError = configurationError;
