import type { BaseRecord } from '../domain/records.ts'
import type { Repository } from '../domain/repository.ts'
import { markReported } from './ignoreReported.ts'
import type {
  StorageAction,
  StorageProblem,
  StorageStatus,
} from './storageStatus.ts'

/** The problem a failed action reports: damaged when the stored JSON can't be parsed. */
function problemOf(action: StorageAction, error: unknown): StorageProblem {
  return error instanceof SyntaxError ? 'damaged' : action
}

/**
 * Wraps a repository to report every success and failure to the storage status, as `source`.
 * A failure is rethrown, so callers never treat it as done.
 *
 * Reports arrive in the order of the actions only because localStorage is synchronous. With a backend, an older
 * reply could clear a newer failure; that needs sequence numbers.
 */
export class ReportingRepository<
  T extends BaseRecord,
> implements Repository<T> {
  private readonly inner: Repository<T>
  private readonly status: StorageStatus
  private readonly source: string

  constructor(inner: Repository<T>, status: StorageStatus, source: string) {
    this.inner = inner
    this.status = status
    this.source = source
  }

  all(): Promise<T[]> {
    return this.report('read', () => this.inner.all())
  }

  get(id: string): Promise<T | undefined> {
    return this.report('read', () => this.inner.get(id))
  }

  save(record: T): Promise<void> {
    return this.report('save', () => this.inner.save(record))
  }

  private async report<R>(
    action: StorageAction,
    call: () => Promise<R>,
  ): Promise<R> {
    let result: R
    try {
      result = await call()
    } catch (error) {
      this.status.fail(problemOf(action, error), this.source)
      markReported(error)
      throw error
    }
    this.status.succeed(action, this.source)
    return result
  }
}
