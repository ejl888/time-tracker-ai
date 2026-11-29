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
import type { BaseRecord } from '../../src/domain/records.ts'
import { InMemoryRepository } from '../../src/domain/repository.ts'
import { BackendError } from '../../src/sync/backend.ts'
import type { BackendClient, ChangesPage } from '../../src/sync/backend.ts'
import type { Kind, Repositories } from '../../src/sync/kinds.ts'
import { createSync } from '../../src/sync/sync.ts'
import type { Sync, Timers } from '../../src/sync/sync.ts'
import { SyncingRepository } from '../../src/sync/syncingRepository.ts'
import { FakeBackend } from './fakeBackend.ts'
import { memoryStorage } from './memoryStorage.ts'

export type DeviceName = 'laptop' | 'phone'

/** "Now" on the devices: Monday 30 November 2026, 12:00 in Amsterdam, so entries on that day can be added. */
const NOW = Temporal.ZonedDateTime.from(
  '2026-11-30T12:00:00[Europe/Amsterdam]',
).toInstant()

/**
 * The device's way to the backend. Offline, every request fails as unreachable, the way the app sees it when the
 * network is gone or the backend is down.
 */
class Connection implements BackendClient {
  online = true
  private readonly backend: BackendClient

  constructor(backend: BackendClient) {
    this.backend = backend
  }

  async put(kind: Kind, record: BaseRecord): Promise<void> {
    this.reach()
    await this.backend.put(kind, record)
  }

  async changes(since: number): Promise<ChangesPage> {
    this.reach()
    return this.backend.changes(since)
  }

  private reach(): void {
    if (!this.online) {
      throw new BackendError('unreachable', new TypeError('Failed to fetch'))
    }
  }
}

/** Retries never fire on their own in the specs: the steps say when a device syncs. */
const NO_RETRY: Timers = {
  setTimeout: () => undefined,
  clearTimeout: () => {},
}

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
  private readonly connection: Connection
  /** Whether the app runs on the device; a closed app does nothing until it is opened again. */
  appOpen = true
  /**
   * Whether the device uses the backend. Before that it runs the app as it was before sync: the services straight
   * on its local records, so nothing is queued and no sequence number is stored.
   */
  connected: boolean
  sync!: Sync
  labelService!: LabelService
  entryService!: EntryService
  contractService!: ContractService

  constructor(name: DeviceName, backend: FakeBackend, connected = true) {
    this.name = name
    this.connection = new Connection(backend)
    this.connected = connected
    if (connected) this.start()
    else this.startLocal()
  }

  /** The device starts using the backend: the app with sync on the same records and localStorage, and a sync. */
  async connect(): Promise<void> {
    this.start()
    this.connected = true
    await this.sync.syncNow()
  }

  get online(): boolean {
    return this.connection.online
  }

  /** The network is gone: the backend can't be reached. */
  goOffline(): void {
    this.connection.online = false
  }

  /** The network is back; the app's `online` trigger syncs, like the browser's `online` event. */
  async goOnline(): Promise<void> {
    this.connection.online = true
    await this.sync.syncNow()
  }

  /** The app is closed: its sync and services are gone; its records and localStorage stay. */
  closeApp(): void {
    this.appOpen = false
  }

  /** The app opens: new services and sync on the same records and localStorage, and a sync at start, like App. */
  async openApp(): Promise<void> {
    this.start()
    this.appOpen = true
    await this.sync.syncNow()
  }

  /** Whether the stand-in for the "changed" event reaches the device: online and the app open. */
  receivesChangedEvents(): boolean {
    return this.connected && this.online && this.appOpen
  }

  /** Sets up the sync and the services the way services.ts does when the app starts. */
  private start(): void {
    this.sync = createSync({
      backend: this.connection,
      storage: this.storage,
      repositories: this.repositories,
      timers: NO_RETRY,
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

  /** Sets up the services the way the app did before sync: straight on the local records, without a sync. */
  private startLocal(): void {
    const { label, entry, contract, expectedHours } = this.repositories
    this.labelService = createLabelService(label, entry, this.clock)
    this.entryService = createEntryService(entry, this.clock)
    this.contractService = createContractService(
      contract,
      expectedHours,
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
  readonly laptop: Device
  readonly phone: Device

  /** The devices start out using the backend, unless `connected` leaves them out. */
  constructor(connected: DeviceName[] = ['laptop', 'phone']) {
    this.laptop = new Device(
      'laptop',
      this.backend,
      connected.includes('laptop'),
    )
    this.phone = new Device('phone', this.backend, connected.includes('phone'))
  }

  named(name: DeviceName): Device {
    return name === 'laptop' ? this.laptop : this.phone
  }

  all(): Device[] {
    return [this.laptop, this.phone]
  }

  /**
   * Does something on the device and waits until its sync is done. When a change reached the backend, every other
   * device that is online with the app open syncs: this stands in for the backend's "changed" event until it exists
   * (PR 5), like in the backend's own steps.
   */
  async on<R>(device: Device, action: () => Promise<R>): Promise<R> {
    const before = this.backend.sequence
    const result = await action()
    if (device.connected) await device.sync.idle()
    if (this.backend.sequence > before) {
      for (const other of this.all()) {
        if (other !== device && other.receivesChangedEvents()) {
          await other.sync.syncNow()
        }
      }
    }
    return result
  }
}
