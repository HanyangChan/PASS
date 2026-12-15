import AsyncStorage from '@react-native-async-storage/async-storage';
import { localDemo } from '../runtimeConfig';
import { restoreLocalDemoAccount } from '../auth/localDemoAccount';

const prefixForAccount = async () => `pass.local-demo.v1:${(await restoreLocalDemoAccount()).id}:`;
export const recordStorage = localDemo ? {
  getItem: async (key: string) => AsyncStorage.getItem((await prefixForAccount()) + key),
  setItem: async (key: string, value: string) => AsyncStorage.setItem((await prefixForAccount()) + key, value),
  async multiSet(entries: [string, string][]) {
    const prefix = await prefixForAccount();
    return AsyncStorage.multiSet(entries.map(([key, value]) => [prefix + key, value]));
  },
  async getAllKeys() {
    const prefix = await prefixForAccount();
    return (await AsyncStorage.getAllKeys()).filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length));
  },
  async multiGet(keys: readonly string[]) {
    const prefix = await prefixForAccount();
    return (await AsyncStorage.multiGet(keys.map(key => prefix + key))).map(([key, value]) => [key.slice(prefix.length), value] as const);
  },
} : AsyncStorage;
