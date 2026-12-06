import { createMMKV } from 'react-native-mmkv';
import { createJSONStorage } from 'zustand/middleware';

/** Zustand persist storage backed by its own MMKV instance */
export function mmkvStorage(id: string) {
  const mmkv = createMMKV({ id });
  return createJSONStorage(() => ({
    getItem: (name) => mmkv.getString(name) ?? null,
    setItem: (name, value) => mmkv.set(name, value),
    removeItem: (name) => {
      mmkv.remove(name);
    },
  }));
}
