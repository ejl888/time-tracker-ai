import type { Sync } from './sync.ts'

/**
 * Syncs when the device comes back online and when the app comes to the foreground (a phone app switched to, a
 * browser tab shown again). Returns the function that stops listening.
 */
export function startSyncTriggers(
  sync: Pick<Sync, 'syncNow'>,
  window: Window,
): () => void {
  const { document } = window

  function online(): void {
    void sync.syncNow()
  }

  function visibilityChange(): void {
    if (document.visibilityState === 'visible') void sync.syncNow()
  }

  window.addEventListener('online', online)
  document.addEventListener('visibilitychange', visibilityChange)
  return () => {
    window.removeEventListener('online', online)
    document.removeEventListener('visibilitychange', visibilityChange)
  }
}
