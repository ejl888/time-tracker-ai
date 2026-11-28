import type { BaseRecord } from '../domain/records.ts'
import type { Repository } from '../domain/repository.ts'

const SCHEMA_VERSION_KEY = 'timetracker.schemaVersion'
const SCHEMA_VERSION = '1'

/**
 * Keeps the records of one type as a JSON array under one localStorage key. It reaches localStorage only when
 * used, so a blocked storage fails the action instead of the app's startup.
 */
export class LocalStorageRepository<
  T extends BaseRecord,
> implements Repository<T> {
  private readonly key: string
  private readonly givenStorage: Storage | undefined

  constructor(key: string, storage?: Storage) {
    this.key = key
    this.givenStorage = storage
  }

  private get storage(): Storage {
    return this.givenStorage ?? localStorage
  }

  async all(): Promise<T[]> {
    return this.read()
  }

  async get(id: string): Promise<T | undefined> {
    return this.read().find((record) => record.id === id)
  }

  async save(record: T): Promise<void> {
    const records = this.read()
    const index = records.findIndex((stored) => stored.id === record.id)
    if (index === -1) records.push(record)
    else records[index] = record
    // The version goes first, so a failing write of it leaves the records as they were.
    this.storage.setItem(SCHEMA_VERSION_KEY, SCHEMA_VERSION)
    this.storage.setItem(this.key, JSON.stringify(records))
  }

  /** The stored records; throws a SyntaxError when the stored JSON is damaged or not an array. */
  private read(): T[] {
    const json = this.storage.getItem(this.key)
    if (json === null) return []
    const records: unknown = JSON.parse(json)
    if (!Array.isArray(records)) {
      throw new SyntaxError(`Stored ${this.key} is not an array`)
    }
    return records as T[]
  }
}
