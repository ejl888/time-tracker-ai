import { systemClock } from './domain/clock.ts'
import { createContractService } from './domain/contracts.ts'
import { createEntryService } from './domain/entries.ts'
import { createLabelService } from './domain/labels.ts'
import type {
  BaseRecord,
  Contract,
  Entry,
  ExpectedHours,
  Label,
} from './domain/records.ts'
import type { Repository } from './domain/repository.ts'
import { LocalStorageRepository } from './storage/localStorageRepository.ts'
import { ReportingRepository } from './storage/reportingRepository.ts'
import { createStorageStatus } from './storage/storageStatus.ts'
import type { StorageStatus } from './storage/storageStatus.ts'

/** The repository on a localStorage key, reporting to the status. */
function stored<T extends BaseRecord>(
  key: string,
  status: StorageStatus,
): Repository<T> {
  return new ReportingRepository(
    new LocalStorageRepository<T>(key),
    status,
    key,
  )
}

/**
 * The app's services on their storage, with the status they report to; the one place to swap repositories.
 */
export function createServices() {
  const storageStatus = createStorageStatus()
  const entries = stored<Entry>('timetracker.entries', storageStatus)
  return {
    labels: createLabelService(
      stored<Label>('timetracker.labels', storageStatus),
      entries,
      systemClock,
    ),
    entries: createEntryService(entries, systemClock),
    contracts: createContractService(
      stored<Contract>('timetracker.contracts', storageStatus),
      stored<ExpectedHours>('timetracker.expectedHours', storageStatus),
      systemClock,
    ),
    storageStatus,
  }
}

export type Services = ReturnType<typeof createServices>
