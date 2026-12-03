import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type {
  BaseRecord,
  Contract,
  Entry,
  ExpectedHours,
  Label,
} from '../domain/records.ts'
import { InMemoryRepository } from '../domain/repository.ts'
import type { Repository } from '../domain/repository.ts'
import { BackendError } from './backend.ts'
import type { BackendClient, ChangesPage } from './backend.ts'
import type { Kind, Repositories } from './kinds.ts'
import { QUEUE_KEY, createSyncQueue } from './queue.ts'
import type { Change } from './queue.ts'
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
  const state = {
    reachable: true,
    /** The records, as JSON, the backend refuses with a 400. */
    refusing: new Set<string>(),
    /** The ids of records whose put can't reach the backend, even while it is reachable. */
    unreachableIds: new Set<string>(),
  }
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
      if (state.unreachableIds.has(record.id)) {
        throw new BackendError('unreachable', new TypeError('Failed to fetch'))
      }
      if (state.refusing.has(JSON.stringify(record))) {
        throw new BackendError('refused', {
          status: 400,
          title: 'Bad Request',
          detail: 'name: must not be blank',
        })
      }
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

/** The engine on a stub backend and the local records, with the global timers, which Vitest fakes here. */
function setUp(local: Repositories = repositories()) {
  const stub = stubBackend()
  const sync = createSync({
    backend: stub.backend,
    storage: localStorage,
    repositories: local,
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

/** An ongoing contract of 36:00 billable a week from Monday 2 November 2026. */
const CONTRACT: Contract = {
  id: '0b6f5a1e-4444-4e5f-9a6b-0c1d2e3f4a5b',
  createdAt: '2026-11-02T08:00:00.000Z',
  updatedAt: '2026-11-02T08:00:00.000Z',
  deleted: false,
  startDate: '2026-11-02',
  endDate: null,
  billingCycle: 'week',
  billableLimit: 2160,
  startingBalance: -90,
}

/** 36:00 expected in the week of Monday 30 November 2026. */
const EXPECTED: ExpectedHours = {
  id: '0b6f5a1e-5555-4e5f-9a6b-0c1d2e3f4a5b',
  createdAt: '2026-11-30T08:00:00.000Z',
  updatedAt: '2026-11-30T08:00:00.000Z',
  deleted: false,
  contractId: CONTRACT.id,
  periodStart: '2026-11-30',
  expected: 2160,
}

/** A label deleted before the first sync. */
const DELETED: Label = {
  ...SUPPORT,
  id: '0b6f5a1e-6666-4e5f-9a6b-0c1d2e3f4a5b',
  name: 'Old project',
  updatedAt: '2026-11-20T08:00:00.000Z',
  deleted: true,
}

/** The records a browser has from before it used the backend, one change each. */
const EXISTING: Change[] = [
  { kind: 'label', record: SUPPORT },
  { kind: 'label', record: DELETED },
  { kind: 'entry', record: ENTRY },
  { kind: 'contract', record: CONTRACT },
  { kind: 'expectedHours', record: EXPECTED },
]

/** Local repositories holding the records, written straight to them, as the app did before it synced. */
async function localRecords(changes: Change[]): Promise<Repositories> {
  const local = repositories()
  for (const { kind, record } of changes) {
    await (local[kind] as Repository<BaseRecord>).save(record)
  }
  return local
}

function queued(): Change[] {
  return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]') as Change[]
}

/** The changes sorted by id, to compare them regardless of order. */
function byId(changes: Change[]): Change[] {
  return [...changes].sort((a, b) => a.record.id.localeCompare(b.record.id))
}

test('the first sync sends every local record of all four kinds once, then fetches from 0', async () => {
  const { sync, sent, backend } = setUp(await localRecords(EXISTING))
  const changes = vi.spyOn(backend, 'changes')

  await sync.syncNow()

  expect(byId(sent)).toEqual(byId(EXISTING))
  expect(changes).toHaveBeenCalledWith(0)
  expect(queued()).toEqual([])
  expect(localStorage.getItem(SEQUENCE_KEY)).not.toBeNull()
})

test('the first sync sends deleted local records too', async () => {
  const { sync, sent } = setUp(
    await localRecords([{ kind: 'label', record: DELETED }]),
  )

  await sync.syncNow()

  expect(sent).toEqual([{ kind: 'label', record: DELETED }])
})

test('after the first sync, a cycle sends only the records that changed', async () => {
  const { sync, sent } = setUp(await localRecords(EXISTING))
  await sync.syncNow()
  sent.length = 0

  await sync.syncNow()
  expect(sent).toEqual([])

  const renamed: Label = {
    ...SUPPORT,
    name: 'Customer support',
    updatedAt: '2026-11-30T11:00:00.000Z',
  }
  sync.changed('label', renamed)
  await sync.idle()
  expect(sent).toEqual([{ kind: 'label', record: renamed }])
})

test('a browser with a sequence number stored does not send its local records again', async () => {
  localStorage.setItem(SEQUENCE_KEY, '7')
  const { sync, sent } = setUp(await localRecords(EXISTING))

  await sync.syncNow()

  expect(sent).toEqual([])
})

test('a first sync that cannot reach the backend keeps every local record queued once, for the next cycle', async () => {
  const { sync, state, sent } = setUp(await localRecords(EXISTING))
  state.reachable = false

  await sync.syncNow()
  expect(byId(queued())).toEqual(byId(EXISTING))

  await sync.syncNow()
  expect(byId(queued())).toEqual(byId(EXISTING))
  expect(localStorage.getItem(SEQUENCE_KEY)).toBeNull()

  state.reachable = true
  await sync.syncNow()

  expect(byId(sent)).toEqual(byId(EXISTING))
  expect(queued()).toEqual([])
})

test('a change made while the first sync waits is sent after the existing records', async () => {
  const local = await localRecords(EXISTING)
  const { sync, state, sent } = setUp(local)
  state.reachable = false
  await sync.syncNow()

  // Saved locally first, then queued, as the syncing repository does.
  await local.label.save(HELPDESK)
  sync.changed('label', HELPDESK)
  await sync.idle()
  await sync.syncNow()

  const added: Change = { kind: 'label', record: HELPDESK }
  expect(queued()).toHaveLength(EXISTING.length + 1)
  expect(queued().at(-1)).toEqual(added)

  state.reachable = true
  await sync.syncNow()

  expect(byId(sent.slice(0, EXISTING.length))).toEqual(byId(EXISTING))
  expect(sent.slice(EXISTING.length)).toEqual([added])
})

/** Makes the stub backend refuse exactly this version of the record. */
function refuse(state: { refusing: Set<string> }, record: BaseRecord): void {
  state.refusing.add(JSON.stringify(record))
}

test('a refused change leaves the queue; the changes after it are sent in order and the cycle fetches', async () => {
  const local = repositories()
  const { sync, state, sent, backend } = setUp(local)
  localStorage.setItem(SEQUENCE_KEY, '3')
  const changes = vi.spyOn(backend, 'changes')
  refuse(state, HELPDESK)
  state.reachable = false
  for (const change of [
    { kind: 'label', record: SUPPORT },
    { kind: 'label', record: HELPDESK },
    { kind: 'entry', record: ENTRY },
  ] as Change[]) {
    await (local[change.kind] as Repository<BaseRecord>).save(change.record)
    sync.changed(change.kind, change.record)
  }
  await sync.idle()

  state.reachable = true
  await sync.syncNow()

  expect(sent).toEqual([
    { kind: 'label', record: SUPPORT },
    { kind: 'entry', record: ENTRY },
  ])
  expect(queued()).toEqual([])
  expect(changes).toHaveBeenCalledWith(3)
  // The refused record stays as it is on the device.
  expect(await local.label.get(HELPDESK.id)).toEqual(HELPDESK)
})

test('the sync counts refused changes and tells its listeners', async () => {
  const { sync, state } = setUp()
  const listener = vi.fn()
  sync.subscribe(listener)
  expect(sync.refused()).toBe(0)
  refuse(state, SUPPORT)
  refuse(state, HELPDESK)

  sync.changed('label', SUPPORT)
  await sync.idle()
  expect(sync.refused()).toBe(1)
  expect(listener).toHaveBeenCalled()

  listener.mockClear()
  sync.changed('label', HELPDESK)
  await sync.idle()
  expect(sync.refused()).toBe(2)
  expect(listener).toHaveBeenCalled()
})

test('dismissing the refused changes sets the count to 0 and tells the listeners', async () => {
  const { sync, state } = setUp()
  refuse(state, SUPPORT)
  sync.changed('label', SUPPORT)
  await sync.idle()
  const listener = vi.fn()
  sync.subscribe(listener)

  sync.dismissRefused()

  expect(sync.refused()).toBe(0)
  expect(listener).toHaveBeenCalled()
})

test('a listener that unsubscribed is not told about refused changes', async () => {
  const { sync, state } = setUp()
  const listener = vi.fn()
  const unsubscribe = sync.subscribe(listener)
  unsubscribe()
  refuse(state, SUPPORT)

  sync.changed('label', SUPPORT)
  await sync.idle()

  expect(sync.refused()).toBe(1)
  expect(listener).not.toHaveBeenCalled()
})

test('a refused change schedules no retry and is not sent again', async () => {
  const { sync, state, attempts } = setUp()
  refuse(state, HELPDESK)

  sync.changed('label', HELPDESK)
  await sync.idle()
  const requests = attempts.length
  await vi.advanceTimersByTimeAsync(600_000)

  expect(attempts).toHaveLength(requests)
  expect(queued()).toEqual([])

  await sync.syncNow()
  expect(sync.refused()).toBe(1)
})

test('a change that cannot reach the backend after a refused one stops the cycle, keeps the rest queued and is retried', async () => {
  const { sync, state, sent, backend } = setUp()
  localStorage.setItem(SEQUENCE_KEY, '3')
  const changes = vi.spyOn(backend, 'changes')
  refuse(state, HELPDESK)
  state.unreachableIds.add(ENTRY.id)
  state.reachable = false
  sync.changed('label', SUPPORT)
  sync.changed('label', HELPDESK)
  sync.changed('entry', ENTRY)
  sync.changed('contract', CONTRACT)
  await sync.idle()

  state.reachable = true
  await sync.syncNow()

  expect(sent).toEqual([{ kind: 'label', record: SUPPORT }])
  expect(queued()).toEqual([
    { kind: 'entry', record: ENTRY },
    { kind: 'contract', record: CONTRACT },
  ])
  expect(changes).not.toHaveBeenCalled()
  expect(sync.refused()).toBe(1)

  state.unreachableIds.clear()
  await vi.advanceTimersByTimeAsync(5000)

  expect(sent).toEqual([
    { kind: 'label', record: SUPPORT },
    { kind: 'entry', record: ENTRY },
    { kind: 'contract', record: CONTRACT },
  ])
  expect(queued()).toEqual([])
  expect(changes).toHaveBeenCalledWith(3)
  expect(sync.refused()).toBe(1)
})

test('a record whose change was refused is sent again when it changes locally again', async () => {
  const { sync, state, sent } = setUp()
  refuse(state, HELPDESK)
  sync.changed('label', HELPDESK)
  await sync.idle()
  expect(queued()).toEqual([])

  const renamed: Label = {
    ...HELPDESK,
    name: 'Service desk',
    updatedAt: '2026-11-30T11:05:00.000Z',
  }
  sync.changed('label', renamed)
  await sync.idle()

  expect(sent).toEqual([{ kind: 'label', record: renamed }])
  expect(queued()).toEqual([])
  expect(sync.refused()).toBe(1)
})

// The revision tells the screens to load again after a cycle stored records from another device.

/** A page with these labels, after which the backend has no more changes. */
function labelPage(sequence: number, labels: Label[], more = false) {
  return { ...emptyPage(sequence), labels, more }
}

test('the revision is 0 before any cycle', () => {
  const { sync } = setUp()

  expect(sync.revision()).toBe(0)
})

test('a cycle that fetches no changes leaves the revision as it is', async () => {
  const { sync } = setUp()

  await sync.syncNow()
  await sync.syncNow()

  expect(sync.revision()).toBe(0)
})

test('a cycle that stores fetched records raises the revision by one and tells the listeners', async () => {
  const local = repositories()
  const { sync, backend } = setUp(local)
  vi.spyOn(backend, 'changes').mockResolvedValueOnce(
    labelPage(2, [SUPPORT, HELPDESK]),
  )
  const seen: number[] = []
  sync.subscribe(() => seen.push(sync.revision()))

  await sync.syncNow()

  expect(sync.revision()).toBe(1)
  expect(seen).toContain(1)
  expect(await local.label.get(HELPDESK.id)).toEqual(HELPDESK)

  // The next cycle fetches nothing new.
  await sync.syncNow()
  expect(sync.revision()).toBe(1)
})

test('a cycle that stores records of several pages raises the revision once', async () => {
  const { sync, backend } = setUp()
  vi.spyOn(backend, 'changes')
    .mockResolvedValueOnce(labelPage(1, [SUPPORT], true))
    .mockResolvedValueOnce({ ...emptyPage(2), entries: [ENTRY] })

  await sync.syncNow()

  expect(sync.revision()).toBe(1)
})

test('each cycle that stores fetched records raises the revision', async () => {
  const { sync, backend } = setUp()
  vi.spyOn(backend, 'changes')
    .mockResolvedValueOnce(labelPage(1, [SUPPORT]))
    .mockResolvedValueOnce(labelPage(2, [HELPDESK]))

  await sync.syncNow()
  await sync.syncNow()

  expect(sync.revision()).toBe(2)
})

test('a cycle whose fetched records all have a change queued leaves the revision as it is', async () => {
  const local = repositories()
  const { sync, backend } = setUp(local)
  localStorage.setItem(SEQUENCE_KEY, '3')
  const renamed: Label = {
    ...SUPPORT,
    name: 'Customer support',
    updatedAt: '2026-11-30T11:00:00.000Z',
  }
  vi.spyOn(backend, 'changes').mockImplementationOnce(async (since) => {
    // A local change made while the cycle runs, after the queue was sent.
    await local.label.save(renamed)
    sync.changed('label', renamed)
    return labelPage(since + 1, [SUPPORT])
  })
  await sync.syncNow()
  await sync.idle()

  expect(await local.label.get(SUPPORT.id)).toEqual(renamed)
  expect(sync.revision()).toBe(0)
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

// Own changes echoed back by the backend.

test('a fetched record equal to the stored one, as an own change echoed back, is not saved again and leaves the revision as it is', async () => {
  const local = repositories()
  const { sync, backend } = setUp(local)
  localStorage.setItem(SEQUENCE_KEY, '3')
  await local.label.save(SUPPORT)
  // The record as it comes back over the wire: the same fields, in another order.
  const echoed: Label = {
    name: SUPPORT.name,
    billable: SUPPORT.billable,
    deleted: SUPPORT.deleted,
    updatedAt: SUPPORT.updatedAt,
    createdAt: SUPPORT.createdAt,
    id: SUPPORT.id,
  }
  vi.spyOn(backend, 'changes').mockResolvedValueOnce(labelPage(4, [echoed]))
  const save = vi.spyOn(local.label, 'save')
  const listener = vi.fn()
  sync.subscribe(() => listener(sync.revision()))

  sync.changed('label', SUPPORT)
  await sync.idle()

  expect(save).not.toHaveBeenCalled()
  expect(sync.revision()).toBe(0)
  expect(listener).not.toHaveBeenCalledWith(1)
  expect(await local.label.get(SUPPORT.id)).toEqual(SUPPORT)
})

test('of the fetched records, only those that differ from the stored ones are saved and raise the revision', async () => {
  const local = repositories()
  const { sync, backend } = setUp(local)
  localStorage.setItem(SEQUENCE_KEY, '3')
  await local.label.save(SUPPORT)
  await local.label.save(HELPDESK)
  const renamedElsewhere: Label = {
    ...HELPDESK,
    name: 'Service desk',
    updatedAt: '2026-11-30T10:30:00.000Z',
  }
  vi.spyOn(backend, 'changes').mockResolvedValueOnce(
    labelPage(4, [{ ...SUPPORT }, renamedElsewhere]),
  )
  const save = vi.spyOn(local.label, 'save')

  await sync.syncNow()

  expect(save).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledWith(renamedElsewhere)
  expect(sync.revision()).toBe(1)
  expect(await local.label.get(HELPDESK.id)).toEqual(renamedElsewhere)
})

// Another tab of the app changed the stored data.

test('a change in another tab raises the revision by one and tells the listeners', () => {
  const { sync } = setUp()
  const seen: number[] = []
  sync.subscribe(() => seen.push(sync.revision()))

  sync.changedElsewhere()

  expect(sync.revision()).toBe(1)
  expect(seen).toEqual([1])
})

test('a change of the queue in another tab shows in the waiting count', () => {
  const { sync } = setUp()
  const listener = vi.fn()
  sync.subscribe(listener)
  expect(sync.status().waiting).toBe(0)

  // The other tab queues its changes in the shared storage.
  const otherTabQueue = createSyncQueue(localStorage)
  otherTabQueue.add({ kind: 'label', record: SUPPORT })
  otherTabQueue.add({ kind: 'entry', record: ENTRY })
  sync.changedElsewhere()

  expect(sync.status().waiting).toBe(2)
  expect(listener).toHaveBeenCalled()
})

// Tabs share the storage; with Web Locks only one tab's cycle runs at a time.

/** A lock manager like `navigator.locks`: callbacks for the same name run one after another. */
function fakeLocks() {
  const tails = new Map<string, Promise<void>>()
  const requested: string[] = []
  return {
    requested,
    request(name: string, callback: () => Promise<void>): Promise<void> {
      requested.push(name)
      const run = (tails.get(name) ?? Promise.resolve()).then(callback)
      tails.set(
        name,
        run.catch(() => {}),
      )
      return run
    },
  }
}

/** Two tabs of the app: each its own engine and records, sharing the storage, the backend and the lock manager. */
function twoTabs(locks: ReturnType<typeof fakeLocks>) {
  const stub = stubBackend()
  function tab() {
    return createSync({
      backend: stub.backend,
      storage: localStorage,
      repositories: repositories(),
      locks,
    })
  }
  return { ...stub, a: tab(), b: tab() }
}

test('a cycle runs inside the sync lock', async () => {
  const locks = fakeLocks()
  const { a } = twoTabs(locks)

  await a.syncNow()

  expect(locks.requested).toEqual(['timetracker.sync'])
})

test('without a lock manager option, the cycle uses the browser’s Web Locks', async () => {
  const locks = fakeLocks()
  Object.defineProperty(navigator, 'locks', {
    value: locks,
    configurable: true,
  })
  try {
    const { sync } = setUp()

    await sync.syncNow()

    expect(locks.requested).toEqual(['timetracker.sync'])
  } finally {
    Reflect.deleteProperty(navigator, 'locks')
  }
})

test('while one tab’s cycle runs, another tab’s cycle waits for it before it calls the backend', async () => {
  localStorage.setItem(SEQUENCE_KEY, '3')
  const { a, b, backend, sent } = twoTabs(fakeLocks())
  const held = gate()
  const put = backend.put.bind(backend)
  const putSpy = vi
    .spyOn(backend, 'put')
    .mockImplementationOnce(async (kind, record) => {
      await held.opened
      return put(kind, record)
    })
  const changesSpy = vi.spyOn(backend, 'changes')

  a.changed('label', SUPPORT)
  await vi.advanceTimersByTimeAsync(0)
  expect(putSpy).toHaveBeenCalledTimes(1)

  const otherTab = b.syncNow()
  await vi.advanceTimersByTimeAsync(0)
  expect(putSpy).toHaveBeenCalledTimes(1)
  expect(changesSpy).not.toHaveBeenCalled()

  held.release()
  await otherTab
  await a.idle()

  // Tab B read the queue once tab A's cycle was done: nothing was left to send.
  expect(putSpy).toHaveBeenCalledTimes(1)
  expect(sent).toEqual([{ kind: 'label', record: SUPPORT }])
  expect(changesSpy).toHaveBeenCalledTimes(2)
  expect(queued()).toEqual([])
})

test('a tab’s cycle that sends an older version of a record does not land after another tab sent the newer one', async () => {
  localStorage.setItem(SEQUENCE_KEY, '3')
  const { a, b, backend, sent } = twoTabs(fakeLocks())
  const renamed: Label = {
    ...SUPPORT,
    name: 'Customer support',
    updatedAt: '2026-11-30T11:00:00.000Z',
  }
  // Tab B queued the first version and its cycle is sending it.
  const held = gate()
  const put = backend.put.bind(backend)
  vi.spyOn(backend, 'put').mockImplementationOnce(async (kind, record) => {
    await held.opened
    return put(kind, record)
  })
  b.changed('label', SUPPORT)
  await vi.advanceTimersByTimeAsync(0)

  // Meanwhile tab A saves a newer version.
  a.changed('label', renamed)
  await vi.advanceTimersByTimeAsync(0)
  held.release()
  await b.idle()
  await a.idle()

  expect(
    sent.filter((change) => change.record.id === SUPPORT.id).at(-1),
  ).toEqual({ kind: 'label', record: renamed })
  expect(queued()).toEqual([])
})
