import type { BaseRecord } from '../domain/records.ts'
import type { Repository } from '../domain/repository.ts'
import type { Kind } from './kinds.ts'
import type { Sync } from './sync.ts'

/**
 * Wraps a local repository so every save is also synced: stored locally first, then handed to the sync, which
 * sends it. Reads come from the local records.
 */
export class SyncingRepository<T extends BaseRecord> implements Repository<T> {
  private readonly inner: Repository<T>
  private readonly kind: Kind
  private readonly sync: Pick<Sync, 'changed'>

  constructor(inner: Repository<T>, kind: Kind, sync: Pick<Sync, 'changed'>) {
    this.inner = inner
    this.kind = kind
    this.sync = sync
  }

  all(): Promise<T[]> {
    return this.inner.all()
  }

  get(id: string): Promise<T | undefined> {
    return this.inner.get(id)
  }

  async save(record: T): Promise<void> {
    await this.inner.save(record)
    this.sync.changed(this.kind, record)
  }
}
