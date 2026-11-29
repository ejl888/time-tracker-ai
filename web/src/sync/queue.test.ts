import { beforeEach, expect, test } from 'vitest'
import type { Label } from '../domain/records.ts'
import { createSyncQueue, QUEUE_KEY } from './queue.ts'
import type { Change } from './queue.ts'

function label(id: string, name: string): Change {
  const record: Label = {
    id,
    createdAt: '2026-11-18T08:00:00.000Z',
    updatedAt: '2026-11-18T08:00:00.000Z',
    deleted: false,
    name,
    billable: true,
  }
  return { kind: 'label', record }
}

const A = '0b6f5a1e-1111-4e5f-9a6b-0c1d2e3f4a5b'
const B = '0b6f5a1e-2222-4e5f-9a6b-0c1d2e3f4a5b'
const C = '0b6f5a1e-3333-4e5f-9a6b-0c1d2e3f4a5b'

beforeEach(() => {
  localStorage.clear()
})

test('the key is timetracker.syncQueue', () => {
  expect(QUEUE_KEY).toBe('timetracker.syncQueue')
})

test('the queue is empty when nothing is stored', () => {
  expect(createSyncQueue(localStorage).all()).toEqual([])
})

test('a change is kept in storage as a JSON array of kind and record', () => {
  const change = label(A, 'Support')
  createSyncQueue(localStorage).add(change)

  expect(JSON.parse(localStorage.getItem(QUEUE_KEY) ?? 'null')).toEqual([
    change,
  ])
  // A new queue on the same storage, as after a reload, still has it.
  expect(createSyncQueue(localStorage).all()).toEqual([change])
})

test('changes keep the order they were made in', () => {
  const queue = createSyncQueue(localStorage)
  const changes = [label(A, 'Support'), label(B, 'Travel'), label(C, 'Admin')]
  for (const change of changes) queue.add(change)

  expect(queue.all()).toEqual(changes)
})

test('a newer change of the same record replaces the older one and moves to the end', () => {
  const queue = createSyncQueue(localStorage)
  queue.add(label(A, 'Support'))
  queue.add(label(B, 'Travel'))
  queue.add(label(C, 'Admin'))
  queue.add(label(A, 'Helpdesk'))

  expect(queue.all()).toEqual([
    label(B, 'Travel'),
    label(C, 'Admin'),
    label(A, 'Helpdesk'),
  ])
})

test('a sent change leaves the queue', () => {
  const queue = createSyncQueue(localStorage)
  queue.add(label(A, 'Support'))
  queue.add(label(B, 'Travel'))

  queue.remove(label(A, 'Support'))

  expect(queue.all()).toEqual([label(B, 'Travel')])
  expect(createSyncQueue(localStorage).all()).toEqual([label(B, 'Travel')])
})

test('a newer change made while the older one was sent stays in the queue', () => {
  const queue = createSyncQueue(localStorage)
  queue.add(label(A, 'Support'))
  queue.add(label(A, 'Helpdesk'))

  queue.remove(label(A, 'Support'))

  expect(queue.all()).toEqual([label(A, 'Helpdesk')])
})

// A damaged queue is handled like other damaged storage: it can't be read and is never overwritten.

test('a queue whose stored JSON is damaged reads as damaged (a SyntaxError)', () => {
  localStorage.setItem(QUEUE_KEY, '[{"kind":"label"')
  const queue = createSyncQueue(localStorage)

  expect(() => queue.all()).toThrow(SyntaxError)
  expect(() => queue.has('label', A)).toThrow(SyntaxError)
})

test('a queue stored as something other than an array reads as damaged (a SyntaxError)', () => {
  localStorage.setItem(QUEUE_KEY, '{}')
  const queue = createSyncQueue(localStorage)

  expect(() => queue.all()).toThrow(SyntaxError)
  expect(() => queue.has('label', A)).toThrow(SyntaxError)
})

test.each(['[{"kind":"label"', '{}'])(
  'a damaged queue (%s) is never overwritten by adding or removing a change',
  (damaged) => {
    localStorage.setItem(QUEUE_KEY, damaged)
    const queue = createSyncQueue(localStorage)

    expect(() => queue.add(label(A, 'Support'))).toThrow(SyntaxError)
    expect(() => queue.remove(label(A, 'Support'))).toThrow(SyntaxError)

    expect(localStorage.getItem(QUEUE_KEY)).toBe(damaged)
  },
)
