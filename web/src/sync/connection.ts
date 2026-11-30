/** Whether the device is online, and a way to hear when that changes. */
export interface Connection {
  online(): boolean
  /** Calls the listener whenever the device goes offline or comes back online; returns a function that stops it. */
  subscribe(listener: () => void): () => void
}

/** The part of the browser's `window` the connection uses; typed here, as the specs on Node have no DOM types. */
interface OnlineEvents {
  navigator: { onLine: boolean }
  addEventListener(type: 'online' | 'offline', listener: () => void): void
  removeEventListener(type: 'online' | 'offline', listener: () => void): void
}

/** The browser's connection: `navigator.onLine` and the `online` and `offline` events. */
export function browserConnection(window: OnlineEvents): Connection {
  return {
    online: () => window.navigator.onLine,
    subscribe(listener) {
      window.addEventListener('online', listener)
      window.addEventListener('offline', listener)
      return () => {
        window.removeEventListener('online', listener)
        window.removeEventListener('offline', listener)
      }
    },
  }
}

/** A connection that is always online: the engine's default, so it also runs where there is no browser (the shared specs on Node). */
export const alwaysOnline: Connection = {
  online: () => true,
  subscribe: () => () => {},
}
