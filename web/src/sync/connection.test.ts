import { afterEach, expect, test, vi } from 'vitest'
import { browserConnection } from './connection.ts'

/** Sets what `navigator.onLine` says, as the browser does before `online` and `offline`. */
function setOnline(online: boolean): void {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    get: () => online,
  })
}

afterEach(() => {
  setOnline(true)
})

test('the connection says whether the browser is online', () => {
  const connection = browserConnection(window)

  setOnline(false)
  expect(connection.online()).toBe(false)

  setOnline(true)
  expect(connection.online()).toBe(true)
})

test('the listeners are told when the browser goes offline and comes back online', () => {
  const connection = browserConnection(window)
  const listener = vi.fn()
  const unsubscribe = connection.subscribe(listener)

  setOnline(false)
  window.dispatchEvent(new Event('offline'))
  expect(listener).toHaveBeenCalledOnce()

  setOnline(true)
  window.dispatchEvent(new Event('online'))
  expect(listener).toHaveBeenCalledTimes(2)
  unsubscribe()
})

test('a listener that unsubscribed is not told', () => {
  const connection = browserConnection(window)
  const listener = vi.fn()
  connection.subscribe(listener)()

  window.dispatchEvent(new Event('offline'))
  window.dispatchEvent(new Event('online'))

  expect(listener).not.toHaveBeenCalled()
})
