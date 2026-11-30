import { systemClock } from './domain/clock.ts'
import { createContractService } from './domain/contracts.ts'
import { createEntryService } from './domain/entries.ts'
import { createLabelService } from './domain/labels.ts'
import type { Repository } from './domain/repository.ts'
import { browserStorage } from './storage/browserStorage.ts'
import { LocalStorageRepository } from './storage/localStorageRepository.ts'
import { ReportingRepository } from './storage/reportingRepository.ts'
import { createStorageStatus } from './storage/storageStatus.ts'
import type { StorageStatus } from './storage/storageStatus.ts'
import { createBackendClient } from './sync/backend.ts'
import { browserConnection } from './sync/connection.ts'
import type { Kind, RecordOfKind, Repositories } from './sync/kinds.ts'
import { createSync } from './sync/sync.ts'
import type { Sync } from './sync/sync.ts'
import { SyncingRepository } from './sync/syncingRepository.ts'

/** The localStorage key of each kind's records. */
const KEYS: Record<Kind, string> = {
  label: 'timetracker.labels',
  entry: 'timetracker.entries',
  contract: 'timetracker.contracts',
  expectedHours: 'timetracker.expectedHours',
}

/** The repository of the kind on its localStorage key, reporting to the status. */
function reporting<K extends Kind>(
  kind: K,
  status: StorageStatus,
  inner: Repository<RecordOfKind[K]> = new LocalStorageRepository(KEYS[kind]),
): Repository<RecordOfKind[K]> {
  return new ReportingRepository(inner, status, KEYS[kind])
}

/** The local repository of each kind, reporting to the status; the sync writes fetched records to these. */
function storedRepositories(status: StorageStatus): Repositories {
  return {
    label: reporting('label', status),
    entry: reporting('entry', status),
    contract: reporting('contract', status),
    expectedHours: reporting('expectedHours', status),
  }
}

/**
 * The repository of the kind for the services: a save is stored locally and queued for the sync, and the report
 * covers both, so a queue that doesn't fit in localStorage shows as a failed save like any other.
 */
function syncing<K extends Kind>(
  kind: K,
  status: StorageStatus,
  sync: Sync,
): Repository<RecordOfKind[K]> {
  const local = new LocalStorageRepository<RecordOfKind[K]>(KEYS[kind])
  return reporting(kind, status, new SyncingRepository(local, kind, sync))
}

/**
 * The app's services on their storage, with the status they report to and the sync with the backend; the one place
 * to swap repositories.
 */
export function createServices() {
  const storageStatus = createStorageStatus()
  // The sync writes fetched records to the local repositories, so they are not sent back.
  const sync = createSync({
    backend: createBackendClient(),
    storage: browserStorage,
    repositories: storedRepositories(storageStatus),
    connection: browserConnection(window),
    storageStatus,
  })
  const entries = syncing('entry', storageStatus, sync)
  return {
    labels: createLabelService(
      syncing('label', storageStatus, sync),
      entries,
      systemClock,
    ),
    entries: createEntryService(entries, systemClock),
    contracts: createContractService(
      syncing('contract', storageStatus, sync),
      syncing('expectedHours', storageStatus, sync),
      systemClock,
    ),
    storageStatus,
    sync,
  }
}

export type Services = ReturnType<typeof createServices>
