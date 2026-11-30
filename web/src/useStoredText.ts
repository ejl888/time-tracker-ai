import { useState } from 'react'

/**
 * The text of a field that shows a stored value, and its setter. While the text is the one shown for the stored
 * value, it follows that value when the value changes, e.g. after a sync; text the user changed stays.
 */
export function useStoredText(stored: string) {
  const [text, setText] = useState(stored)
  const [shownStored, setShownStored] = useState(stored)
  if (stored !== shownStored) {
    setShownStored(stored)
    if (text === shownStored) setText(stored)
  }
  return [text, setText] as const
}
