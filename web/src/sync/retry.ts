/** The timers the retries are scheduled with; the global ones by default. */
export interface Timers {
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export const globalTimers: Timers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) =>
    clearTimeout(handle as ReturnType<typeof setTimeout>),
}

/** The wait before the first retry after the backend could not be reached; it doubles up to the longest. */
const FIRST_RETRY_MS = 5_000
const LONGEST_RETRY_MS = 60_000

/**
 * Retries what could not reach the backend, such as a sync cycle: after 5 s, then each wait doubles up to 60 s. A try
 * that succeeds cancels a waiting retry and the next failure starts at 5 s again.
 */
export function createRetry(timers: Timers, run: () => void) {
  let handle: unknown
  let wait = FIRST_RETRY_MS

  function cancel(): void {
    if (handle === undefined) return
    timers.clearTimeout(handle)
    handle = undefined
  }

  return {
    cancel,
    /** The backend answered: no retry is needed, and the next failure waits the shortest again. */
    reset() {
      cancel()
      wait = FIRST_RETRY_MS
    },
    /** A cycle could not reach the backend: try again after the next wait. */
    schedule() {
      cancel()
      handle = timers.setTimeout(() => {
        handle = undefined
        run()
      }, wait)
      wait = Math.min(wait * 2, LONGEST_RETRY_MS)
    },
  }
}
