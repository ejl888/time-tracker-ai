import { act, renderHook } from '@testing-library/react'
import { expect, test } from 'vitest'
import { useStoredText } from './useStoredText.ts'

// The text of a field that shows a stored value: untouched text follows the stored value
// when it changes, e.g. after a sync; text the user changed stays (#68).

/** Renders the hook for `stored`; `rerender` shows it a new stored value. */
function renderStoredText(stored: string) {
  const { result, rerender } = renderHook(
    ({ stored }: { stored: string }) => useStoredText(stored),
    { initialProps: { stored } },
  )
  return {
    text: () => result.current[0],
    setText: (value: string) => act(() => result.current[1](value)),
    setUntouchedText: (value: string) => act(() => result.current[2](value)),
    storedBecomes: (stored: string) => rerender({ stored }),
  }
}

test('shows the stored value and follows a new one while untouched', () => {
  const field = renderStoredText('')
  expect(field.text()).toBe('')

  field.storedBecomes('32:00')

  expect(field.text()).toBe('32:00')
})

test('keeps text the user changed when the stored value changes', () => {
  const field = renderStoredText('')
  field.setText('x')

  field.storedBecomes('32:00')

  expect(field.text()).toBe('x')
})

test('replaces a stand-in text when the stored value changes', () => {
  const field = renderStoredText('')
  field.setUntouchedText('36:00')
  expect(field.text()).toBe('36:00')

  field.storedBecomes('32:00')

  expect(field.text()).toBe('32:00')
})

test('follows a new stored value after the text went from a stand-in back to the stored value', () => {
  const field = renderStoredText('')
  field.setUntouchedText('36:00')
  // E.g. Escape, or clearing the stand-in by hand: the text is the shown stored value again.
  field.setText('')

  field.storedBecomes('32:00')

  expect(field.text()).toBe('32:00')
})
