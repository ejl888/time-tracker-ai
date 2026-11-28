import { expect, test, vi } from 'vitest'
import { createStorageStatus } from './storageStatus.ts'

const ENTRIES = 'timetracker.entries'
const LABELS = 'timetracker.labels'

test('starts without a problem', () => {
  expect(createStorageStatus().problem()).toBeUndefined()
})

test('fail sets the problem and notifies the listeners', () => {
  const status = createStorageStatus()
  const listener = vi.fn()
  status.subscribe(listener)

  status.fail('save', ENTRIES)

  expect(status.problem()).toBe('save')
  expect(listener).toHaveBeenCalled()
})

test('a successful save clears a save problem and notifies the listeners', () => {
  const status = createStorageStatus()
  status.fail('save', ENTRIES)
  const listener = vi.fn()
  status.subscribe(listener)

  status.succeed('save', ENTRIES)

  expect(status.problem()).toBeUndefined()
  expect(listener).toHaveBeenCalled()
})

test('a successful save of another repository clears a save problem', () => {
  const status = createStorageStatus()
  status.fail('save', ENTRIES)

  status.succeed('save', LABELS)

  expect(status.problem()).toBeUndefined()
})

test('a successful read does not clear a save problem', () => {
  const status = createStorageStatus()
  status.fail('save', ENTRIES)

  status.succeed('read', ENTRIES)

  expect(status.problem()).toBe('save')
})

test.each(['read', 'damaged'] as const)(
  'a successful read of the same repository clears a %s problem and notifies the listeners',
  (problem) => {
    const status = createStorageStatus()
    status.fail(problem, ENTRIES)
    const listener = vi.fn()
    status.subscribe(listener)

    status.succeed('read', ENTRIES)

    expect(status.problem()).toBeUndefined()
    expect(listener).toHaveBeenCalled()
  },
)

test.each(['read', 'damaged'] as const)(
  'a successful read of another repository does not clear a %s problem',
  (problem) => {
    const status = createStorageStatus()
    status.fail(problem, ENTRIES)

    status.succeed('read', LABELS)

    expect(status.problem()).toBe(problem)
  },
)

test.each(['read', 'damaged'] as const)(
  'a successful save of another repository does not clear a %s problem',
  (problem) => {
    const status = createStorageStatus()
    status.fail(problem, ENTRIES)

    status.succeed('save', LABELS)

    expect(status.problem()).toBe(problem)
  },
)

test.each(['save', 'read', 'damaged'] as const)(
  'dismiss clears a %s problem and notifies the listeners',
  (problem) => {
    const status = createStorageStatus()
    status.fail(problem, ENTRIES)
    const listener = vi.fn()
    status.subscribe(listener)

    status.dismiss()

    expect(status.problem()).toBeUndefined()
    expect(listener).toHaveBeenCalled()
  },
)

test('a later failure replaces an earlier one', () => {
  const status = createStorageStatus()
  status.fail('read', ENTRIES)

  status.fail('save', LABELS)

  expect(status.problem()).toBe('save')
})

test('a replaced problem clears by the rule of the new one', () => {
  const status = createStorageStatus()
  status.fail('save', ENTRIES)
  status.fail('damaged', LABELS)

  status.succeed('save', ENTRIES)
  expect(status.problem()).toBe('damaged')

  status.succeed('read', LABELS)
  expect(status.problem()).toBeUndefined()
})

test('an unsubscribed listener is no longer notified', () => {
  const status = createStorageStatus()
  const listener = vi.fn()
  const unsubscribe = status.subscribe(listener)

  unsubscribe()
  status.fail('save', ENTRIES)

  expect(listener).not.toHaveBeenCalled()
})

test('each status keeps its own problem', () => {
  const one = createStorageStatus()
  const other = createStorageStatus()

  one.fail('save', ENTRIES)

  expect(other.problem()).toBeUndefined()
})

test('counts every failure, also a repeat of the current problem, and notifies the listeners each time', () => {
  const status = createStorageStatus()
  expect(status.failures()).toBe(0)
  const listener = vi.fn()
  status.subscribe(listener)

  status.fail('save', ENTRIES)
  status.fail('save', ENTRIES)

  expect(status.failures()).toBe(2)
  expect(status.problem()).toBe('save')
  expect(listener).toHaveBeenCalledTimes(2)
})

test('success and dismiss do not change the count of failures', () => {
  const status = createStorageStatus()
  status.fail('save', ENTRIES)

  status.succeed('save', ENTRIES)
  status.fail('read', LABELS)
  status.dismiss()

  expect(status.failures()).toBe(2)
})

test('a save failure does not hide an open read problem once the save works again', () => {
  const status = createStorageStatus()
  status.fail('read', ENTRIES)
  status.fail('save', LABELS)
  const listener = vi.fn()
  status.subscribe(listener)

  status.succeed('save', LABELS)

  expect(status.problem()).toBe('read')
  expect(listener).toHaveBeenCalled()
})

test('a successful read of one repository leaves the read problem of another', () => {
  const status = createStorageStatus()
  status.fail('damaged', ENTRIES)
  status.fail('read', LABELS)

  status.succeed('read', LABELS)

  expect(status.problem()).toBe('damaged')
})

test('shows the newest open problem', () => {
  const status = createStorageStatus()
  status.fail('read', ENTRIES)
  status.fail('damaged', LABELS)
  status.fail('save', ENTRIES)
  expect(status.problem()).toBe('save')

  status.succeed('save', ENTRIES)
  expect(status.problem()).toBe('damaged')

  status.succeed('read', LABELS)
  expect(status.problem()).toBe('read')

  status.succeed('read', ENTRIES)
  expect(status.problem()).toBeUndefined()
})

test('a new read problem of a repository replaces its previous one', () => {
  const status = createStorageStatus()
  status.fail('read', ENTRIES)
  status.fail('damaged', LABELS)
  status.fail('damaged', ENTRIES)

  status.succeed('read', ENTRIES)

  expect(status.problem()).toBe('damaged')
  status.succeed('read', LABELS)
  expect(status.problem()).toBeUndefined()
})

test('a read problem cleared behind a save problem stays cleared once the save works', () => {
  const status = createStorageStatus()
  status.fail('read', ENTRIES)
  status.fail('save', LABELS)

  status.succeed('read', ENTRIES)
  expect(status.problem()).toBe('save')

  status.succeed('save', LABELS)
  expect(status.problem()).toBeUndefined()
})

test('dismiss clears every open problem', () => {
  const status = createStorageStatus()
  status.fail('read', ENTRIES)
  status.fail('damaged', LABELS)
  status.fail('save', ENTRIES)

  status.dismiss()
  expect(status.problem()).toBeUndefined()

  status.fail('save', LABELS)
  status.succeed('save', LABELS)
  expect(status.problem()).toBeUndefined()
})
