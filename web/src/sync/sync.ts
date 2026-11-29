import type { BaseRecord } from '../domain/records.ts'
import { isReported } from '../storage/ignoreReported.ts'
import { BackendError } from './backend.ts'
import type { BackendClient, ChangesPage } from './backend.ts'
import type { Kind, RecordOfKind, Repositories } from './kinds.ts'
import { createSyncQueue } from './queue.ts'
import { createRetry, globalTimers } from './retry.ts'
import type { Timers } from './retry.ts'

export type { Timers } from './retry.ts'

/** The localStorage key of the last sequence number fetched. */
export const SEQUENCE_KEY = 'timetracker.syncSequence'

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
}

export interface SyncOptions {
  backend: BackendClient
  /** Where the queue and the sequence number are kept. */
  storage: Storage
  /** The local records, written without syncing them again. */
  repositories: Repositories
  /** The timers for the retries; the global ones by default. */
  timers?: Timers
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

function isUnreachable(error: unknown): boolean {
  return error instanceof BackendError && error.reason === 'unreachable'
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
}: SyncOptions): Sync {
  const queue = createSyncQueue(storage)
  const retry = createRetry(timers, () => void syncNow())
  let running: Promise<void> | undefined
  let next: Promise<void> | undefined
  /** Whether `stop` was called since the last `syncNow`. */
  let stopping = false

  async function send(): Promise<void> {
    for (const change of queue.all()) {
      await backend.put(change.kind, change.record)
      queue.remove(change)
    }
  }

  /** Stores the fetched records, except those with a change still queued: that change wins once it is sent. */
  async function store<K extends Kind>(
    kind: K,
    records: RecordOfKind[K][],
  ): Promise<void> {
    for (const record of records) {
      if (!queue.has(kind, record.id)) await repositories[kind].save(record)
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
    } while (page.more)
  }

  async function cycle(): Promise<void> {
    try {
      await send()
      await fetchChanges()
      retry.reset()
    } catch (error) {
      if (isUnreachable(error) && !stopping) retry.schedule()
      stopped(error)
    }
  }

  /** Runs a cycle, or queues one more after the cycle that runs. */
  function request(): Promise<void> {
    if (!running) {
      running = cycle().finally(() => {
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
    return request()
  }

  return {
    changed(kind, record) {
      queue.add({ kind, record })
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
  }
}
