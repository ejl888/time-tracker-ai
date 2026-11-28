import { useSyncExternalStore } from 'react'
import type { StorageProblem, StorageStatus } from './storage/storageStatus.ts'

const MESSAGES: Record<StorageProblem, string> = {
  save: "Couldn't save your change: the browser's storage is full or blocked. Try again.",
  read: "Couldn't read your data from the browser's storage.",
  damaged:
    "Couldn't read your data from the browser's storage. Nothing will be saved, so the stored data isn't overwritten.",
}

/**
 * The app-wide message about the current storage problem, with a button to close it; nothing without one.
 * Every failure remounts the message, so a repeated one is announced again.
 */
export function StorageAlert({ status }: { status: StorageStatus }) {
  const problem = useSyncExternalStore(status.subscribe, status.problem)
  const failures = useSyncExternalStore(status.subscribe, status.failures)
  if (!problem) return null
  return (
    <div className="storage-alert" key={failures}>
      <p className="msg err" role="alert">
        {MESSAGES[problem]}
      </p>
      <button
        className="close"
        type="button"
        aria-label="Close message"
        onClick={status.dismiss}
      >
        ×
      </button>
    </div>
  )
}
