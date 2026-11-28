import { expect, test } from 'vitest'
import type { Label } from '../domain/records.ts'
import { InMemoryRepository } from '../domain/repository.ts'
import type { Repository } from '../domain/repository.ts'
import { ReportingRepository } from './reportingRepository.ts'
import { createStorageStatus } from './storageStatus.ts'

const LABELS = 'timetracker.labels'
const ENTRIES = 'timetracker.entries'

const label: Label = {
  id: '7f8c2a4e-1b3d-4e5f-9a6b-0c1d2e3f4a5b',
  createdAt: '2026-11-18T08:00:00.000Z',
  updatedAt: '2026-11-18T08:00:00.000Z',
  deleted: false,
  name: 'Klant A',
  billable: true,
}

/** A repository whose every call fails with the given error. */
function failing(error: Error): Repository<Label> {
  return {
    all: () => Promise.reject(error),
    get: () => Promise.reject(error),
    save: () => Promise.reject(error),
  }
}

function quotaError() {
  return new DOMException('The quota has been exceeded.', 'QuotaExceededError')
}

function damagedError() {
  return new SyntaxError('Unexpected token')
}

type Call = (repository: Repository<Label>) => Promise<unknown>

const reads: [string, Call][] = [
  ['all', (repository) => repository.all()],
  ['get', (repository) => repository.get(label.id)],
]

const save: Call = (repository) => repository.save(label)

test('passes the results of the inner repository through', async () => {
  const inner = new InMemoryRepository<Label>()
  const repository = new ReportingRepository(
    inner,
    createStorageStatus(),
    LABELS,
  )

  await repository.save(label)

  expect(await inner.all()).toEqual([label])
  expect(await repository.all()).toEqual([label])
  expect(await repository.get(label.id)).toEqual(label)
  expect(await repository.get('other')).toBeUndefined()
})

test.each(reads)(
  'a successful %s clears a read problem of the same repository',
  async (_, call) => {
    const status = createStorageStatus()
    status.fail('read', LABELS)
    const repository = new ReportingRepository(
      new InMemoryRepository<Label>(),
      status,
      LABELS,
    )

    await call(repository)

    expect(status.problem()).toBeUndefined()
  },
)

test.each(reads)(
  'a successful %s does not clear a damaged problem of another repository',
  async (_, call) => {
    const status = createStorageStatus()
    status.fail('damaged', ENTRIES)
    const repository = new ReportingRepository(
      new InMemoryRepository<Label>(),
      status,
      LABELS,
    )

    await call(repository)

    expect(status.problem()).toBe('damaged')
  },
)

test.each(reads)(
  'a successful %s does not clear a save problem',
  async (_, call) => {
    const status = createStorageStatus()
    status.fail('save', LABELS)
    const repository = new ReportingRepository(
      new InMemoryRepository<Label>(),
      status,
      LABELS,
    )

    await call(repository)

    expect(status.problem()).toBe('save')
  },
)

test('a successful save clears a save problem of another repository', async () => {
  const status = createStorageStatus()
  status.fail('save', ENTRIES)
  const repository = new ReportingRepository(
    new InMemoryRepository<Label>(),
    status,
    LABELS,
  )

  await save(repository)

  expect(status.problem()).toBeUndefined()
})

test.each(reads)(
  'a failing %s reports a read problem and rethrows',
  async (_, call) => {
    const status = createStorageStatus()
    const error = quotaError()
    const repository = new ReportingRepository(failing(error), status, LABELS)

    await expect(call(repository)).rejects.toBe(error)

    expect(status.problem()).toBe('read')
  },
)

test.each(reads)(
  'a %s failing on damaged data reports damaged and rethrows',
  async (_, call) => {
    const status = createStorageStatus()
    const error = damagedError()
    const repository = new ReportingRepository(failing(error), status, LABELS)

    await expect(call(repository)).rejects.toBe(error)

    expect(status.problem()).toBe('damaged')
  },
)

test('a failed read is reported for its own repository', async () => {
  const status = createStorageStatus()
  const broken = new ReportingRepository(
    failing(damagedError()),
    status,
    ENTRIES,
  )
  const other = new ReportingRepository(
    new InMemoryRepository<Label>(),
    status,
    LABELS,
  )
  const fixed = new ReportingRepository(
    new InMemoryRepository<Label>(),
    status,
    ENTRIES,
  )

  await expect(broken.all()).rejects.toThrow(SyntaxError)
  await other.all()
  expect(status.problem()).toBe('damaged')

  await fixed.all()
  expect(status.problem()).toBeUndefined()
})

test('a failing save reports a save problem and rethrows', async () => {
  const status = createStorageStatus()
  const error = quotaError()
  const repository = new ReportingRepository(failing(error), status, LABELS)

  await expect(save(repository)).rejects.toBe(error)

  expect(status.problem()).toBe('save')
})

test('a save failing on damaged data, while reading first, reports damaged and rethrows', async () => {
  const status = createStorageStatus()
  const error = damagedError()
  const repository = new ReportingRepository(failing(error), status, LABELS)

  await expect(save(repository)).rejects.toBe(error)

  expect(status.problem()).toBe('damaged')
})

test('a save failing on damaged data is cleared by a later successful read of that repository', async () => {
  const status = createStorageStatus()
  await expect(
    save(new ReportingRepository(failing(damagedError()), status, ENTRIES)),
  ).rejects.toThrow(SyntaxError)

  await new ReportingRepository(
    new InMemoryRepository<Label>(),
    status,
    ENTRIES,
  ).all()

  expect(status.problem()).toBeUndefined()
})

test('a failure replaces an earlier problem', async () => {
  const status = createStorageStatus()
  status.fail('damaged', ENTRIES)
  const repository = new ReportingRepository(
    failing(quotaError()),
    status,
    LABELS,
  )

  await expect(save(repository)).rejects.toThrow()

  expect(status.problem()).toBe('save')
})
