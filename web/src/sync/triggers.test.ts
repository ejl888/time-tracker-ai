import { afterEach, expect, test, vi } from 'vitest'
import { startSyncTriggers } from './triggers.ts'

/** Sets what `document.visibilityState` says, as the browser does before `visibilitychange`. */
function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  })
}

function becomes(state: DocumentVisibilityState): void {
  setVisibility(state)
  document.dispatchEvent(new Event('visibilitychange'))
}

let stop: (() => void) | undefined

afterEach(() => {
  stop?.()
  stop = undefined
  setVisibility('visible')
})

/** Starts the triggers on the test's window with a stub sync. */
function start() {
  const sync = { syncNow: vi.fn(() => Promise.resolve()) }
  stop = startSyncTriggers(sync, window)
  return sync
}

test('coming back online syncs', () => {
  const sync = start()

  window.dispatchEvent(new Event('online'))

  expect(sync.syncNow).toHaveBeenCalledOnce()
})

test('the app coming to the foreground syncs', () => {
  const sync = start()
  setVisibility('hidden')

  becomes('visible')

  expect(sync.syncNow).toHaveBeenCalledOnce()
})

test('the app going to the background does not sync', () => {
  const sync = start()

  becomes('hidden')

  expect(sync.syncNow).not.toHaveBeenCalled()
})

test('starting the triggers does not sync by itself; the app does that when it starts', () => {
  const sync = start()

  expect(sync.syncNow).not.toHaveBeenCalled()
})

test('after stopping, nothing syncs', () => {
  const sync = start()
  stop?.()
  stop = undefined

  window.dispatchEvent(new Event('online'))
  becomes('hidden')
  becomes('visible')

  expect(sync.syncNow).not.toHaveBeenCalled()
})
