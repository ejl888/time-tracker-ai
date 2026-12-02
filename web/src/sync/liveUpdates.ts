import { createRetry, globalTimers, type Timers } from './retry.ts'
import type { Sync } from './sync.ts'

const EVENTS_URL = '/api/events'
/** `EventSource.CLOSED`, as a number: the browser gave up and won't reconnect by itself. */
const CLOSED = 2

/**
 * Syncs as soon as the backend says another device changed something, over a server-sent events stream at
 * `/api/events`. The stream is only open while the app is visible. Returns the function that stops listening.
 */
export function startLiveUpdates(
  sync: Pick<Sync, 'syncNow'>,
  window: Window,
  open: (url: string) => EventSource = (url) => new EventSource(url),
  timers: Timers = globalTimers,
): () => void {
  const { document } = window
  let source: EventSource | undefined
  // The browser does not reconnect after an HTTP error, so the stream is reopened after a wait.
  const retry = createRetry(timers, connect)

  function syncNow(): void {
    void sync.syncNow()
  }

  function connect(): void {
    retry.cancel()
    const current = open(EVENTS_URL)
    source = current

    current.addEventListener('changed', syncNow)
    current.addEventListener('open', () => {
      retry.reset()
      // Changes may have been made before the stream was open or while it was down; sync coalesces overlapping
      // requests, so this costs nothing extra when start or foreground already sync.
      syncNow()
    })
    current.addEventListener('error', () => {
      // A replaced source no longer matters; while connecting, the browser tries again by itself.
      if (current !== source || current.readyState !== CLOSED) return
      source = undefined
      retry.schedule()
    })
  }

  function disconnect(): void {
    retry.cancel()
    source?.close()
    source = undefined
  }

  function isVisible(): boolean {
    return document.visibilityState === 'visible'
  }

  function visibilityChange(): void {
    if (!isVisible()) disconnect()
    else if (source === undefined) connect()
  }

  // Back online, a failed stream is reopened right away instead of after the pending wait.
  function online(): void {
    if (isVisible() && source === undefined) connect()
  }

  if (isVisible()) connect()
  document.addEventListener('visibilitychange', visibilityChange)
  window.addEventListener('online', online)
  return () => {
    document.removeEventListener('visibilitychange', visibilityChange)
    window.removeEventListener('online', online)
    disconnect()
  }
}
