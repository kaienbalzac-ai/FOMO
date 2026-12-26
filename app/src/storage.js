// The 30-day login token. Secure storage on phones, localStorage in the web preview.
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const KEY = 'fomo.token';

export async function loadToken() {
  try {
    return Platform.OS === 'web' ? globalThis.localStorage?.getItem(KEY) ?? null : await SecureStore.getItemAsync(KEY);
  } catch { return null; }
}

export async function saveToken(token) {
  try {
    if (Platform.OS === 'web') {
      if (token) globalThis.localStorage.setItem(KEY, token); else globalThis.localStorage.removeItem(KEY);
    } else if (token) await SecureStore.setItemAsync(KEY, token);
    else await SecureStore.deleteItemAsync(KEY);
  } catch { /* the session then lasts until the app closes */ }
}
