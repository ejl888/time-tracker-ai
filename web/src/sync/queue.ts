import type { BaseRecord } from '../domain/records.ts'
import type { Kind } from './kinds.ts'

/** The localStorage key of the changes waiting to be sent. */
export const QUEUE_KEY = 'timetracker.syncQueue'

/** A change waiting to be sent: the whole record as it was saved. */
export interface Change {
  kind: Kind
  record: BaseRecord
}

/** A queue whose stored JSON can't be parsed or is not an array; a SyntaxError, like other damaged storage. */
export class DamagedQueueError extends SyntaxError {}

function isOf(change: Change, kind: Kind, id: string): boolean {
  return change.kind === kind && change.record.id === id
}

function sameRecord(a: Change, b: Change): boolean {
  return isOf(a, b.kind, b.record.id)
}

/** The changes stored as JSON; throws a DamagedQueueError when it is damaged or not an array. */
function parse(json: string): Change[] {
  let changes: unknown
  try {
    changes = JSON.parse(json)
  } catch (error) {
    throw new DamagedQueueError(`Stored ${QUEUE_KEY} is damaged`, {
      cause: error,
    })
  }
  if (!Array.isArray(changes)) {
    throw new DamagedQueueError(`Stored ${QUEUE_KEY} is not an array`)
  }
  return changes as Change[]
}

/**
 * The changes waiting to be sent, in the order they were made, kept in `storage` as a JSON array. One change per
 * record: the whole record wins anyway, so a newer change replaces the older one. A damaged queue can't be read
 * and is never overwritten: every action throws a DamagedQueueError.
 */
export function createSyncQueue(storage: Storage) {
  function read(): Change[] {
    const json = storage.getItem(QUEUE_KEY)
    return json === null ? [] : parse(json)
  }

  function write(changes: Change[]): void {
    storage.setItem(QUEUE_KEY, JSON.stringify(changes))
  }

  return {
    all: read,

    /** Whether a change of the record waits to be sent. */
    has(kind: Kind, id: string): boolean {
      return read().some((change) => isOf(change, kind, id))
    },

    /** Adds the change at the end, in place of an older change of the same record. */
    add(change: Change): void {
      write([...read().filter((queued) => !sameRecord(queued, change)), change])
    },

    /** Removes the change once it was sent; a newer change of the same record stays. */
    remove(change: Change): void {
      const sent = JSON.stringify(change.record)
      write(
        read().filter(
          (queued) =>
            !sameRecord(queued, change) ||
            JSON.stringify(queued.record) !== sent,
        ),
      )
    },
  }
}

export type SyncQueue = ReturnType<typeof createSyncQueue>
