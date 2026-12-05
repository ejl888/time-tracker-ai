import { useEffect, useEffectEvent } from 'react'
import type { ArrowStep } from './arrowKeys.ts'
import { arrowStep, ignoresArrows } from './arrowKeys.ts'

/**
 * Calls `onStep` for an arrow key pressed on the page, unless it is pressed in a field, form or the
 * menu, held with a modifier or already handled. A held ← or → doesn't repeat, so it goes one period.
 * `onStep` returns whether it stepped; only then the key calls `preventDefault`, so it doesn't also
 * scroll, while at an edge the page still scrolls.
 */
export function useArrowKeys(
  onStep: (axis: ArrowStep['axis'], step: ArrowStep['step']) => boolean,
) {
  const step = useEffectEvent(onStep)

  useEffect(() => {
    function keyDown(event: KeyboardEvent) {
      const arrow = arrowStep(event.key)
      if (arrow === undefined || ignoresArrows(event)) return
      if (event.repeat && arrow.axis === 'period') return
      if (step(arrow.axis, arrow.step)) event.preventDefault()
    }
    document.addEventListener('keydown', keyDown)
    return () => document.removeEventListener('keydown', keyDown)
  }, [])
}
