import type { BaseRecord } from '../domain/records.ts'
import { isReported, markReported } from '../storage/ignoreReported.ts'
import type { StorageStatus } from '../storage/storageStatus.ts'
import { BackendError } from './backend.ts'
import type { BackendClient, BackendFailure, ChangesPage } from './backend.ts'
import type { Kind, RecordOfKind, Repositories } from './kinds.ts'
import { alwaysOnline } from './connection.ts'
import type { Connection } from './connection.ts'
import { DamagedQueueError, QUEUE_KEY, createSyncQueue } from './queue.ts'
import { createRetry, globalTimers } from './retry.ts'
import { createSyncStatus } from './status.ts'
import type { SyncSnapshot } from './status.ts'
import type { Timers } from './retry.ts'

export type { Connection } from './connection.ts'
export type { Timers } from './retry.ts'
export type { SyncSnapshot, SyncState } from './status.ts'

/** The localStorage key of the last sequence number fetched. */
export const SEQUENCE_KEY = 'timetracker.syncSequence'

/** The localStorage key set once the first sync put the local records in the queue, until it stores a sequence. */
export const FIRST_SYNC_KEY = 'timetracker.syncFirstQueued'

/** The name of the Web Lock a cycle holds. */
const LOCK_NAME = 'timetracker.sync'

/** The kinds in the order the first sync queues them: labels before the entries that use them. */
const KINDS: Kind[] = ['label', 'entry', 'contract', 'expectedHours']

/** Keeps the local records in sync with the backend. */
export interface Sync {
  /** A record was saved locally: queue it and sync. */
  changed(kind: Kind, record: BaseRecord): void
  /** Syncs now, or once more after the cycle that runs; never rejects. */
  syncNow(): Promise<void>
  /** Resolves once no cycle runs or waits; a scheduled retry does not count. */
  idle(): Promise<void>
  /** Cancels a waiting retry, and the one a running cycle would schedule, until the next `syncNow`. */
  stop(): void
  /** What the screens show about the sync; the same object until it changes. */
  status(): SyncSnapshot
  /** How many changes the backend refused since the last `dismissRefused`. */
  refused(): number
  /** Sets the count of refused changes back to 0. */
  dismissRefused(): void
  /**
   * Raised by one after each cycle that stored records from another device, and after a change in another tab, so the
   * screens load again.
   */
  revision(): number
  /** Another tab changed the stored data: raises the revision and reads the waiting changes again. */
  changedElsewhere(): void
  /** Calls the listener whenever the status or the revision changes; returns a function that stops it. */
  subscribe(listener: () => void): () => void
}

/** What the sync needs of a lock manager such as `navigator.locks`. */
export interface Locks {
  /** Runs the callback once no other holder of the named lock runs; resolves when it is done. */
  request(name: string, callback: () => Promise<void>): Promise<void>
}

export interface SyncOptions {
  backend: BackendClient
  /** Where the queue and the sequence number are kept. */
  storage: Storage
  /** The local records, written without syncing them again. */
  repositories: Repositories
  /** The timers for the retries; the global ones by default. */
  timers?: Timers
  /** Whether the device is online; always by default, `browserConnection` in the app. */
  connection?: Connection
  /** Where a damaged queue is reported, under its own key; not reported by default. */
  storageStatus?: StorageStatus
  /**
   * Lets one cycle run at a time across the tabs; the browser's Web Locks by default, if it has them. Tabs share the
   * queue and the sequence number: two cycles at once could send an older queued version after a newer one, which
   * would then win.
   */
  locks?: Locks
}

/**
 * Reports a failure that stopped a cycle. The backend's failures are expected: the queue waits for the next cycle.
 * Storage failures (a blocked or full localStorage throws a DOMException) show in the storage alert through the
 * repositories. Anything else is a bug.
 */
function stopped(error: unknown): void {
  if (
    error instanceof BackendError ||
    error instanceof DOMException ||
    isReported(error)
  ) {
    return
  }
  console.error('Sync stopped', error)
}

/** Whether two records have the same fields, in any order; records are flat, so each value compares as is. */
function sameFields(a: BaseRecord, b: BaseRecord): boolean {
  const fields = Object.entries(a)
  const others = new Map(Object.entries(b))
  return (
    fields.length === others.size &&
    fields.every(([key, value]) => others.has(key) && others.get(key) === value)
  )
}

function failedFor(reason: BackendFailure, error: unknown): boolean {
  return error instanceof BackendError && error.reason === reason
}

/**
 * The sync engine. A cycle sends the queued changes in order, then fetches the changes of the other devices and
 * applies them locally. One cycle runs at a time; a request while one runs makes exactly one more run after it.
 */
export function createSync({
  backend,
  storage,
  repositories,
  timers = globalTimers,
  connection = alwaysOnline,
  storageStatus,
  locks = globalThis.navigator?.locks,
}: SyncOptions): Sync {
  const queue = createSyncQueue(storage)
  const retry = createRetry(timers, () => void request())
  let running: Promise<void> | undefined
  let next: Promise<void> | undefined
  /** Whether `stop` was called since the last `syncNow`. */
  let stopping = false
  /** Whether a `syncNow` asked for the next cycle; a retry alone starts one that is not shown as syncing. */
  let asked = false
  let revision = 0
  /** Whether the running cycle stored a fetched record. */
  let stored = false
  const status = createSyncStatus({
    waiting,
    online: () => connection.online(),
  })
  connection.subscribe(status.changed)

  /** How many changes wait to be sent; 0 when the queue can't be read, which the storage alert reports. */
  function waiting(): number {
    try {
      return queue.all().length
    } catch {
      return 0
    }
  }

  /**
   * Reports a damaged queue to the storage status, like a repository reports damaged records, and marks it reported.
   * Returns whether the error was a damaged queue.
   */
  function reportedDamage(error: unknown): boolean {
    if (!(error instanceof DamagedQueueError)) return false
    storageStatus?.fail('damaged', QUEUE_KEY)
    markReported(error)
    return true
  }

  /**
   * The first sync of a browser (no sequence stored) puts every local record in the queue, deleted ones too, so the
   * data from before the backend is kept (decision 25). That happens once, remembered in storage: a retry before the
   * first sync succeeds leaves the queue as it is. A record that already has a change queued keeps that change.
   */
  async function queueLocalRecords(): Promise<void> {
    if (
      storage.getItem(SEQUENCE_KEY) !== null ||
      storage.getItem(FIRST_SYNC_KEY) !== null
    ) {
      return
    }
    const local = await Promise.all(
      KINDS.map(async (kind) => ({
        kind,
        records: await repositories[kind].all(),
      })),
    )
    for (const { kind, records } of local) {
      for (const record of records) {
        if (!queue.has(kind, record.id)) queue.add({ kind, record })
      }
    }
    storage.setItem(FIRST_SYNC_KEY, 'true')
  }

  /**
   * Sends the queued changes in order. A change the backend refuses is dropped and counted: sending it again won't
   * help, and the record stays as it is on the device. An unreachable backend stops the cycle with the rest queued.
   */
  async function send(): Promise<void> {
    for (const change of queue.all()) {
      try {
        await backend.put(change.kind, change.record)
      } catch (error) {
        if (!failedFor('refused', error)) throw error
        status.refuse()
      }
      // The backend answered, so a failure after this change is retried after the shortest wait again.
      retry.reset()
      queue.remove(change)
      status.changed()
    }
  }

  /**
   * Stores the fetched records, except those with a change still queued: that change wins once it is sent. A record
   * equal to the stored one, such as an own change echoed back, is left as it is.
   */
  async function store<K extends Kind>(
    kind: K,
    records: RecordOfKind[K][],
  ): Promise<void> {
    for (const record of records) {
      if (queue.has(kind, record.id)) continue
      const local = await repositories[kind].get(record.id)
      if (local && sameFields(local, record)) continue
      await repositories[kind].save(record)
      stored = true
    }
  }

  async function apply(page: ChangesPage): Promise<void> {
    await store('label', page.labels)
    await store('entry', page.entries)
    await store('contract', page.contracts)
    await store('expectedHours', page.expectedHours)
  }

  async function fetchChanges(): Promise<void> {
    let page: ChangesPage
    do {
      page = await backend.changes(Number(storage.getItem(SEQUENCE_KEY) ?? 0))
      await apply(page)
      storage.setItem(SEQUENCE_KEY, String(page.sequence))
      storage.removeItem(FIRST_SYNC_KEY)
    } while (page.more)
  }

  async function cycle(): Promise<void> {
    status.cycleStarted(asked)
    asked = false
    stored = false
    try {
      await queueLocalRecords()
      await send()
      await fetchChanges()
      retry.reset()
      status.cycleEnded('synced')
    } catch (error) {
      if (failedFor('unreachable', error) && !stopping) retry.schedule()
      // Whatever stopped it, the changes still wait.
      status.cycleEnded('unreachable')
      reportedDamage(error)
      stopped(error)
    } finally {
      // Also after a failure: the records stored before it are shown.
      if (stored) {
        revision++
        status.changed()
      }
    }
  }

  /** Runs a cycle once no other tab's cycle runs; it reads the queue only then. */
  function lockedCycle(): Promise<void> {
    if (!locks) return cycle()
    // Web Locks pass the lock to the callback; the cycle does not need it.
    return locks.request(LOCK_NAME, () => cycle())
  }

  /** Runs a cycle, or queues one more after the cycle that runs. */
  function request(): Promise<void> {
    if (!running) {
      running = lockedCycle().finally(() => {
        running = undefined
      })
      return running
    }
    next ??= running.then(() => {
      next = undefined
      return request()
    })
    return next
  }

  function syncNow(): Promise<void> {
    stopping = false
    asked = true
    return request()
  }

  return {
    changed(kind, record) {
      try {
        queue.add({ kind, record })
      } catch (error) {
        // The record is stored locally; the damaged queue is reported and left as it is.
        if (reportedDamage(error)) return
        throw error
      }
      status.changed()
      void syncNow()
    },
    syncNow,
    async idle() {
      while (running ?? next) await (next ?? running)
    },
    stop() {
      stopping = true
      retry.cancel()
    },
    status: status.snapshot,
    refused: status.refused,
    dismissRefused: status.dismissRefused,
    revision: () => revision,
    changedElsewhere() {
      revision++
      status.changed()
    },
    subscribe: status.subscribe,
  }
}
