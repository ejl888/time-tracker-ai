import type {
  Contract,
  Entry,
  ExpectedHours,
  Label,
} from '../domain/records.ts'
import type { Repository } from '../domain/repository.ts'

/** The kinds of record that sync. */
export type Kind = 'label' | 'entry' | 'contract' | 'expectedHours'

/** The record type of each kind. */
export interface RecordOfKind {
  label: Label
  entry: Entry
  contract: Contract
  expectedHours: ExpectedHours
}

/** One repository per kind. */
export type Repositories = { [K in Kind]: Repository<RecordOfKind[K]> }
