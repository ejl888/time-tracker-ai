import { systemClock } from './domain/clock.ts'
import { createContractService } from './domain/contracts.ts'
import { createEntryService } from './domain/entries.ts'
import { createLabelService } from './domain/labels.ts'
import type { BaseRecord } from './domain/records.ts'
import type { Repository } from './domain/repository.ts'
import { browserStorage } from './storage/browserStorage.ts'
import { LocalStorageRepository } from './storage/localStorageRepository.ts'
import { ReportingRepository } from './storage/reportingRepository.ts'
import { createStorageStatus } from './storage/storageStatus.ts'
import type { StorageStatus } from './storage/storageStatus.ts'
import { createBackendClient } from './sync/backend.ts'
import type { Kind, RecordOfKind, Repositories } from './sync/kinds.ts'
import { createSync } from './sync/sync.ts'
import type { Sync } from './sync/sync.ts'
import { SyncingRepository } from './sync/syncingRepository.ts'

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

/** The local repository of each kind, on its localStorage key. */
function storedRepositories(status: StorageStatus): Repositories {
  return {
    label: stored('timetracker.labels', status),
    entry: stored('timetracker.entries', status),
    contract: stored('timetracker.contracts', status),
    expectedHours: stored('timetracker.expectedHours', status),
  }
}

/** The local repository of the kind, wrapped so its saves sync. */
function syncing<K extends Kind>(
  repositories: Repositories,
  kind: K,
  sync: Sync,
): SyncingRepository<RecordOfKind[K]> {
  return new SyncingRepository(repositories[kind], kind, sync)
}

/**
 * The app's services on their storage, with the status they report to and the sync with the backend; the one place
 * to swap repositories.
 */
export function createServices() {
  const storageStatus = createStorageStatus()
  const local = storedRepositories(storageStatus)
  // The sync writes fetched records to the local repositories, so they are not sent back.
  const sync = createSync({
    backend: createBackendClient(),
    storage: browserStorage,
    repositories: local,
  })
  const entries = syncing(local, 'entry', sync)
  return {
    labels: createLabelService(
      syncing(local, 'label', sync),
      entries,
      systemClock,
    ),
    entries: createEntryService(entries, systemClock),
    contracts: createContractService(
      syncing(local, 'contract', sync),
      syncing(local, 'expectedHours', sync),
      systemClock,
    ),
    storageStatus,
    sync,
  }
}

export type Services = ReturnType<typeof createServices>
