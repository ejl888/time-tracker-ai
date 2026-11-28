import { useEffect, useState } from 'react'
import type { KeyboardEvent, ReactNode, Ref } from 'react'

interface ComboboxProps<T> {
  id: string
  /** The id of the element that names the list, e.g. the field's label. */
  labelledBy: string
  value: string
  /** Called with the text as it is typed. */
  onChange: (text: string) => void
  /** The suggestions for the current text, in order; the list closes when there are none. */
  items: T[]
  /** A key per item, unique in `items`. */
  itemKey: (item: T) => string
  /** What a suggestion shows. */
  renderItem: (item: T) => ReactNode
  /** Called when a suggestion is picked. */
  onPick: (item: T) => void
  /** Whether the list opens when the field gets focus, not only once you type or press ↓. */
  openOnFocus?: boolean
  inputRef?: Ref<HTMLInputElement> | undefined
  'aria-describedby'?: string
  placeholder?: string
}

/**
 * A text field with a list of suggestions, as the prototype's `combobox()`. Typing opens the list with the first
 * suggestion active; with nothing typed none is active. ↑↓ move the active suggestion, Enter or Tab picks it and a
 * click picks one while focus stays in the field. Esc closes only an open list, so the form is not cancelled; leaving
 * the field closes it too. Once there are no suggestions the list closes, so it only opens again as you type, press ↓
 * or focus the field.
 */
export function Combobox<T>({
  id,
  labelledBy,
  value,
  onChange,
  items,
  itemKey,
  renderItem,
  onPick,
  openOnFocus = false,
  inputRef,
  'aria-describedby': describedBy,
  placeholder,
}: ComboboxProps<T>) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const listId = `${id}-list`
  const optionId = (index: number) => `${listId}-${index}`
  // Closed, not just hidden, so the list doesn't reopen by itself when suggestions come back.
  if (open && items.length === 0) close()
  const expanded = open && items.length > 0
  const activeIndex = expanded && active < items.length ? active : -1

  useEffect(() => {
    // jsdom has no scrollIntoView.
    if (activeIndex >= 0)
      document
        .getElementById(`${listId}-${activeIndex}`)
        ?.scrollIntoView?.({ block: 'nearest' })
  }, [activeIndex, expanded, listId])

  /** Opens the list for this text: the first suggestion active once something is typed. */
  function openFor(text: string) {
    setOpen(true)
    setActive(text.trim() ? 0 : -1)
  }

  function close() {
    setOpen(false)
    setActive(-1)
  }

  function pick(item: T) {
    onPick(item)
    close()
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Enter or an arrow key while composing text (IME) belongs to the composition.
    if (event.nativeEvent.isComposing) return
    if (!expanded) {
      if (event.key !== 'ArrowDown') return
      event.preventDefault()
      openFor(value)
      return
    }
    const activeItem = items[activeIndex]
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        setActive(Math.min(items.length - 1, activeIndex + 1))
        break
      case 'ArrowUp':
        event.preventDefault()
        setActive(Math.max(0, activeIndex - 1))
        break
      case 'Enter':
        if (activeItem === undefined) return
        event.preventDefault()
        pick(activeItem)
        break
      case 'Tab':
        // Focus still moves on to the next field.
        if (activeItem !== undefined) pick(activeItem)
        break
      case 'Escape':
        event.stopPropagation()
        close()
        break
    }
  }

  return (
    <>
      <input
        id={id}
        ref={inputRef}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={
          activeIndex >= 0 ? optionId(activeIndex) : undefined
        }
        aria-describedby={describedBy}
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          openFor(e.target.value)
        }}
        onFocus={() => {
          if (openOnFocus) openFor(value)
        }}
        onBlur={close}
        onKeyDown={keyDown}
      />
      <ul
        className="ac-list"
        id={listId}
        role="listbox"
        aria-labelledby={labelledBy}
        hidden={!expanded}
        // Keeps focus in the field, also on the list's scrollbar.
        onMouseDown={(e) => e.preventDefault()}
      >
        {expanded &&
          items.map((item, index) => (
            <li
              key={itemKey(item)}
              id={optionId(index)}
              role="option"
              aria-selected={index === activeIndex}
              onClick={() => pick(item)}
            >
              {renderItem(item)}
            </li>
          ))}
      </ul>
    </>
  )
}
