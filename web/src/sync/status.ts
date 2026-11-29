/** What the sync tells the screens: for now the changes the backend refused, until they are dismissed. */
export function createSyncStatus() {
  let refused = 0
  const listeners = new Set<() => void>()

  function changed(): void {
    listeners.forEach((listener) => listener())
  }

  return {
    refused: () => refused,
    /** Counts one more refused change. */
    refuse(): void {
      refused++
      changed()
    },
    dismissRefused(): void {
      if (refused === 0) return
      refused = 0
      changed()
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export type SyncStatus = ReturnType<typeof createSyncStatus>
