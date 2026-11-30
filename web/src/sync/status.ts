/** What the sync shows: busy, done, offline, or stopped because the backend could not be reached. */
export type SyncState = 'synced' | 'syncing' | 'offline' | 'unreachable'

/** The sync's status at one moment; the same object until something changes. */
export interface SyncSnapshot {
  state: SyncState
  /** The changes waiting to be sent. */
  waiting: number
  /** The changes the backend refused since they were last dismissed. */
  refused: number
}

/** How a cycle ended: everything went through, or it stopped with changes still waiting. */
type CycleResult = 'synced' | 'unreachable'

interface StatusSources {
  /** How many changes wait to be sent. */
  waiting(): number
  /** Whether the device is online. */
  online(): boolean
}

function same(a: SyncSnapshot, b: SyncSnapshot): boolean {
  return (
    a.state === b.state && a.waiting === b.waiting && a.refused === b.refused
  )
}

/**
 * What the sync tells the screens. Offline beats everything. Until the first cycle ends, and while a shown cycle
 * runs, it is syncing; otherwise it is how the last cycle ended. A cycle that is not shown (a retry after the backend
 * could not be reached) keeps the last result, so the label doesn't flicker on every retry.
 */
export function createSyncStatus({ waiting, online }: StatusSources) {
  let refused = 0
  let last: CycleResult | undefined
  let showsCycle = false
  let snapshot: SyncSnapshot | undefined
  const listeners = new Set<() => void>()

  function changed(): void {
    listeners.forEach((listener) => listener())
  }

  function state(): SyncState {
    if (!online()) return 'offline'
    if (showsCycle || last === undefined) return 'syncing'
    return last
  }

  return {
    /** Tells the listeners that something the status depends on changed. */
    changed,
    /** The current status; the same object as before when nothing changed. */
    snapshot(): SyncSnapshot {
      const current = { state: state(), waiting: waiting(), refused }
      if (!snapshot || !same(snapshot, current)) snapshot = current
      return snapshot
    },
    /** A cycle started; `shown` makes the status syncing while it runs. */
    cycleStarted(shown: boolean): void {
      showsCycle = shown
      changed()
    },
    cycleEnded(result: CycleResult): void {
      showsCycle = false
      last = result
      changed()
    },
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
