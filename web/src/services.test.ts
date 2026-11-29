import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Label } from './domain/records.ts'
import { createServices } from './services.ts'
import type { Services } from './services.ts'
import { ignoreReported } from './storage/ignoreReported.ts'
import { QUEUE_KEY } from './sync/queue.ts'

let services: Services | undefined

beforeEach(() => {
  localStorage.clear()
  // The backend can't be reached, so the change would wait in the queue.
  vi.stubGlobal(
    'fetch',
    vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
  )
})

afterEach(() => {
  services?.sync.stop()
  services = undefined
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

/** Makes localStorage full for the sync queue only: the records themselves still fit. */
function fillStorageForTheQueue(): void {
  const setItem = Storage.prototype.setItem
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
    this: Storage,
    key: string,
    value: string,
  ) {
    if (key === QUEUE_KEY) {
      throw new DOMException(
        'The quota has been exceeded.',
        'QuotaExceededError',
      )
    }
    setItem.call(this, key, value)
  })
}

test('a change saved locally that does not fit in the sync queue is reported as a storage problem with saving', async () => {
  services = createServices()
  fillStorageForTheQueue()

  // A page catches a failed save with ignoreReported: only an unreported error gets through.
  await services.labels.create('Support').catch(ignoreReported)

  expect(services.storageStatus.problem()).toBe('save')
  const stored = JSON.parse(
    localStorage.getItem('timetracker.labels') ?? '[]',
  ) as Label[]
  expect(stored.map((label) => label.name)).toEqual(['Support'])
})

// A damaged sync queue is handled like other damaged storage: reported as damaged under its own key, never
// overwritten, and the records are still saved locally.

const DAMAGED_QUEUE = '[{"kind":"label"'

test.each([DAMAGED_QUEUE, '{}'])(
  'a save with a damaged sync queue (%s) is stored locally and only the queue is reported, as damaged',
  async (damaged) => {
    localStorage.setItem(QUEUE_KEY, damaged)
    services = createServices()
    const fail = vi.spyOn(services.storageStatus, 'fail')

    await expect(services.labels.create('Support')).resolves.toMatchObject({
      ok: true,
    })
    await services.sync.idle()

    const stored = JSON.parse(
      localStorage.getItem('timetracker.labels') ?? '[]',
    ) as Label[]
    expect(stored.map((label) => label.name)).toEqual(['Support'])
    expect(fail).toHaveBeenCalledWith('damaged', QUEUE_KEY)
    for (const [, source] of fail.mock.calls) expect(source).toBe(QUEUE_KEY)
    expect(services.storageStatus.problem()).toBe('damaged')
  },
)

test.each([DAMAGED_QUEUE, '{}'])(
  'a damaged sync queue (%s) is never overwritten by a save',
  async (damaged) => {
    localStorage.setItem(QUEUE_KEY, damaged)
    services = createServices()

    await services.labels.create('Support').catch(ignoreReported)
    await services.sync.idle()

    expect(localStorage.getItem(QUEUE_KEY)).toBe(damaged)
  },
)

test('a sync cycle with a damaged sync queue sends nothing, schedules no retry and reports the damaged queue', async () => {
  vi.useFakeTimers()
  localStorage.setItem('timetracker.syncSequence', '3')
  localStorage.setItem(QUEUE_KEY, DAMAGED_QUEUE)
  services = createServices()
  const fail = vi.spyOn(services.storageStatus, 'fail')

  await services.sync.syncNow()
  await vi.advanceTimersByTimeAsync(600_000)

  expect(fetch).not.toHaveBeenCalled()
  expect(fail).toHaveBeenCalledWith('damaged', QUEUE_KEY)
  for (const [, source] of fail.mock.calls) expect(source).toBe(QUEUE_KEY)
  expect(localStorage.getItem(QUEUE_KEY)).toBe(DAMAGED_QUEUE)
})
