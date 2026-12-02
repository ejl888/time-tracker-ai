import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { startLiveUpdates } from './liveUpdates.ts'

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

const CONNECTING = 0
const OPEN = 1
const CLOSED = 2

/** A stand-in for the browser's `EventSource`; jsdom has none. The helpers fire what the browser would. */
class FakeEventSource {
  readonly url: string
  readyState = CONNECTING
  closed = false
  private readonly listeners = new Map<string, ((event: Event) => void)[]>()

  constructor(url: string) {
    this.url = url
  }

  addEventListener(type: string, listener: (event: Event) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }

  removeEventListener(type: string, listener: (event: Event) => void): void {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((l) => l !== listener),
    )
  }

  close(): void {
    this.closed = true
    this.readyState = CLOSED
  }

  private fire(event: Event): void {
    for (const listener of this.listeners.get(event.type) ?? []) {
      listener(event)
    }
  }

  /** The stream is (re)connected. */
  opened(): void {
    this.readyState = OPEN
    this.fire(new Event('open'))
  }

  /** The backend sent a `changed` event with the new sequence. */
  changed(sequence: number): void {
    this.fire(new MessageEvent('changed', { data: String(sequence) }))
  }

  /** The stream dropped and the browser tries again by itself. */
  dropped(): void {
    this.readyState = CONNECTING
    this.fire(new Event('error'))
  }

  /** The connection failed for good, e.g. a 502: the browser does not try again. */
  failed(): void {
    this.readyState = CLOSED
    this.fire(new Event('error'))
  }
}

let stop: (() => void) | undefined

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  stop?.()
  stop = undefined
  setVisibility('visible')
  vi.useRealTimers()
})

/** Starts the live updates on the test's window with a stub sync; `sources` holds every source opened. */
function start() {
  const sync = { syncNow: vi.fn(() => Promise.resolve()) }
  const sources: FakeEventSource[] = []
  const open = vi.fn((url: string) => {
    const source = new FakeEventSource(url)
    sources.push(source)
    return source as unknown as EventSource
  })
  stop = startLiveUpdates(sync, window, open)
  return { sync, sources, open }
}

function latest(sources: FakeEventSource[]): FakeEventSource {
  const source = sources.at(-1)
  if (source === undefined) throw new Error('no source was opened')
  return source
}

test('while the app is visible, starting opens one source at /api/events', () => {
  const { sources } = start()

  expect(sources).toHaveLength(1)
  expect(sources[0]?.url).toBe('/api/events')
})

test('while the app is hidden, starting opens no source', () => {
  setVisibility('hidden')

  const { sources } = start()

  expect(sources).toHaveLength(0)
})

test('a changed event syncs once', () => {
  const { sync, sources } = start()
  latest(sources).opened()
  sync.syncNow.mockClear()

  latest(sources).changed(42)

  expect(sync.syncNow).toHaveBeenCalledOnce()
})

test('the first open of a source syncs, since changes may have been made before the stream was open', () => {
  const { sync, sources } = start()

  latest(sources).opened()

  expect(sync.syncNow).toHaveBeenCalledOnce()
})

test('a later open of the same source syncs, since changes may have been missed while it reconnected', () => {
  const { sync, sources } = start()
  latest(sources).opened()
  latest(sources).dropped()

  latest(sources).opened()

  expect(sync.syncNow).toHaveBeenCalledTimes(2)
  expect(sources).toHaveLength(1)
})

test('an error while the browser reconnects by itself opens no new source', async () => {
  const { sources } = start()
  latest(sources).opened()

  latest(sources).dropped()
  await vi.advanceTimersByTimeAsync(600_000)

  expect(sources).toHaveLength(1)
  expect(sources[0]?.closed).toBe(false)
})

test('going to the background closes the source', () => {
  const { sources } = start()
  latest(sources).opened()

  becomes('hidden')

  expect(sources[0]?.closed).toBe(true)
  expect(sources).toHaveLength(1)
})

test('coming back to the foreground opens a new source, whose first open syncs', () => {
  const { sync, sources } = start()
  latest(sources).opened()
  becomes('hidden')
  sync.syncNow.mockClear()

  becomes('visible')
  latest(sources).opened()

  expect(sources).toHaveLength(2)
  expect(sources[1]?.url).toBe('/api/events')
  expect(sources[1]?.closed).toBe(false)
  expect(sync.syncNow).toHaveBeenCalledOnce()
})

test('coming to the foreground after a hidden start opens a source', () => {
  setVisibility('hidden')
  const { sources } = start()

  becomes('visible')

  expect(sources).toHaveLength(1)
})

test('a source that failed for good is reopened after 5 s', async () => {
  const { sources } = start()

  latest(sources).failed()
  await vi.advanceTimersByTimeAsync(4999)
  expect(sources).toHaveLength(1)
  await vi.advanceTimersByTimeAsync(1)

  expect(sources).toHaveLength(2)
  expect(sources[1]?.url).toBe('/api/events')
})

test('each failed reopen waits twice as long, up to 60 s', async () => {
  const { sources } = start()

  // Waits: 5, 10, 20, 40, 60, 60 s.
  const waits = [5000, 10_000, 20_000, 40_000, 60_000, 60_000]
  for (const [i, wait] of waits.entries()) {
    latest(sources).failed()
    await vi.advanceTimersByTimeAsync(wait - 1)
    expect(sources).toHaveLength(i + 1)
    await vi.advanceTimersByTimeAsync(1)
    expect(sources).toHaveLength(i + 2)
  }
})

test('an open resets the wait before the next reopen to 5 s', async () => {
  const { sources } = start()
  latest(sources).failed()
  await vi.advanceTimersByTimeAsync(5000)
  latest(sources).failed()
  await vi.advanceTimersByTimeAsync(10_000)
  expect(sources).toHaveLength(3)

  latest(sources).opened()
  latest(sources).failed()
  await vi.advanceTimersByTimeAsync(4999)
  expect(sources).toHaveLength(3)
  await vi.advanceTimersByTimeAsync(1)

  expect(sources).toHaveLength(4)
})

test('the first open of a reopened source syncs', async () => {
  const { sync, sources } = start()
  latest(sources).failed()
  await vi.advanceTimersByTimeAsync(5000)

  latest(sources).opened()

  expect(sync.syncNow).toHaveBeenCalledOnce()
})

test('while visible, going online with a reopen pending opens one source right away', async () => {
  const { sources } = start()
  latest(sources).failed()

  window.dispatchEvent(new Event('online'))
  expect(sources).toHaveLength(2)
  await vi.advanceTimersByTimeAsync(600_000)

  expect(sources).toHaveLength(2)
})

test('while hidden, going online opens no source', async () => {
  const { sources } = start()
  latest(sources).failed()
  becomes('hidden')

  window.dispatchEvent(new Event('online'))
  await vi.advanceTimersByTimeAsync(600_000)

  expect(sources).toHaveLength(1)
})

test('going online while a source is open opens no second one', () => {
  const { sources } = start()
  latest(sources).opened()

  window.dispatchEvent(new Event('online'))

  expect(sources).toHaveLength(1)
  expect(sources[0]?.closed).toBe(false)
})

test('an error from a source that was already replaced does not reopen the current one', async () => {
  const { sources } = start()
  latest(sources).opened()
  becomes('hidden')
  becomes('visible')
  latest(sources).opened()

  sources[0]?.failed()
  await vi.advanceTimersByTimeAsync(600_000)

  expect(sources).toHaveLength(2)
  expect(sources[1]?.closed).toBe(false)
})

test('while hidden, a pending reopen opens no source', async () => {
  const { sources } = start()
  latest(sources).failed()

  becomes('hidden')
  await vi.advanceTimersByTimeAsync(600_000)

  expect(sources).toHaveLength(1)
})

test('coming to the foreground with a reopen pending opens one source right away', async () => {
  const { sources } = start()
  latest(sources).failed()
  becomes('hidden')

  becomes('visible')
  expect(sources).toHaveLength(2)
  await vi.advanceTimersByTimeAsync(600_000)

  expect(sources).toHaveLength(2)
})

test('stopping closes the source', () => {
  const { sources } = start()
  latest(sources).opened()

  stop?.()
  stop = undefined

  expect(sources[0]?.closed).toBe(true)
})

test('after stopping, no source is opened again', async () => {
  const { sync, sources } = start()
  latest(sources).failed()

  stop?.()
  stop = undefined
  await vi.advanceTimersByTimeAsync(600_000)
  becomes('hidden')
  becomes('visible')

  expect(sources).toHaveLength(1)
  expect(sync.syncNow).not.toHaveBeenCalled()
})
