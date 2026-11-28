import type { TouchEvent } from 'react'
import { useRef } from 'react'
import type { TouchPoint } from './swipe.ts'
import { swipeStep } from './swipe.ts'

/**
 * Touch handlers that call `onStep` for a one-finger swipe that doesn't start in a form or on a
 * zoomed-in page. They never call `preventDefault`, so scrolling is never blocked.
 */
export function useSwipe(onStep: (step: -1 | 1) => void) {
  const start = useRef<TouchPoint | undefined>(undefined)

  function onTouchStart(event: TouchEvent) {
    const inForm =
      event.target instanceof Element && event.target.closest('form') !== null
    // A zoomed-in page pans with one finger, so that is no swipe.
    const zoomed = (window.visualViewport?.scale ?? 1) > 1
    const touch = event.touches[0]
    start.current =
      event.touches.length === 1 && !inForm && !zoomed
        ? { x: touch.clientX, y: touch.clientY, time: Date.now() }
        : undefined
  }

  function onTouchEnd(event: TouchEvent) {
    const touch = event.changedTouches[0]
    const from = start.current
    start.current = undefined
    if (from === undefined || touch === undefined) return
    const step = swipeStep(from, {
      x: touch.clientX,
      y: touch.clientY,
      time: Date.now(),
    })
    if (step === undefined) return
    // Take focus away like tapping an arrow does, so a field being typed in saves on blur first.
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur()
    onStep(step)
  }

  function onTouchCancel() {
    start.current = undefined
  }

  return { onTouchStart, onTouchEnd, onTouchCancel }
}
