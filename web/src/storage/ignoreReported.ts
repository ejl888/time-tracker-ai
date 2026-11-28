/** The errors a repository has reported to the storage status. */
const reported = new WeakSet<object>()

/** Marks an error as reported to the storage status, so `ignoreReported` swallows it. */
export function markReported(error: unknown): void {
  if (typeof error === 'object' && error !== null) reported.add(error)
}

/**
 * Ignores a failed storage action; pass it to `catch`. The repository has already reported the failure to the
 * storage status, which shows the message, so the caller only stays as it was. Any other error is rethrown, so
 * bugs are not hidden.
 */
export function ignoreReported(error: unknown): void {
  if (typeof error === 'object' && error !== null && reported.has(error)) {
    return
  }
  throw error
}
