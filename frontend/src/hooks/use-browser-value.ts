import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};
const ready = () => true;
const notReady = () => false;

/** Use a primitive browser snapshot without changing the server's first render. */
export function useBrowserValue<T>(read: () => T, serverValue: T): T {
  return useSyncExternalStore(subscribe, read, () => serverValue);
}

export function useClientReady() {
  return useSyncExternalStore(subscribe, ready, notReady);
}
