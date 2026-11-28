import { expect, test } from 'vitest'
import { swipeStep } from './swipe.ts'

// Which way a touch went from touchstart to touchend: a quick horizontal swipe goes to another period (US-19).

/** A touch at (200, 300) at 10 s, and where and when it ended. */
function step(dx: number, dy: number, ms: number) {
  const start = { x: 200, y: 300, time: 10_000 }
  return swipeStep(start, { x: 200 + dx, y: 300 + dy, time: 10_000 + ms })
}

test('a swipe to the left goes to the next period', () => {
  expect(step(-100, 0, 200)).toBe(1)
})

test('a swipe to the right goes to the previous period', () => {
  expect(step(100, 0, 200)).toBe(-1)
})

test('a swipe of 60px counts, of 59px not', () => {
  expect(step(-60, 0, 200)).toBe(1)
  expect(step(60, 0, 200)).toBe(-1)
  expect(step(-59, 0, 200)).toBeUndefined()
  expect(step(59, 0, 200)).toBeUndefined()
})

test('a swipe of 699ms counts, of 700ms or more not', () => {
  expect(step(-100, 0, 699)).toBe(1)
  expect(step(100, 0, 699)).toBe(-1)
  expect(step(-100, 0, 700)).toBeUndefined()
  expect(step(100, 0, 700)).toBeUndefined()
  expect(step(100, 0, 2000)).toBeUndefined()
})

test('a swipe 1.5 times as wide as tall counts, a steeper one not', () => {
  expect(step(-90, 60, 200)).toBe(1)
  expect(step(90, -60, 200)).toBe(-1)
  expect(step(-90, 61, 200)).toBeUndefined()
  expect(step(90, -61, 200)).toBeUndefined()
})

test('a vertical scroll or a tap is no swipe', () => {
  expect(step(0, 200, 200)).toBeUndefined()
  expect(step(10, -200, 200)).toBeUndefined()
  expect(step(0, 0, 100)).toBeUndefined()
})
