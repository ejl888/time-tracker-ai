import { beforeEach, expect, test, vi } from 'vitest'
import type {
  Contract,
  Entry,
  ExpectedHours,
  Label,
} from '../domain/records.ts'
import { InMemoryRepository } from '../domain/repository.ts'
import { BackendError } from './backend.ts'
import type { BackendClient, ChangesPage } from './backend.ts'
import { SEQUENCE_KEY, createSync } from './sync.ts'
import type { Connection, Timers } from './sync.ts'

const SUPPORT: Label = {
  id: '0b6f5a1e-1111-4e5f-9a6b-0c1d2e3f4a5b',
  createdAt: '2026-11-18T08:00:00.000Z',
  updatedAt: '2026-11-18T08:00:00.000Z',
  deleted: false,
  name: 'Support',
  billable: true,
}

const HELPDESK: Label = {
  ...SUPPORT,
  id: '0b6f5a1e-2222-4e5f-9a6b-0c1d2e3f4a5b',
  name: 'Helpdesk',
}

const SERVICE_DESK: Label = {
  ...SUPPORT,
  id: '0b6f5a1e-3333-4e5f-9a6b-0c1d2e3f4a5b',
  name: 'Service desk',
}

function emptyPage(since: number): ChangesPage {
  return {
    labels: [],
    entries: [],
    contracts: [],
    expectedHours: [],
    sequence: since,
    more: false,
  }
}

/**
 * A backend that answers with no changes while reachable and fails as unreachable otherwise. While `held`, every
 * request waits until `release` is called, so the status can be read while a cycle runs.
 */
function stubBackend() {
  const state = {
    reachable: true,
    /** The ids of the records the backend refuses with a 400. */
    refusing: new Set<string>(),
  }
  let held: Promise<void> = Promise.resolve()
  let release = () => {}
  async function reach(): Promise<void> {
    await held
    if (!state.reachable) {
      throw new BackendError('unreachable', new TypeError('Failed to fetch'))
    }
  }
  const backend: BackendClient = {
    async put(_kind, record) {
      await reach()
      if (state.refusing.has(record.id)) {
        throw new BackendError('refused', {
          status: 400,
          title: 'Bad Request',
          detail: 'name: must not be blank',
        })
      }
    },
    async changes(since) {
      await reach()
      return emptyPage(since)
    },
  }
  return {
    backend,
    state,
    /** Makes the requests wait until `release`. */
    hold() {
      held = new Promise((resolve) => {
        release = resolve
      })
    },
    release() {
      release()
      held = Promise.resolve()
    },
  }
}

/** A connection the test switches between online and offline, telling its listeners like the browser does. */
function fakeConnection() {
  let online = true
  const listeners = new Set<() => void>()
  const connection: Connection = {
    online: () => online,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
  return {
    connection,
    set(value: boolean) {
      online = value
      listeners.forEach((listener) => listener())
    },
  }
}

/** Timers that never fire: a retry after an unreachable backend waits forever. */
const stillTimers: Timers = {
  setTimeout: () => 0,
  clearTimeout: () => {},
}

/** The engine on a stub backend and a fake connection, with a sequence stored, so no first sync queues anything. */
function setUp() {
  localStorage.setItem(SEQUENCE_KEY, '0')
  const stub = stubBackend()
  const network = fakeConnection()
  const sync = createSync({
    backend: stub.backend,
    storage: localStorage,
    repositories: {
      label: new InMemoryRepository<Label>(),
      entry: new InMemoryRepository<Entry>(),
      contract: new InMemoryRepository<Contract>(),
      expectedHours: new InMemoryRepository<ExpectedHours>(),
    },
    timers: stillTimers,
    connection: network.connection,
  })
  const listener = vi.fn()
  sync.subscribe(listener)
  return { ...stub, network, sync, listener }
}

/** Lets the engine run until it waits for the backend. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

beforeEach(() => {
  localStorage.clear()
})

test('before the first cycle has finished, the status is syncing', () => {
  const { sync } = setUp()

  expect(sync.status()).toEqual({ state: 'syncing', waiting: 0, refused: 0 })
})

test('a cycle that runs shows as syncing, and as synced once it succeeds; the listeners are told both', async () => {
  const { sync, listener, hold, release } = setUp()
  await sync.syncNow()
  expect(sync.status()).toEqual({ state: 'synced', waiting: 0, refused: 0 })

  hold()
  listener.mockClear()
  const cycle = sync.syncNow()
  await settle()
  expect(sync.status()).toEqual({ state: 'syncing', waiting: 0, refused: 0 })
  expect(listener).toHaveBeenCalled()

  listener.mockClear()
  release()
  await cycle
  expect(sync.status()).toEqual({ state: 'synced', waiting: 0, refused: 0 })
  expect(listener).toHaveBeenCalled()
})

test('a cycle that cannot reach the backend shows as unreachable, with the changes waiting', async () => {
  const { sync, state } = setUp()
  state.reachable = false

  sync.changed('label', SUPPORT)
  sync.changed('label', HELPDESK)
  sync.changed('label', SERVICE_DESK)
  // A newer change of the same record replaces the older one in the queue.
  const renamed: Label = { ...SUPPORT, name: 'Support 2' }
  sync.changed('label', renamed)
  await sync.idle()

  expect(sync.status()).toEqual({
    state: 'unreachable',
    waiting: 3,
    refused: 0,
  })
})

test('a change made while the backend cannot be reached tells the listeners and adds to the number waiting', async () => {
  const { sync, state, listener } = setUp()
  state.reachable = false
  sync.changed('label', SUPPORT)
  await sync.idle()
  expect(sync.status().waiting).toBe(1)

  listener.mockClear()
  sync.changed('label', HELPDESK)

  expect(sync.status().waiting).toBe(2)
  expect(listener).toHaveBeenCalled()
  await sync.idle()
  expect(sync.status()).toEqual({
    state: 'unreachable',
    waiting: 2,
    refused: 0,
  })
})

test('the number waiting goes down as the changes are sent, and the status is synced once all are sent', async () => {
  const { sync, state, listener } = setUp()
  state.reachable = false
  sync.changed('label', SUPPORT)
  sync.changed('label', HELPDESK)
  await sync.idle()

  state.reachable = true
  listener.mockClear()
  await sync.syncNow()

  expect(sync.status()).toEqual({ state: 'synced', waiting: 0, refused: 0 })
  expect(listener).toHaveBeenCalled()
})

test('going offline shows as offline with the changes waiting and tells the listeners', async () => {
  const { sync, state, network, listener } = setUp()
  state.reachable = false
  sync.changed('label', SUPPORT)
  sync.changed('label', HELPDESK)
  sync.changed('label', SERVICE_DESK)
  await sync.idle()

  listener.mockClear()
  network.set(false)

  expect(sync.status()).toEqual({ state: 'offline', waiting: 3, refused: 0 })
  expect(listener).toHaveBeenCalled()
})

test('offline shows even while a cycle runs', async () => {
  const { sync, network, hold, release } = setUp()
  network.set(false)

  hold()
  const cycle = sync.syncNow()
  await settle()
  expect(sync.status().state).toBe('offline')

  release()
  await cycle
  expect(sync.status().state).toBe('offline')
})

test('coming back online tells the listeners and no longer shows as offline', async () => {
  const { sync, state, network, listener } = setUp()
  state.reachable = false
  sync.changed('label', SUPPORT)
  await sync.idle()
  network.set(false)

  listener.mockClear()
  network.set(true)

  expect(sync.status()).toEqual({
    state: 'unreachable',
    waiting: 1,
    refused: 0,
  })
  expect(listener).toHaveBeenCalled()
})

test('a browser that is offline from the start shows as offline', () => {
  localStorage.setItem(SEQUENCE_KEY, '0')
  const network = fakeConnection()
  network.set(false)
  const sync = createSync({
    backend: stubBackend().backend,
    storage: localStorage,
    repositories: {
      label: new InMemoryRepository<Label>(),
      entry: new InMemoryRepository<Entry>(),
      contract: new InMemoryRepository<Contract>(),
      expectedHours: new InMemoryRepository<ExpectedHours>(),
    },
    timers: stillTimers,
    connection: network.connection,
  })

  expect(sync.status()).toEqual({ state: 'offline', waiting: 0, refused: 0 })
})

test('the status counts the refused changes until they are dismissed, and tells the listeners', async () => {
  const { sync, state, listener } = setUp()
  state.refusing.add(SUPPORT.id)
  state.refusing.add(HELPDESK.id)

  sync.changed('label', SUPPORT)
  sync.changed('label', HELPDESK)
  await sync.idle()
  expect(sync.status()).toEqual({ state: 'synced', waiting: 0, refused: 2 })

  listener.mockClear()
  sync.dismissRefused()

  expect(sync.status()).toEqual({ state: 'synced', waiting: 0, refused: 0 })
  expect(listener).toHaveBeenCalled()
})

test('the status is the same object while nothing changes, and a new one after a change', async () => {
  const { sync, state } = setUp()
  await sync.syncNow()
  const before = sync.status()
  expect(sync.status()).toBe(before)

  state.reachable = false
  sync.changed('label', SUPPORT)
  await sync.idle()

  expect(sync.status()).not.toBe(before)
  expect(sync.status()).toBe(sync.status())
})

test('a listener that unsubscribed is not told about status changes', async () => {
  const { sync, network } = setUp()
  const listener = vi.fn()
  const unsubscribe = sync.subscribe(listener)
  unsubscribe()

  await sync.syncNow()
  network.set(false)

  expect(listener).not.toHaveBeenCalled()
})
