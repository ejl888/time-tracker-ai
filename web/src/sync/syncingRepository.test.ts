import { expect, test, vi } from 'vitest'
import type { Label } from '../domain/records.ts'
import { InMemoryRepository } from '../domain/repository.ts'
import { SyncingRepository } from './syncingRepository.ts'

const SUPPORT: Label = {
  id: '0b6f5a1e-1111-4e5f-9a6b-0c1d2e3f4a5b',
  createdAt: '2026-11-18T08:00:00.000Z',
  updatedAt: '2026-11-18T08:00:00.000Z',
  deleted: false,
  name: 'Support',
  billable: true,
}

test('a save is stored locally first, then handed to the sync', async () => {
  const inner = new InMemoryRepository<Label>()
  const steps: string[] = []
  const save = inner.save.bind(inner)
  vi.spyOn(inner, 'save').mockImplementation(async (record) => {
    await save(record)
    steps.push('stored')
  })
  const changed = vi.fn(() => {
    steps.push('synced')
  })
  const repository = new SyncingRepository(inner, 'label', { changed })

  await repository.save(SUPPORT)

  expect(await inner.get(SUPPORT.id)).toEqual(SUPPORT)
  expect(changed).toHaveBeenCalledExactlyOnceWith('label', SUPPORT)
  // Stored before the sync hears of it, so a change is never sent without being kept on the device.
  expect(steps).toEqual(['stored', 'synced'])
})

test('a save that fails locally is not synced', async () => {
  const inner = new InMemoryRepository<Label>()
  vi.spyOn(inner, 'save').mockRejectedValue(new Error('storage full'))
  const changed = vi.fn()
  const repository = new SyncingRepository(inner, 'label', { changed })

  await expect(repository.save(SUPPORT)).rejects.toThrow('storage full')
  expect(changed).not.toHaveBeenCalled()
})

test('reads come from the local records', async () => {
  const inner = new InMemoryRepository<Label>()
  await inner.save(SUPPORT)
  const repository = new SyncingRepository(inner, 'label', { changed: vi.fn() })

  expect(await repository.all()).toEqual([SUPPORT])
  expect(await repository.get(SUPPORT.id)).toEqual(SUPPORT)
})
