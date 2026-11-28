import { beforeEach, expect, test, vi } from 'vitest'
import type { Label } from '../domain/records.ts'
import { LocalStorageRepository } from './localStorageRepository.ts'

const KEY = 'timetracker.labels'

function label(overrides: Partial<Label> = {}): Label {
  return {
    id: '7f8c2a4e-1b3d-4e5f-9a6b-0c1d2e3f4a5b',
    createdAt: '2026-11-18T08:00:00.000Z',
    updatedAt: '2026-11-18T08:00:00.000Z',
    deleted: false,
    name: 'Klant A',
    billable: true,
    ...overrides,
  }
}

beforeEach(() => {
  localStorage.clear()
})

test('all() is empty when nothing is stored', async () => {
  expect(await new LocalStorageRepository<Label>(KEY).all()).toEqual([])
})

test('a saved record survives a reload and is stored as a JSON array', async () => {
  const record = label()
  await new LocalStorageRepository<Label>(KEY).save(record)

  const reloaded = new LocalStorageRepository<Label>(KEY)
  expect(await reloaded.all()).toEqual([record])
  expect(await reloaded.get(record.id)).toEqual(record)
  expect(JSON.parse(localStorage.getItem(KEY) ?? 'null')).toEqual([record])
})

test('saving a record with an existing id replaces it', async () => {
  const repository = new LocalStorageRepository<Label>(KEY)
  await repository.save(label())
  const renamed = label({
    name: 'Klant B',
    updatedAt: '2026-11-18T09:00:00.000Z',
  })
  await repository.save(renamed)

  expect(await repository.all()).toEqual([renamed])
})

test('deleted records are kept and returned by all()', async () => {
  const repository = new LocalStorageRepository<Label>(KEY)
  const deleted = label({ deleted: true })
  await repository.save(deleted)

  expect(await new LocalStorageRepository<Label>(KEY).all()).toEqual([deleted])
})

test('saving sets the schema version to 1', async () => {
  await new LocalStorageRepository<Label>(KEY).save(label())

  expect(localStorage.getItem('timetracker.schemaVersion')).toBe('1')
})

test('repositories on different keys do not see each other', async () => {
  const labels = new LocalStorageRepository<Label>('timetracker.labels')
  const entries = new LocalStorageRepository<Label>('timetracker.entries')
  const record = label()
  await labels.save(record)

  expect(await entries.all()).toEqual([])
  expect(await entries.get(record.id)).toBeUndefined()
  expect(await labels.all()).toEqual([record])
})

test('creating a repository does not touch localStorage, using it does', async () => {
  const blocked = new DOMException('Access is denied.', 'SecurityError')
  const getter = vi
    .spyOn(window, 'localStorage', 'get')
    .mockImplementation(() => {
      throw blocked
    })
  try {
    const repository = new LocalStorageRepository<Label>(KEY)

    expect(getter).not.toHaveBeenCalled()
    await expect(repository.all()).rejects.toBe(blocked)
    await expect(repository.save(label())).rejects.toBe(blocked)
  } finally {
    getter.mockRestore()
  }
})

test('damaged JSON makes all() fail with a SyntaxError', async () => {
  localStorage.setItem(KEY, '[{"id": "7f8c')

  await expect(new LocalStorageRepository<Label>(KEY).all()).rejects.toThrow(
    SyntaxError,
  )
})

test('a save does not overwrite damaged JSON', async () => {
  localStorage.setItem(KEY, '[{"id": "7f8c')

  await expect(
    new LocalStorageRepository<Label>(KEY).save(label()),
  ).rejects.toThrow(SyntaxError)

  expect(localStorage.getItem(KEY)).toBe('[{"id": "7f8c')
})

test.each(['null', '{}', '"x"'])(
  'stored JSON %s that is not an array makes all() fail as damaged',
  async (json) => {
    localStorage.setItem(KEY, json)

    await expect(new LocalStorageRepository<Label>(KEY).all()).rejects.toThrow(
      SyntaxError,
    )
  },
)

test.each(['null', '{}', '"x"'])(
  'a save does not overwrite stored JSON %s that is not an array',
  async (json) => {
    localStorage.setItem(KEY, json)

    await expect(
      new LocalStorageRepository<Label>(KEY).save(label()),
    ).rejects.toThrow(SyntaxError)

    expect(localStorage.getItem(KEY)).toBe(json)
  },
)

test('a save writes the schema version before the records, so a failed write leaves the records as they were', async () => {
  const stored = JSON.stringify([label()])
  localStorage.setItem(KEY, stored)
  const quota = new DOMException(
    'The quota has been exceeded.',
    'QuotaExceededError',
  )
  const setItem = Storage.prototype.setItem
  const spy = vi
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === 'timetracker.schemaVersion') throw quota
      setItem.call(this, key, value)
    })
  try {
    await expect(
      new LocalStorageRepository<Label>(KEY).save(
        label({ id: '0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e', name: 'Klant B' }),
      ),
    ).rejects.toBe(quota)

    expect(localStorage.getItem(KEY)).toBe(stored)
  } finally {
    spy.mockRestore()
  }
})
