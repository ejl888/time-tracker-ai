import { afterEach, expect, test } from 'vitest'
import { arrowStep, ignoresArrows } from './arrowKeys.ts'

// The arrow keys on the Entries page: ← → go to another period, ↑ ↓ to the day above or below (#79).

test('← and → go to the previous and the next period', () => {
  expect(arrowStep('ArrowLeft')).toEqual({ axis: 'period', step: -1 })
  expect(arrowStep('ArrowRight')).toEqual({ axis: 'period', step: 1 })
})

test('↑ and ↓ go to the day above and below', () => {
  expect(arrowStep('ArrowUp')).toEqual({ axis: 'day', step: -1 })
  expect(arrowStep('ArrowDown')).toEqual({ axis: 'day', step: 1 })
})

test('other keys do nothing', () => {
  expect(arrowStep('Enter')).toBeUndefined()
  expect(arrowStep('a')).toBeUndefined()
  expect(arrowStep('Home')).toBeUndefined()
})

afterEach(() => {
  document.body.replaceChildren()
})

/** Adds an element to the page, from HTML like `<input>`, and returns it. */
function element(html: string): Element {
  const template = document.createElement('template')
  template.innerHTML = html
  const found = template.content.firstElementChild
  if (!found) throw new Error(`no element in ${html}`)
  document.body.append(found)
  return found
}

/** Whether a keydown on the target is ignored, asked while the event is dispatched there. */
function ignoredOn(
  target: EventTarget,
  init: KeyboardEventInit = {},
  { prevented = false } = {},
): boolean {
  const event = new KeyboardEvent('keydown', {
    key: 'ArrowDown',
    bubbles: true,
    cancelable: true,
    ...init,
  })
  let ignored: boolean | undefined
  const listener = (e: Event) => {
    if (prevented) e.preventDefault()
    ignored = ignoresArrows(e as KeyboardEvent)
  }
  target.addEventListener('keydown', listener)
  try {
    target.dispatchEvent(event)
  } finally {
    target.removeEventListener('keydown', listener)
  }
  if (ignored === undefined) throw new Error('the keydown was not dispatched')
  return ignored
}

test('a plain arrow key on the page is not ignored', () => {
  expect(ignoredOn(document)).toBe(false)
  expect(ignoredOn(document.body)).toBe(false)
})

test('an arrow key with Alt, Ctrl, Cmd or Shift is ignored', () => {
  expect(ignoredOn(document, { altKey: true })).toBe(true)
  expect(ignoredOn(document, { ctrlKey: true })).toBe(true)
  expect(ignoredOn(document, { metaKey: true })).toBe(true)
  expect(ignoredOn(document, { shiftKey: true })).toBe(true)
})

test('an arrow key that something else already handled is ignored', () => {
  expect(ignoredOn(document, {}, { prevented: true })).toBe(true)
})

test('an arrow key in a field is ignored', () => {
  expect(ignoredOn(element('<input type="time">'))).toBe(true)
  expect(ignoredOn(element('<input type="text">'))).toBe(true)
  expect(ignoredOn(element('<textarea></textarea>'))).toBe(true)
  expect(ignoredOn(element('<select><option>One</option></select>'))).toBe(true)
})

test('an arrow key in editable content is ignored, also inside it', () => {
  expect(ignoredOn(element('<div contenteditable="true">Text</div>'))).toBe(
    true,
  )
  const inside = element('<div contenteditable="true"><span>Text</span></div>')
  const span = inside.querySelector('span')
  if (!span) throw new Error('no span')
  expect(ignoredOn(span)).toBe(true)
})

test('a button not in a form is not ignored', () => {
  expect(ignoredOn(element('<button type="button">Open</button>'))).toBe(false)
})

test('an arrow key on a button in a form is ignored, like Save in the entry editor', () => {
  const form = element(
    '<form><div><button type="submit">Save</button></div></form>',
  )
  const button = form.querySelector('button')
  if (!button) throw new Error('no button')
  expect(ignoredOn(button)).toBe(true)
})

test('an arrow key in the phone menu is ignored', () => {
  const menu = element(
    '<div class="menu"><button type="button">Entries</button></div>',
  )
  const button = menu.querySelector('button')
  if (!button) throw new Error('no button')
  expect(ignoredOn(button)).toBe(true)
})

test('a repeated arrow key is not ignored; the page decides which repeats to skip', () => {
  expect(ignoredOn(document, { repeat: true })).toBe(false)
  expect(ignoredOn(document, { key: 'ArrowLeft', repeat: true })).toBe(false)
})
