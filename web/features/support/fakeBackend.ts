import type { BaseRecord } from '../../src/domain/records.ts'
import type { BackendClient, ChangesPage } from '../../src/sync/backend.ts'
import type { Kind } from '../../src/sync/kinds.ts'

/** A record as the backend keeps it: its kind and the sequence number of its last change. */
interface Stored {
  kind: Kind
  record: BaseRecord
  sequence: number
}

/** The field of a page of changes that holds each kind. */
const PAGE_FIELDS = {
  label: 'labels',
  entry: 'entries',
  contract: 'contracts',
  expectedHours: 'expectedHours',
} as const satisfies Record<Kind, keyof ChangesPage>

/** A copy as it goes over the wire, so devices never share objects with the backend or each other. */
function overTheWire<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/**
 * The backend's sync API in memory, with its rules (docs/data-model.md → Sync API): every put gets the next sequence
 * number and replaces the record with that id, so the change that arrives last wins; `changes(since)` gives the
 * records changed after `since`, each once in its latest state, oldest change first, in pages.
 *
 * This is the one place the web app's specs copy backend behaviour; the backend's own Cucumber run checks the real one.
 */
export class FakeBackend implements BackendClient {
  /** The highest sequence number given out; 0 before the first change. */
  sequence = 0
  private readonly pageSize: number
  private readonly records = new Map<string, Stored>()

  /** A small page size, so catching up takes more than one page. */
  constructor(pageSize = 2) {
    this.pageSize = pageSize
  }

  async put(kind: Kind, record: BaseRecord): Promise<void> {
    this.sequence++
    this.records.set(`${kind}/${record.id}`, {
      kind,
      record: overTheWire(record),
      sequence: this.sequence,
    })
  }

  async changes(since: number): Promise<ChangesPage> {
    const changed = [...this.records.values()]
      .filter((stored) => stored.sequence > since)
      .sort((a, b) => a.sequence - b.sequence)
    const page = changed.slice(0, this.pageSize)
    const result: ChangesPage = {
      labels: [],
      entries: [],
      contracts: [],
      expectedHours: [],
      sequence: page.at(-1)?.sequence ?? since,
      more: changed.length > page.length,
    }
    for (const { kind, record } of page) {
      ;(result[PAGE_FIELDS[kind]] as BaseRecord[]).push(overTheWire(record))
    }
    return result
  }
}
