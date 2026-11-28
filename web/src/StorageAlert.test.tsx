import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from './App'

const SAVE_FAILED =
  "Couldn't save your change: the browser's storage is full or blocked. Try again."
const READ_FAILED = "Couldn't read your data from the browser's storage."
const DAMAGED =
  "Couldn't read your data from the browser's storage. Nothing will be saved, so the stored data isn't overwritten."

beforeEach(() => {
  localStorage.clear()
  document.documentElement.scrollTop = 0
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** Stores one label, so an entry can be added without saving a label first. */
function storeLabel(name: string) {
  localStorage.setItem(
    'timetracker.labels',
    JSON.stringify([
      {
        id: '7f8c2a4e-1b3d-4e5f-9a6b-0c1d2e3f4a5b',
        createdAt: '2026-11-18T08:00:00.000Z',
        updatedAt: '2026-11-18T08:00:00.000Z',
        deleted: false,
        name,
        billable: true,
      },
    ]),
  )
}

/** Makes every write to localStorage fail as if the storage were full. */
function fillStorage() {
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
  })
}

const STORAGE_MESSAGES = [SAVE_FAILED, READ_FAILED, DAMAGED]

/** The app-wide storage message: the alert with one of the storage texts, or null. */
function storageMessage(): HTMLElement | null {
  return (
    screen
      .queryAllByRole('alert')
      .find((alert) =>
        STORAGE_MESSAGES.some((text) => alert.textContent?.includes(text)),
      ) ?? null
  )
}

async function findStorageMessage(): Promise<HTMLElement> {
  return waitFor(() => {
    const message = storageMessage()
    if (!message) throw new Error('there is no storage message')
    return message
  })
}

/** The text of a storage message, without a close button inside it. */
function textOf(message: HTMLElement): string {
  const close = within(message).queryByRole('button', {
    name: 'Close message',
  })
  return (message.textContent ?? '')
    .replace(close?.textContent ?? '', '')
    .trim()
}

/** The button that closes the storage message. */
function closeButton(): HTMLElement {
  return screen.getByRole('button', { name: 'Close message' })
}

/** Fills in the add row for today and clicks Add, without waiting for the entry to show. */
async function submitEntry(label: string, description: string) {
  const user = userEvent.setup()
  const form = await screen.findByRole('form', { name: 'Add entry' })
  const row = within(form)
  await user.clear(row.getByLabelText('Start'))
  await user.type(row.getByLabelText('Start'), '00:10')
  await user.clear(row.getByLabelText('End'))
  await user.type(row.getByLabelText('End'), '00:20')
  const labelField = row.getByRole('combobox', { name: 'Label' })
  // The list opens on focus; waits until it suggests the label, so the labels are loaded.
  await user.click(labelField)
  await row.findByRole('option', { name: new RegExp(`^${label}`) })
  await user.clear(labelField)
  await user.type(labelField, label)
  const descriptionField = row.getByRole('combobox', { name: 'Description' })
  await user.clear(descriptionField)
  await user.type(descriptionField, description)
  await user.click(row.getByRole('button', { name: 'Add' }))
}

test('shows no storage message while storage works', async () => {
  render(<App />)
  await screen.findByRole('form', { name: 'Add entry' })

  expect(storageMessage()).toBeNull()
})

test('a failing save shows the save message, which closes with its button', async () => {
  const user = userEvent.setup()
  storeLabel('Client')
  render(<App />)
  await screen.findByRole('form', { name: 'Add entry' })
  fillStorage()

  await submitEntry('Client', 'Review')

  const message = await findStorageMessage()
  expect(textOf(message)).toBe(SAVE_FAILED)
  expect(message).toHaveClass('msg', 'err')

  await user.click(closeButton())

  expect(storageMessage()).toBeNull()
})

test('a successful save clears the save message', async () => {
  const user = userEvent.setup()
  storeLabel('Client')
  render(<App />)
  await screen.findByRole('form', { name: 'Add entry' })
  const setItem = fillStorage()

  await submitEntry('Client', 'Review')
  await findStorageMessage()
  await user.click(closeButton())
  await submitEntry('Client', 'Review')
  expect(textOf(await findStorageMessage())).toBe(SAVE_FAILED)

  setItem.mockRestore()
  await submitEntry('Client', 'Review')

  const list = await screen.findByRole('list', { name: 'Entries' })
  expect(
    await within(list).findByRole('button', { name: /Review/ }),
  ).toBeInTheDocument()
  await waitFor(() => expect(storageMessage()).toBeNull())
  expect(
    JSON.parse(localStorage.getItem('timetracker.entries') ?? '[]'),
  ).toEqual([expect.objectContaining({ description: 'Review' })])
})

test('damaged data shows the damaged message, no days and leaves the stored data as it was', async () => {
  storeLabel('Client')
  const damaged = '[{"id": "7f8c'
  localStorage.setItem('timetracker.entries', damaged)

  render(<App />)

  expect(textOf(await findStorageMessage())).toBe(DAMAGED)
  // The overview keeps loading: no days (each day is a named section) and no add row.
  const days = screen
    .queryAllByRole('region')
    .filter((region) => region.getAttribute('aria-label') !== 'Period summary')
  expect(days).toEqual([])
  expect(screen.queryByRole('form', { name: 'Add entry' })).toBeNull()
  expect(localStorage.getItem('timetracker.entries')).toBe(damaged)
})

test('the app opens with the read message when storage is blocked', async () => {
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('Access is denied.', 'SecurityError')
  })

  render(<App />)

  expect(
    screen.getByRole('heading', { level: 1, name: 'Timetracker' }),
  ).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Overview' })).toBeInTheDocument()
  expect(textOf(await findStorageMessage())).toBe(READ_FAILED)
})

test('the close button sits next to the message, outside the announced text', async () => {
  storeLabel('Client')
  render(<App />)
  await screen.findByRole('form', { name: 'Add entry' })
  fillStorage()

  await submitEntry('Client', 'Review')

  const message = await findStorageMessage()
  const close = closeButton()
  expect(message).not.toContainElement(close)
  expect(message.parentElement).toContainElement(close)
  expect(close.closest('[role="alert"]')).toBeNull()
})

test('a repeated failure while the message shows announces it again', async () => {
  storeLabel('Client')
  render(<App />)
  await screen.findByRole('form', { name: 'Add entry' })
  const setItem = fillStorage()
  await submitEntry('Client', 'Review')
  const first = await findStorageMessage()
  const failedWrites = setItem.mock.calls.length

  await submitEntry('Client', 'Review')
  await waitFor(() =>
    expect(setItem.mock.calls.length).toBeGreaterThan(failedWrites),
  )

  await waitFor(() => expect(storageMessage()).not.toBe(first))
  const again = await findStorageMessage()
  expect(first).not.toBeInTheDocument()
  expect(textOf(again)).toBe(SAVE_FAILED)
})
