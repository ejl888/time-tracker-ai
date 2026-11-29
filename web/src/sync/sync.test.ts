import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type {
  BaseRecord,
  Contract,
  Entry,
  ExpectedHours,
  Label,
} from '../domain/records.ts'
import { InMemoryRepository } from '../domain/repository.ts'
import { BackendError } from './backend.ts'
import type { BackendClient, ChangesPage } from './backend.ts'
import type { Kind, Repositories } from './kinds.ts'
import { QUEUE_KEY } from './queue.ts'
import { SEQUENCE_KEY, createSync } from './sync.ts'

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

/** Monday 30 November 2026, 09:00–12:30 in Amsterdam. */
const ENTRY: Entry = {
  id: '0b6f5a1e-3333-4e5f-9a6b-0c1d2e3f4a5b',
  createdAt: '2026-11-30T12:00:00.000Z',
  updatedAt: '2026-11-30T12:00:00.000Z',
  deleted: false,
  start: '2026-11-30T08:00:00.000Z',
  end: '2026-11-30T11:30:00.000Z',
  timeZone: 'Europe/Amsterdam',
  description: 'Fixed the login page',
  labelId: SUPPORT.id,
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
 * A backend that answers with no changes while reachable and fails as unreachable otherwise. `attempts` holds the
 * time of every request, so the moments a cycle started can be read from it.
 */
function stubBackend() {
  const state = { reachable: true }
  const attempts: number[] = []
  const sent: { kind: Kind; record: BaseRecord }[] = []
  function reach(): void {
    attempts.push(Date.now())
    if (!state.reachable) {
      throw new BackendError('unreachable', new TypeError('Failed to fetch'))
    }
  }
  const backend: BackendClient = {
    async put(kind, record) {
      reach()
      sent.push({ kind, record })
    },
    async changes(since) {
      reach()
      return emptyPage(since)
    },
  }
  return { backend, state, attempts, sent }
}

function repositories(): Repositories {
  return {
    label: new InMemoryRepository<Label>(),
    entry: new InMemoryRepository<Entry>(),
    contract: new InMemoryRepository<Contract>(),
    expectedHours: new InMemoryRepository<ExpectedHours>(),
  }
}

/** The engine on a stub backend, with the global timers, which Vitest fakes here. */
function setUp() {
  const stub = stubBackend()
  const sync = createSync({
    backend: stub.backend,
    storage: localStorage,
    repositories: repositories(),
  })
  return { ...stub, sync }
}

const START = Date.UTC(2026, 10, 30, 11)

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
  vi.setSystemTime(START)
})

afterEach(() => {
  vi.useRealTimers()
})

/** The times of the requests, in ms after START. */
function times(attempts: number[]): number[] {
  return attempts.map((at) => at - START)
}

test('a cycle that cannot reach the backend is retried after 5 s', async () => {
  const { sync, state, attempts } = setUp()
  state.reachable = false

  await sync.syncNow()
  await vi.advanceTimersByTimeAsync(4999)
  expect(times(attempts)).toEqual([0])

  await vi.advanceTimersByTimeAsync(1)
  expect(times(attempts)).toEqual([0, 5000])
})

test('the wait before a retry doubles, up to 60 s', async () => {
  const { sync, state, attempts } = setUp()
  state.reachable = false

  await sync.syncNow()
  await vi.advanceTimersByTimeAsync(300_000)

  // Waits of 5, 10, 20, 40, 60, 60 and 60 s.
  expect(times(attempts)).toEqual([
    0, 5000, 15_000, 35_000, 75_000, 135_000, 195_000, 255_000,
  ])
})

test('the retries stop once a cycle succeeds', async () => {
  const { sync, state, attempts } = setUp()
  state.reachable = false

  await sync.syncNow()
  await vi.advanceTimersByTimeAsync(5000)
  state.reachable = true
  await vi.advanceTimersByTimeAsync(10_000)
  expect(times(attempts)).toEqual([0, 5000, 15_000])

  await vi.advanceTimersByTimeAsync(600_000)
  expect(times(attempts)).toEqual([0, 5000, 15_000])
})

test('a retry that waits stops when another cycle succeeds', async () => {
  const { sync, state, attempts } = setUp()
  state.reachable = false
  await sync.syncNow()

  await vi.advanceTimersByTimeAsync(2000)
  state.reachable = true
  await sync.syncNow()
  await vi.advanceTimersByTimeAsync(600_000)

  expect(times(attempts)).toEqual([0, 2000])
})

test('after a successful cycle the wait starts at 5 s again', async () => {
  const { sync, state, attempts } = setUp()
  state.reachable = false
  await sync.syncNow()
  await vi.advanceTimersByTimeAsync(15_000)
  state.reachable = true
  await vi.advanceTimersByTimeAsync(20_000)
  expect(times(attempts)).toEqual([0, 5000, 15_000, 35_000])

  state.reachable = false
  await vi.advanceTimersByTimeAsync(1000)
  await sync.syncNow()
  await vi.advanceTimersByTimeAsync(5000)

  expect(times(attempts)).toEqual([0, 5000, 15_000, 35_000, 36_000, 41_000])
})

test('a cycle that succeeds schedules no retry', async () => {
  const { sync, attempts } = setUp()

  await sync.syncNow()
  await vi.advanceTimersByTimeAsync(600_000)

  expect(times(attempts)).toEqual([0])
})

test('the sync is idle while a retry waits', async () => {
  const { sync, state } = setUp()
  state.reachable = false
  await sync.syncNow()

  // With the timers faked, this would never resolve if idle waited for the retry.
  await expect(sync.idle()).resolves.toBeUndefined()
})

test('changes queued while offline are sent in order by the retry once the backend can be reached', async () => {
  const { sync, state, sent } = setUp()
  state.reachable = false

  sync.changed('label', SUPPORT)
  sync.changed('label', HELPDESK)
  sync.changed('entry', ENTRY)
  await sync.idle()
  expect(sent).toEqual([])

  state.reachable = true
  await vi.advanceTimersByTimeAsync(60_000)

  expect(sent).toEqual([
    { kind: 'label', record: SUPPORT },
    { kind: 'label', record: HELPDESK },
    { kind: 'entry', record: ENTRY },
  ])
  expect(JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]')).toEqual([])
})

test('changes queued while offline are sent in order on the next cycle once online', async () => {
  const { sync, state, sent } = setUp()
  state.reachable = false

  sync.changed('label', SUPPORT)
  sync.changed('label', HELPDESK)
  sync.changed('entry', ENTRY)
  await sync.idle()

  state.reachable = true
  await sync.syncNow()

  expect(sent).toEqual([
    { kind: 'label', record: SUPPORT },
    { kind: 'label', record: HELPDESK },
    { kind: 'entry', record: ENTRY },
  ])
})

// One cycle at a time.

/** A promise that resolves once `release` is called, to hold a request of the stub backend. */
function gate() {
  let release = () => {}
  const opened = new Promise<void>((resolve) => {
    release = resolve
  })
  return { opened, release }
}

test('one cycle runs at a time: requests while a cycle runs lead to exactly one more cycle after it', async () => {
  const { sync, backend, sent } = setUp()
  localStorage.setItem(SEQUENCE_KEY, '3')
  const held = gate()
  let active = 0
  let mostActive = 0
  const put = backend.put.bind(backend)
  const changes = backend.changes.bind(backend)
  async function track<R>(request: () => Promise<R>): Promise<R> {
    active++
    mostActive = Math.max(mostActive, active)
    try {
      return await request()
    } finally {
      active--
    }
  }
  const putSpy = vi
    .spyOn(backend, 'put')
    .mockImplementation((kind, record) => track(() => put(kind, record)))
  let first = true
  const changesSpy = vi.spyOn(backend, 'changes').mockImplementation((since) =>
    track(async () => {
      if (first) {
        first = false
        await held.opened
      }
      return changes(since)
    }),
  )

  const running = sync.syncNow()
  await vi.advanceTimersByTimeAsync(0)
  expect(changesSpy).toHaveBeenCalledTimes(1)

  void sync.syncNow()
  sync.changed('label', SUPPORT)
  void sync.syncNow()
  sync.changed('label', HELPDESK)
  await vi.advanceTimersByTimeAsync(0)
  expect(putSpy).not.toHaveBeenCalled()

  held.release()
  await running
  await sync.idle()

  expect(changesSpy).toHaveBeenCalledTimes(2)
  expect(mostActive).toBe(1)
  expect(sent).toEqual([
    { kind: 'label', record: SUPPORT },
    { kind: 'label', record: HELPDESK },
  ])
})

test('a change of a record made while an older version of it is sent stays queued and is sent in the next cycle', async () => {
  const { sync, backend, sent } = setUp()
  localStorage.setItem(SEQUENCE_KEY, '3')
  const held = gate()
  const put = backend.put.bind(backend)
  vi.spyOn(backend, 'put').mockImplementationOnce(async (kind, record) => {
    await held.opened
    return put(kind, record)
  })
  const renamed: Label = {
    ...SUPPORT,
    name: 'Customer support',
    updatedAt: '2026-11-30T11:00:00.000Z',
  }

  sync.changed('label', SUPPORT)
  await vi.advanceTimersByTimeAsync(0)
  sync.changed('label', renamed)
  held.release()
  await sync.idle()

  expect(sent).toEqual([
    { kind: 'label', record: SUPPORT },
    { kind: 'label', record: renamed },
  ])
  expect(sent.at(-1)?.record).toEqual(renamed)
  expect(JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]')).toEqual([])
})
