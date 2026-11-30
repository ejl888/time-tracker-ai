import { useState } from 'react'

/**
 * The text of a field that shows a stored value, a setter, and a setter for text that stands in for the stored
 * value (e.g. a filled-in default). While the text is untouched, i.e. equal to the shown stored value or the last
 * stand-in, it follows the stored value when that changes, e.g. after a sync; text the user changed stays.
 * Typing that exact value back counts as untouched too.
 */
export function useStoredText(stored: string) {
  const [text, setText] = useState(stored)
  const [shownStored, setShownStored] = useState(stored)
  const [untouched, setUntouched] = useState(stored)
  if (stored !== shownStored) {
    setShownStored(stored)
    setUntouched(stored)
    if (text === untouched || text === shownStored) setText(stored)
  }

  function setUntouchedText(value: string) {
    setText(value)
    setUntouched(value)
  }

  return [text, setText, setUntouchedText] as const
}
