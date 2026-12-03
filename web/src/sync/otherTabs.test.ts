import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { startOtherTabUpdates } from './otherTabs.ts'

let stop: (() => void) | undefined

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  stop?.()
  stop = undefined
  vi.useRealTimers()
})

/** Starts listening on the test's window with a stub sync. */
function start() {
  const sync = { changedElsewhere: vi.fn() }
  stop = startOtherTabUpdates(sync, window)
  return sync
}

/** What the browser fires in this tab when another tab of the app writes to the storage. */
function otherTabWrites(
  key: string | null,
  storageArea: Storage = window.localStorage,
): void {
  window.dispatchEvent(new StorageEvent('storage', { key, storageArea }))
}

test('another tab changing the labels tells the sync', () => {
  const sync = start()

  otherTabWrites('timetracker.labels')
  vi.runAllTimers()

  expect(sync.changedElsewhere).toHaveBeenCalledOnce()
})

test('another tab changing the sync queue tells the sync, so the waiting count is read again', () => {
  const sync = start()

  otherTabWrites('timetracker.syncQueue')
  vi.runAllTimers()

  expect(sync.changedElsewhere).toHaveBeenCalledOnce()
})

test('another tab clearing the storage tells the sync', () => {
  const sync = start()

  otherTabWrites(null)
  vi.runAllTimers()

  expect(sync.changedElsewhere).toHaveBeenCalledOnce()
})

test('a key that is not the app’s is ignored', () => {
  const sync = start()

  otherTabWrites('other.thing')
  vi.runAllTimers()

  expect(sync.changedElsewhere).not.toHaveBeenCalled()
})

test('a change in sessionStorage is ignored', () => {
  const sync = start()

  otherTabWrites('timetracker.labels', window.sessionStorage)
  vi.runAllTimers()

  expect(sync.changedElsewhere).not.toHaveBeenCalled()
})

test('after stopping, nothing tells the sync', () => {
  const sync = start()
  stop?.()
  stop = undefined

  otherTabWrites('timetracker.labels')
  otherTabWrites(null)
  vi.runAllTimers()

  expect(sync.changedElsewhere).not.toHaveBeenCalled()
})

// Writes of one save come in a burst of storage events; the sync is told once, after them.

test('several changes in one burst tell the sync once, after the burst', () => {
  const sync = start()

  otherTabWrites('timetracker.labels')
  otherTabWrites('timetracker.entries')
  otherTabWrites('timetracker.syncQueue')
  expect(sync.changedElsewhere).not.toHaveBeenCalled()

  vi.runAllTimers()

  expect(sync.changedElsewhere).toHaveBeenCalledOnce()
})

test('a later burst tells the sync again', () => {
  const sync = start()
  otherTabWrites('timetracker.labels')
  otherTabWrites('timetracker.syncQueue')
  vi.advanceTimersByTime(0)
  expect(sync.changedElsewhere).toHaveBeenCalledOnce()

  otherTabWrites('timetracker.entries')
  otherTabWrites('timetracker.syncQueue')
  vi.advanceTimersByTime(0)

  expect(sync.changedElsewhere).toHaveBeenCalledTimes(2)
})

test('stopping with a burst not yet passed on tells the sync nothing', () => {
  const sync = start()
  otherTabWrites('timetracker.labels')
  otherTabWrites(null)

  stop?.()
  stop = undefined
  vi.runAllTimers()

  expect(sync.changedElsewhere).not.toHaveBeenCalled()
})
