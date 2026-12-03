import type { Sync } from './sync.ts'

/** The prefix of the localStorage keys the app writes. */
const KEY_PREFIX = 'timetracker.'

/**
 * Shows what another tab of this browser changed. The tabs share the localStorage, and one tab's sync moves the shared
 * sequence number on, so the other tab would never fetch those changes itself. Returns the function that stops
 * listening.
 */
export function startOtherTabUpdates(
  sync: Pick<Sync, 'changedElsewhere'>,
  window: Window,
): () => void {
  /**
   * The timeout that tells the sync once per burst of events: another tab's sync writes a key per stored record, and
   * each call loads every screen again.
   */
  let pending: ReturnType<typeof setTimeout> | undefined

  function tell(): void {
    pending = undefined
    sync.changedElsewhere()
  }

  function storage(event: StorageEvent): void {
    if (event.storageArea !== window.localStorage) return
    // No key: the other tab cleared the storage.
    if (event.key === null || event.key.startsWith(KEY_PREFIX)) {
      pending ??= setTimeout(tell, 0)
    }
  }

  window.addEventListener('storage', storage)
  return () => {
    window.removeEventListener('storage', storage)
    clearTimeout(pending)
  }
}
