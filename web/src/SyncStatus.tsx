import { useSyncExternalStore } from 'react'
import type { Sync, SyncSnapshot } from './sync/sync.ts'
import './sync.css'

/** What the label says in each state, before the number waiting. */
const STATES: Record<SyncSnapshot['state'], string> = {
  synced: '✓ Synced',
  syncing: '↻ Syncing…',
  offline: 'Offline',
  unreachable: "Can't reach the server",
}

/** The label's text: the state, and for offline and unreachable the changes waiting, if any. */
function labelOf({ state, waiting }: SyncSnapshot): string {
  const stopped = state === 'offline' || state === 'unreachable'
  return stopped && waiting > 0
    ? `${STATES[state]} · ${waiting} waiting`
    : STATES[state]
}

function refusedText(refused: number): string {
  return refused === 1
    ? '1 change refused by the server'
    : `${refused} changes refused by the server`
}

interface SyncStatusProps {
  sync: Pick<Sync, 'status' | 'subscribe' | 'dismissRefused'>
  /** Where the copy sits, for the styles that show one of them per layout. */
  className?: string
}

/**
 * The quiet label with the sync's state, and next to it the changes the backend refused, in the warning colour,
 * with a button to dismiss them.
 */
export function SyncStatus({ sync, className }: SyncStatusProps) {
  const status = useSyncExternalStore(sync.subscribe, sync.status)
  return (
    <div className={className ? `sync ${className}` : 'sync'}>
      <span className="sync-status">{labelOf(status)}</span>
      {status.refused > 0 && (
        <div className="sync-refused">
          <p className="msg warn" role="alert">
            {refusedText(status.refused)}
          </p>
          <button
            className="close"
            type="button"
            aria-label="Dismiss"
            onClick={sync.dismissRefused}
          >
            ×
          </button>
        </div>
      )}
    </div>
  )
}
