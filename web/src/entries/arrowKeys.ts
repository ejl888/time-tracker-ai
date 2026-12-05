/** Where an arrow key goes: to another period (← →) or to the day above or below (↑ ↓). */
export interface ArrowStep {
  axis: 'period' | 'day'
  /** -1 for the previous period or the day above, 1 for the next period or the day below. */
  step: -1 | 1
}

const STEPS: Record<string, ArrowStep> = {
  ArrowLeft: { axis: 'period', step: -1 },
  ArrowRight: { axis: 'period', step: 1 },
  ArrowUp: { axis: 'day', step: -1 },
  ArrowDown: { axis: 'day', step: 1 },
}

/** The step of a key, like `ArrowLeft`; undefined for any other key. */
export function arrowStep(key: string): ArrowStep | undefined {
  return Object.hasOwn(STEPS, key) ? STEPS[key] : undefined
}

/** The elements whose arrow keys move the caret or change a value. */
const EDITABLE =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"])'

/** The places whose arrow keys stay their own: fields, forms like the entry editor, and the phone menu. */
const OWN_KEYS = `${EDITABLE}, form, .menu`

/** Whether a keydown is left alone: with a modifier, already handled, or pressed in a field, form or the menu. */
export function ignoresArrows(event: KeyboardEvent): boolean {
  const modified =
    event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
  const owned =
    event.target instanceof Element && event.target.closest(OWN_KEYS) !== null
  return modified || event.defaultPrevented || owned
}
