import { Temporal } from 'temporal-polyfill'
import { fixedClock } from '../../src/domain/clock.ts'
import type { Clock } from '../../src/domain/clock.ts'
import { createContractService } from '../../src/domain/contracts.ts'
import type { ContractService } from '../../src/domain/contracts.ts'
import { createEntryService } from '../../src/domain/entries.ts'
import type { EntryService } from '../../src/domain/entries.ts'
import { createLabelService } from '../../src/domain/labels.ts'
import type { LabelService } from '../../src/domain/labels.ts'
import type {
  Contract,
  Entry,
  ExpectedHours,
  Label,
} from '../../src/domain/records.ts'
import { InMemoryRepository } from '../../src/domain/repository.ts'
import type { Repositories } from '../../src/sync/kinds.ts'
import { createSync } from '../../src/sync/sync.ts'
import type { Sync } from '../../src/sync/sync.ts'
import { SyncingRepository } from '../../src/sync/syncingRepository.ts'
import { FakeBackend } from './fakeBackend.ts'
import { memoryStorage } from './memoryStorage.ts'

export type DeviceName = 'laptop' | 'phone'

/** "Now" on the devices: Monday 30 November 2026, 12:00 in Amsterdam, so entries on that day can be added. */
const NOW = Temporal.ZonedDateTime.from(
  '2026-11-30T12:00:00[Europe/Amsterdam]',
).toInstant()

/**
 * A device running the web app: its own records and localStorage, the real services on syncing repositories, and
 * the real sync engine against the shared backend.
 */
export class Device {
  readonly name: DeviceName
  /** The device's local records, under the syncing repositories; the engine applies fetched records here. */
  readonly repositories: Repositories = {
    label: new InMemoryRepository<Label>(),
    entry: new InMemoryRepository<Entry>(),
    contract: new InMemoryRepository<Contract>(),
    expectedHours: new InMemoryRepository<ExpectedHours>(),
  }
  /** The device's localStorage, for the sync queue and sequence. */
  readonly storage = memoryStorage()
  readonly clock: Clock = fixedClock(NOW)
  readonly sync: Sync
  readonly labelService: LabelService
  readonly entryService: EntryService
  readonly contractService: ContractService

  constructor(name: DeviceName, backend: FakeBackend) {
    this.name = name
    this.sync = createSync({
      backend,
      storage: this.storage,
      repositories: this.repositories,
    })
    const { label, entry, contract, expectedHours } = this.repositories
    // One syncing entries repository, shared by both services, as in services.ts.
    const entries = new SyncingRepository(entry, 'entry', this.sync)
    this.labelService = createLabelService(
      new SyncingRepository(label, 'label', this.sync),
      entries,
      this.clock,
    )
    this.entryService = createEntryService(entries, this.clock)
    this.contractService = createContractService(
      new SyncingRepository(contract, 'contract', this.sync),
      new SyncingRepository(expectedHours, 'expectedHours', this.sync),
      this.clock,
    )
  }

  /** The label with this name that is not deleted, if any. */
  async findLabel(name: string): Promise<Label | undefined> {
    const labels = await this.labelService.list()
    return labels.find((label) => label.name === name)
  }

  toString(): string {
    return this.name
  }
}

/** The laptop and the phone of a sync scenario, and the backend they share. */
export class Devices {
  readonly backend = new FakeBackend()
  readonly laptop = new Device('laptop', this.backend)
  readonly phone = new Device('phone', this.backend)

  named(name: DeviceName): Device {
    return name === 'laptop' ? this.laptop : this.phone
  }

  all(): Device[] {
    return [this.laptop, this.phone]
  }

  /**
   * Does something on the device and waits until its sync is done. When a change reached the backend, every other
   * device syncs: this stands in for the backend's "changed" event until it exists (PR 5), like in the backend's
   * own steps.
   */
  async on<R>(device: Device, action: () => Promise<R>): Promise<R> {
    const before = this.backend.sequence
    const result = await action()
    await device.sync.idle()
    if (this.backend.sequence > before) {
      for (const other of this.all()) {
        if (other !== device) await other.sync.syncNow()
      }
    }
    return result
  }
}
