/** The way the days slide in after going to another period. */
export type Slide = 'next' | 'prev'

/** The slide for going one period forward (1) or back (-1). */
export function slideOf(step: -1 | 1): Slide {
  return step === 1 ? 'next' : 'prev'
}

/** Where and when a touch started or ended, in pixels and milliseconds. */
export interface TouchPoint {
  x: number
  y: number
  time: number
}

/** The shortest horizontal distance that counts as a swipe. */
const MIN_DISTANCE = 60
/** How many times wider than tall a swipe must at least be. */
const MIN_RATIO = 1.5
/** A swipe must end before this many milliseconds. */
const MAX_DURATION = 700

/** The period a touch goes to: 1 for a swipe to the left (next), -1 to the right (previous), else undefined. */
export function swipeStep(
  start: TouchPoint,
  end: TouchPoint,
): -1 | 1 | undefined {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const swiped =
    Math.abs(dx) >= MIN_DISTANCE &&
    Math.abs(dx) >= MIN_RATIO * Math.abs(dy) &&
    end.time - start.time < MAX_DURATION
  if (!swiped) return undefined
  return dx < 0 ? 1 : -1
}
