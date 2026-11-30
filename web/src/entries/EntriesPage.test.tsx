import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Temporal } from 'temporal-polyfill'
import { afterEach, expect, test, vi } from 'vitest'
import { fixedClock } from '../domain/clock.ts'
import { createContractService } from '../domain/contracts.ts'
import {
  createEntryService,
  endTimeOf,
  startTimeOf,
} from '../domain/entries.ts'
import { createLabelService } from '../domain/labels.ts'
import type {
  Contract,
  Entry,
  ExpectedHours,
  Label,
} from '../domain/records.ts'
import { InMemoryRepository } from '../domain/repository.ts'
import type { Repository } from '../domain/repository.ts'
import { ReportingRepository } from '../storage/reportingRepository.ts'
import { createStorageStatus } from '../storage/storageStatus.ts'
import { formatEndTime, formatTime } from '../domain/timeText.ts'
import { AddEntryRow } from './AddEntryRow.tsx'
import { EntriesPage } from './EntriesPage.tsx'

const timeZone = 'Europe/Amsterdam'
// Wednesday 18 November 2026, 12:00 in Amsterdam.
const clock = fixedClock(Temporal.Instant.from('2026-11-18T11:00:00Z'))

interface SeedEntry {
  date: string
  start: string
  end: string
  label: string
  description?: string
}

/**
 * Renders the page on in-memory services, seeded with these labels and
 * entries. Entries refer to their label by name. The labels named in
 * `deletedLabels` are deleted after seeding, before the page renders.
 */
async function renderPage(
  seedLabels: { name: string; billable: boolean }[] = [],
  seedEntries: SeedEntry[] = [],
  deletedLabels: string[] = [],
) {
  const entryRepository = new InMemoryRepository<Entry>()
  const labels = createLabelService(
    new InMemoryRepository<Label>(),
    entryRepository,
    clock,
  )
  const entries = createEntryService(entryRepository, clock)
  const ids = new Map<string, string>()
  for (const { name, billable } of seedLabels) {
    const created = await labels.create(name, { billable })
    if (!created.ok) throw new Error(`could not seed label ${name}`)
    ids.set(name, created.value.id)
  }
  for (const seed of seedEntries) {
    const added = await entries.add({
      date: Temporal.PlainDate.from(seed.date),
      start: Temporal.PlainTime.from(seed.start),
      end: Temporal.PlainTime.from(seed.end),
      labelId: ids.get(seed.label) ?? '',
      description: seed.description ?? '',
      timeZone,
    })
    if (!added.ok) throw new Error(`could not seed entry: ${added.error}`)
  }
  for (const name of deletedLabels) {
    const removed = await labels.remove(ids.get(name) ?? '')
    if (!removed.ok) throw new Error(`could not delete label ${name}`)
  }
  const contracts = createContractService(
    new InMemoryRepository<Contract>(),
    new InMemoryRepository<ExpectedHours>(),
    clock,
  )
  const page = (syncRevision: number) => (
    <EntriesPage
      syncRevision={syncRevision}
      entries={entries}
      labels={labels}
      contracts={contracts}
      clock={clock}
      timeZone={timeZone}
    />
  )
  const { rerender } = render(page(0))
  await screen.findByRole('heading', { level: 3 })
  return {
    user: userEvent.setup(),
    entries,
    labels,
    ids,
    /** Shows the page as after a sync that stored records from another device. */
    syncedTo: (syncRevision: number) => rerender(page(syncRevision)),
  }
}

/**
 * The read-only row of a listed entry: a button whose text starts with the
 * time, like "09:00–10:30". None while that entry's editor is open.
 */
function rowButton(item: HTMLElement) {
  return within(item).queryByRole('button', { name: /^\d\d:\d\d–/ })
}

/**
 * The entries in the list, in order, as shown in each read-only row. The row
 * button holds, in order, the time, the duration, the description ("—" when
 * empty, maybe followed by "· overlaps") and the label chip. An entry whose
 * editor is open has `open: true` and empty texts.
 */
function listedEntries() {
  const list = screen.queryByRole('list', { name: 'Entries' })
  if (!list) return []
  return within(list)
    .queryAllByRole('listitem')
    .map((item) => {
      const button = rowButton(item)
      if (!button) {
        return {
          start: '',
          end: '',
          label: '',
          description: '',
          open: true,
          item,
        }
      }
      const [time = '', , description = '', label = ''] = Array.from(
        button.children,
      ).map((part) => part.textContent ?? '')
      const [start = '', end = ''] = time.split('–')
      const shown = description.replace(/\s*· overlaps$/, '').trim()
      return {
        start,
        end,
        label: label.trim(),
        description: shown === '—' ? '' : shown,
        open: false,
        item,
      }
    })
}

/** Clicks an entry's row and returns queries inside its editor. */
async function openEntry(
  user: ReturnType<typeof userEvent.setup>,
  item: HTMLElement,
) {
  const button = rowButton(item)
  if (!button) throw new Error('the entry has no read-only row to click')
  await user.click(button)
  return within(await within(item).findByRole('form', { name: 'Edit entry' }))
}

/** Whether an entry editor is shown anywhere on the page. */
function editorShown() {
  return screen.queryByRole('form', { name: 'Edit entry' }) !== null
}

/** Waits until the list shows this many entries and returns them. */
async function findEntries(count: number) {
  await screen.findByRole('list', { name: 'Entries' })
  const found = listedEntries()
  expect(found).toHaveLength(count)
  return found
}

const workLabels = [
  { name: 'Client', billable: true },
  { name: 'Admin', billable: false },
]

test("shows today's date and today's entries in time order", async () => {
  await renderPage(workLabels, [
    {
      date: '2026-11-18',
      start: '13:00',
      end: '14:30',
      label: 'Client',
      description: 'Meeting',
    },
    {
      date: '2026-11-18',
      start: '09:00',
      end: '10:00',
      label: 'Admin',
      description: 'Email',
    },
    { date: '2026-11-17', start: '08:00', end: '09:00', label: 'Client' },
  ])

  expect(
    screen.getByRole('heading', { name: 'Wednesday 18 November 2026' }),
  ).toBeInTheDocument()
  const [first, second] = await findEntries(2)
  expect(first).toMatchObject({
    start: '09:00',
    end: '10:00',
    label: 'Admin',
    description: 'Email',
  })
  expect(within(first.item).getByText('1:00')).toBeInTheDocument()
  expect(second).toMatchObject({
    start: '13:00',
    end: '14:30',
    label: 'Client',
    description: 'Meeting',
  })
  expect(within(second.item).getByText('1:30')).toBeInTheDocument()
})

test('shows the worked hours of the day, counting only billable labels', async () => {
  await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:00', label: 'Client' },
    { date: '2026-11-18', start: '10:00', end: '10:30', label: 'Admin' },
    { date: '2026-11-17', start: '09:00', end: '12:00', label: 'Client' },
  ])

  await findEntries(2)
  expect(screen.getByText('1:00 worked')).toBeInTheDocument()
})

test('opens another day and today again', async () => {
  const { user } = await renderPage(workLabels, [
    {
      date: '2026-11-18',
      start: '09:00',
      end: '10:00',
      label: 'Client',
      description: 'Today',
    },
    {
      date: '2026-11-17',
      start: '11:00',
      end: '12:00',
      label: 'Admin',
      description: 'Yesterday',
    },
  ])
  await findEntries(1)

  await user.click(
    screen.getByRole('button', { name: 'Open Tuesday 17 November' }),
  )

  expect(
    await screen.findByRole('heading', { name: 'Tuesday 17 November 2026' }),
  ).toBeInTheDocument()
  const [yesterday] = await findEntries(1)
  expect(yesterday).toMatchObject({
    start: '11:00',
    end: '12:00',
    label: 'Admin',
    description: 'Yesterday',
  })
  expect(screen.getByText('0:00 worked')).toBeInTheDocument()

  await user.click(
    screen.getByRole('button', { name: 'Open Wednesday 18 November' }),
  )

  expect(
    await screen.findByRole('heading', { name: 'Wednesday 18 November 2026' }),
  ).toBeInTheDocument()
  await findEntries(1)
  expect(listedEntries()[0]).toMatchObject({ description: 'Today' })
})

test('returns to today from an earlier day', async () => {
  const { user } = await renderPage(workLabels, [
    {
      date: '2026-11-18',
      start: '09:00',
      end: '10:00',
      label: 'Client',
      description: 'Today',
    },
  ])
  await findEntries(1)

  await user.click(
    screen.getByRole('button', { name: 'Open Monday 16 November' }),
  )
  expect(
    await screen.findByRole('heading', { name: 'Monday 16 November 2026' }),
  ).toBeInTheDocument()

  await user.click(
    screen.getByRole('button', { name: 'Open Wednesday 18 November' }),
  )

  expect(
    await screen.findByRole('heading', { name: 'Wednesday 18 November 2026' }),
  ).toBeInTheDocument()
  await findEntries(1)
  expect(listedEntries()[0]).toMatchObject({ description: 'Today' })
  expect(screen.getByRole('button', { name: 'Next week' })).toBeDisabled()
})

test('warns when entries of the day overlap', async () => {
  await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
    { date: '2026-11-18', start: '10:00', end: '11:00', label: 'Admin' },
  ])

  await findEntries(2)
  expect(screen.getByRole('status')).toHaveTextContent('Some entries overlap')
})

test('shows no overlap warning for adjacent entries', async () => {
  await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:00', label: 'Client' },
    { date: '2026-11-18', start: '10:00', end: '11:00', label: 'Admin' },
  ])

  await findEntries(2)
  expect(screen.queryByText('Some entries overlap')).not.toBeInTheDocument()
})

test('shows "No entries" for a day without entries', async () => {
  await renderPage(workLabels, [
    { date: '2026-11-17', start: '09:00', end: '10:00', label: 'Client' },
  ])

  expect(await screen.findByText('No entries')).toBeInTheDocument()
  expect(listedEntries()).toEqual([])
  expect(screen.getByText('0:00 worked')).toBeInTheDocument()
})

test('shows an entry ending at midnight as ending at 24:00', async () => {
  await renderPage(workLabels, [
    { date: '2026-11-18', start: '22:00', end: '00:00', label: 'Client' },
  ])

  const [entry] = await findEntries(1)
  expect(entry).toMatchObject({ start: '22:00', end: '24:00' })
  expect(within(entry.item).getByText('2:00')).toBeInTheDocument()
})

/** Queries inside the add row, whose fields have the same names as a row's. */
function addForm() {
  return within(screen.getByRole('form', { name: 'Add entry' }))
}

interface AddInput {
  start?: string
  end?: string
  label?: string
  description?: string
}

/** Fills in the add row; fields left out stay as they are. */
async function fillAddForm(
  user: ReturnType<typeof userEvent.setup>,
  { start, end, label, description }: AddInput,
) {
  const form = await screen.findByRole('form', { name: 'Add entry' })
  const row = within(form)
  if (start !== undefined) {
    await user.clear(row.getByLabelText('Start'))
    await user.type(row.getByLabelText('Start'), start)
  }
  if (end !== undefined) {
    await user.clear(row.getByLabelText('End'))
    await user.type(row.getByLabelText('End'), end)
  }
  if (label !== undefined) {
    // Clears Label and types the label's name; an empty label only clears it.
    const field = row.getByRole('combobox', { name: 'Label' })
    await user.clear(field)
    if (label) await user.type(field, label)
  }
  if (description !== undefined) {
    await user.clear(row.getByRole('combobox', { name: 'Description' }))
    await user.type(
      row.getByRole('combobox', { name: 'Description' }),
      description,
    )
  }
}

/** Fills in the add row and clicks "Add". */
async function addEntry(
  user: ReturnType<typeof userEvent.setup>,
  input: AddInput,
) {
  await fillAddForm(user, input)
  await user.click(addForm().getByRole('button', { name: 'Add' }))
}

test('adds an entry in time order, updates the worked hours and prefills the add row', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:00', label: 'Client' },
    { date: '2026-11-18', start: '15:00', end: '16:00', label: 'Admin' },
  ])
  await findEntries(2)
  expect(screen.getByText('1:00 worked')).toBeInTheDocument()
  expect(addForm().getByRole('combobox', { name: 'Label' })).toHaveValue('')

  await addEntry(user, {
    start: '13:00',
    end: '14:30',
    label: 'Client',
    description: 'Review',
  })

  expect(await screen.findByText('2:30 worked')).toBeInTheDocument()
  const found = await findEntries(3)
  expect(found.map(({ start, end }) => `${start}-${end}`)).toEqual([
    '09:00-10:00',
    '13:00-14:30',
    '15:00-16:00',
  ])
  expect(found[1]).toMatchObject({ label: 'Client', description: 'Review' })
  // The add row comes after the list.
  expect(
    screen
      .getByRole('list', { name: 'Entries' })
      .compareDocumentPosition(
        screen.getByRole('form', { name: 'Add entry' }),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  expect(addForm().getByLabelText('Start')).toHaveValue('16:00')
  expect(addForm().getByLabelText('End')).toHaveValue('16:00')
  expect(addForm().getByRole('combobox', { name: 'Label' })).toHaveValue('')
  expect(addForm().getByRole('combobox', { name: 'Description' })).toHaveValue(
    '',
  )
  expect(addForm().queryByRole('alert')).not.toBeInTheDocument()
})

test('adds an entry when Enter is pressed in a field', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')

  await fillAddForm(user, {
    start: '13:00',
    end: '14:30',
    label: 'Client',
    description: 'Review',
  })
  await user.type(
    addForm().getByRole('combobox', { name: 'Description' }),
    '{Enter}',
  )

  const [entry] = await findEntries(1)
  expect(entry).toMatchObject({
    start: '13:00',
    end: '14:30',
    label: 'Client',
    description: 'Review',
  })
})

test('rejects an incomplete time', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')

  await addEntry(user, { start: '9', end: '10:00', label: 'Client' })

  expect(await addForm().findByRole('alert')).toHaveTextContent(
    'Enter a time as HH:MM',
  )
  expect(addForm().getByLabelText('Start')).toHaveValue('')
  expect(addForm().getByLabelText('End')).toHaveValue('10:00')
  expect(screen.getByText('No entries')).toBeInTheDocument()
  expect(listedEntries()).toEqual([])
})

test('rejects an end that is not after the start', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')

  await addEntry(user, { start: '10:00', end: '09:30', label: 'Client' })

  expect(await addForm().findByRole('alert')).toHaveTextContent(
    "End must be after start; an entry can't run past midnight, so split it",
  )
  expect(screen.getByText('No entries')).toBeInTheDocument()
  expect(listedEntries()).toEqual([])
})

test('rejects an entry without a label', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')

  await addEntry(user, { start: '09:00', end: '10:00' })

  expect(await addForm().findByRole('alert')).toHaveTextContent('Pick a label')
  expect(screen.getByText('No entries')).toBeInTheDocument()
  expect(listedEntries()).toEqual([])
})

test('accepts 00:00 as the end, meaning midnight', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')

  await addEntry(user, { start: '22:00', end: '00:00', label: 'Client' })

  const [entry] = await findEntries(1)
  expect(entry).toMatchObject({ start: '22:00', end: '24:00' })
  expect(within(entry.item).getByText('2:00')).toBeInTheDocument()
})

test('Start and End in the add row are time pickers in steps of 15 minutes', async () => {
  await renderPage(workLabels)
  await screen.findByText('No entries')

  for (const name of ['Start', 'End']) {
    const field = addForm().getByLabelText(name)
    expect(field).toHaveAttribute('type', 'time')
    expect(field).toHaveAttribute('step', '900')
  }
})

test('adds an entry to the day shown', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')
  await user.click(
    screen.getByRole('button', { name: 'Open Tuesday 17 November' }),
  )
  expect(
    await screen.findByRole('heading', { name: 'Tuesday 17 November 2026' }),
  ).toBeInTheDocument()
  await screen.findByText('No entries')

  await addEntry(user, {
    start: '09:00',
    end: '10:00',
    label: 'Client',
    description: 'Yesterday',
  })

  const [entry] = await findEntries(1)
  expect(entry).toMatchObject({ description: 'Yesterday' })
  await user.click(
    screen.getByRole('button', { name: 'Open Wednesday 18 November' }),
  )
  expect(
    await screen.findByRole('heading', { name: 'Wednesday 18 November 2026' }),
  ).toBeInTheDocument()
  expect(await screen.findByText('No entries')).toBeInTheDocument()
})

test('warns when an added entry overlaps another', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  expect(screen.queryByText('Some entries overlap')).not.toBeInTheDocument()

  await addEntry(user, { start: '10:00', end: '11:00', label: 'Admin' })

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Some entries overlap',
  )
  await findEntries(2)
})

test('clears an earlier message after a successful add', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')
  await addEntry(user, { start: '09:00', end: '10:00' })
  expect(await addForm().findByRole('alert')).toHaveTextContent('Pick a label')

  await addEntry(user, { label: 'Client' })

  await findEntries(1)
  expect(addForm().queryByRole('alert')).not.toBeInTheDocument()
})

afterEach(() => {
  vi.restoreAllMocks()
})

const today = Temporal.PlainDate.from('2026-11-18')

/** The entries of today in the service, as start-end, label id and description. */
async function savedEntries(entries: ReturnType<typeof createEntryService>) {
  return (await entries.on(today)).map((entry) => ({
    time: `${formatTime(startTimeOf(entry))}-${formatEndTime(endTimeOf(entry))}`,
    labelId: entry.labelId,
    description: entry.description,
  }))
}

const twoEntries: SeedEntry[] = [
  {
    date: '2026-11-18',
    start: '09:00',
    end: '10:00',
    label: 'Client',
    description: 'Email',
  },
  {
    date: '2026-11-18',
    start: '15:00',
    end: '16:00',
    label: 'Admin',
    description: 'Filing',
  },
]

test("clicking a row opens the editor with that entry's values and focus on Description", async () => {
  const { user } = await renderPage(workLabels, twoEntries)
  const [first, second] = await findEntries(2)

  const editor = await openEntry(user, first.item)

  expect(editor.getByLabelText('Start')).toHaveValue('09:00')
  expect(editor.getByLabelText('End')).toHaveValue('10:00')
  expect(editor.getByRole('combobox', { name: 'Label' })).toHaveDisplayValue(
    'Client',
  )
  const description = editor.getByRole('combobox', { name: 'Description' })
  expect(description).toHaveValue('Email')
  expect(description).toHaveFocus()
  for (const name of ['Save', 'Cancel', 'Delete']) {
    expect(editor.getByRole('button', { name })).toBeInTheDocument()
  }
  expect(editor.getByText('Enter saves · Esc cancels')).toBeInTheDocument()
  expect(rowButton(first.item)).not.toBeInTheDocument()
  expect(
    within(second.item).queryByRole('form', { name: 'Edit entry' }),
  ).not.toBeInTheDocument()
  expect(listedEntries()[1]).toMatchObject({
    start: '15:00',
    end: '16:00',
    label: 'Admin',
    description: 'Filing',
    open: false,
  })
})

test('Start and End in the editor are time pickers in steps of 15 minutes', async () => {
  const { user } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)

  const editor = await openEntry(user, first.item)

  for (const name of ['Start', 'End']) {
    const field = editor.getByLabelText(name)
    expect(field).toHaveAttribute('type', 'time')
    expect(field).toHaveAttribute('step', '900')
  }
})

test('the editor of an entry ending at midnight shows End as 00:00 and saving it unchanged keeps it ending at midnight', async () => {
  const { user, entries } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '22:00', end: '00:00', label: 'Client' },
  ])
  const [entry] = await findEntries(1)
  const before = await savedEntries(entries)
  expect(before[0].time).toBe('22:00-24:00')

  const editor = await openEntry(user, entry.item)

  expect(editor.getByLabelText('End')).toHaveValue('00:00')

  await user.click(editor.getByRole('button', { name: 'Save' }))

  await waitFor(() => expect(editorShown()).toBe(false))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(listedEntries()[0]).toMatchObject({ start: '22:00', end: '24:00' })
  expect(await savedEntries(entries)).toEqual(before)
})

test('clicking another row closes the first editor and discards its changes', async () => {
  const { user, entries } = await renderPage(workLabels, twoEntries)
  const [first, second] = await findEntries(2)
  const before = await savedEntries(entries)
  const firstEditor = await openEntry(user, first.item)
  const end = firstEditor.getByLabelText('End')
  await user.clear(end)
  await user.type(end, '11:15')

  const secondEditor = await openEntry(user, second.item)

  expect(secondEditor.getByLabelText('Start')).toHaveValue('15:00')
  expect(screen.getAllByRole('form', { name: 'Edit entry' })).toHaveLength(1)
  expect(listedEntries()[0]).toMatchObject({
    start: '09:00',
    end: '10:00',
    open: false,
  })
  expect(screen.getByText('1:00 worked')).toBeInTheDocument()
  expect(await savedEntries(entries)).toEqual(before)
})

test('Cancel closes the editor without saving', async () => {
  const { user, entries } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  const before = await savedEntries(entries)
  const editor = await openEntry(user, first.item)
  const description = editor.getByRole('combobox', { name: 'Description' })
  await user.clear(description)
  await user.type(description, 'Review')

  await user.click(editor.getByRole('button', { name: 'Cancel' }))

  expect(editorShown()).toBe(false)
  expect(listedEntries()[0]).toMatchObject({ description: 'Email' })
  expect(await savedEntries(entries)).toEqual(before)
  expect(
    await screen.findByRole('form', { name: 'Add entry' }),
  ).toBeInTheDocument()
})

test("changes an entry's end with Enter and updates its duration and the worked hours", async () => {
  const { user, entries, ids } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  expect(screen.getByText('1:00 worked')).toBeInTheDocument()
  const editor = await openEntry(user, first.item)
  const end = editor.getByLabelText('End')

  await user.clear(end)
  await user.type(end, '11:15{Enter}')

  expect(await within(first.item).findByText('2:15')).toBeInTheDocument()
  expect(await screen.findByText('2:15 worked')).toBeInTheDocument()
  expect(editorShown()).toBe(false)
  expect(listedEntries()[0]).toMatchObject({ end: '11:15' })
  expect(await savedEntries(entries)).toEqual([
    { time: '09:00-11:15', labelId: ids.get('Client'), description: 'Email' },
    { time: '15:00-16:00', labelId: ids.get('Admin'), description: 'Filing' },
  ])
})

test("changes an entry's end with the Save button", async () => {
  const { user, entries } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  const before = await savedEntries(entries)
  const editor = await openEntry(user, first.item)
  const end = editor.getByLabelText('End')

  await user.clear(end)
  await user.type(end, '11:15')
  // Leaving the field no longer saves.
  await user.tab()
  expect(screen.getByText('1:00 worked')).toBeInTheDocument()
  expect(await savedEntries(entries)).toEqual(before)
  await user.click(editor.getByRole('button', { name: 'Save' }))

  expect(await screen.findByText('2:15 worked')).toBeInTheDocument()
  await waitFor(async () =>
    expect((await savedEntries(entries))[0].time).toBe('09:00-11:15'),
  )
  expect(editorShown()).toBe(false)
})

test("changes an entry's description with the Save button", async () => {
  const { user, entries } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  const editor = await openEntry(user, first.item)
  const description = editor.getByRole('combobox', { name: 'Description' })

  await user.clear(description)
  await user.type(description, 'Review')
  await user.click(editor.getByRole('button', { name: 'Save' }))

  await waitFor(async () =>
    expect((await savedEntries(entries))[0].description).toBe('Review'),
  )
  await waitFor(() =>
    expect(listedEntries()[0]).toMatchObject({ description: 'Review' }),
  )
  expect((await savedEntries(entries))[1].description).toBe('Filing')
})

test('Esc closes the editor and saves nothing', async () => {
  const { user, entries } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  const before = await savedEntries(entries)
  const editor = await openEntry(user, first.item)
  const end = editor.getByLabelText('End')

  await user.clear(end)
  await user.type(end, '11:15')
  expect(end).toHaveValue('11:15')
  await user.keyboard('{Escape}')

  expect(editorShown()).toBe(false)
  expect(listedEntries()[0]).toMatchObject({ end: '10:00' })
  expect(screen.getByText('1:00 worked')).toBeInTheDocument()
  expect(await savedEntries(entries)).toEqual(before)
  const reopened = await openEntry(user, first.item)
  expect(reopened.getByLabelText('End')).toHaveValue('10:00')
})

test('rejects an incomplete changed time in the editor', async () => {
  const { user, entries } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  const before = await savedEntries(entries)
  const editor = await openEntry(user, first.item)
  const end = editor.getByLabelText('End')

  await user.clear(end)
  await user.type(end, '9{Enter}')

  expect(await editor.findByRole('alert')).toHaveTextContent(
    'Enter a time as HH:MM',
  )
  expect(editor.getByLabelText('End')).toHaveValue('')
  // The message shows only in this editor.
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(await savedEntries(entries)).toEqual(before)
})

test('rejects a changed end that is not after the start in the editor', async () => {
  const { user, entries } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  const before = await savedEntries(entries)
  const editor = await openEntry(user, first.item)
  const end = editor.getByLabelText('End')

  await user.clear(end)
  await user.type(end, '08:30{Enter}')

  expect(await editor.findByRole('alert')).toHaveTextContent(
    "End must be after start; an entry can't run past midnight, so split it",
  )
  expect(editor.getByLabelText('End')).toHaveValue('08:30')
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(await savedEntries(entries)).toEqual(before)
})

test('a successful save closes the editor and its message', async () => {
  const { user } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  const editor = await openEntry(user, first.item)
  const end = editor.getByLabelText('End')
  await user.clear(end)
  await user.type(end, '9{Enter}')
  expect(await editor.findByRole('alert')).toHaveTextContent(
    'Enter a time as HH:MM',
  )

  await user.clear(end)
  await user.type(end, '11:15{Enter}')

  expect(await screen.findByText('2:15 worked')).toBeInTheDocument()
  expect(editorShown()).toBe(false)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('changes the label on Save', async () => {
  const { user, entries, ids } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  expect(screen.getByText('1:00 worked')).toBeInTheDocument()
  const editor = await openEntry(user, first.item)

  const label = editor.getByRole('combobox', { name: 'Label' })
  await user.clear(label)
  await user.type(label, 'Admin')
  expect(screen.getByText('1:00 worked')).toBeInTheDocument()
  await user.click(editor.getByRole('button', { name: 'Save' }))

  expect(await screen.findByText('0:00 worked')).toBeInTheDocument()
  await waitFor(async () =>
    expect((await savedEntries(entries))[0].labelId).toBe(ids.get('Admin')),
  )
  expect(listedEntries()[0]).toMatchObject({ label: 'Admin' })
})

test('sorts the list again when a changed start moves an entry', async () => {
  const { user } = await renderPage(workLabels, twoEntries)
  const [, second] = await findEntries(2)
  const editor = await openEntry(user, second.item)
  const start = editor.getByLabelText('Start')

  await user.clear(start)
  await user.type(start, '08:00{Enter}')

  await waitFor(() =>
    expect(listedEntries().map(({ start, end }) => `${start}-${end}`)).toEqual([
      '08:00-16:00',
      '09:00-10:00',
    ]),
  )
  expect(listedEntries()[0]).toMatchObject({ description: 'Filing' })
})

/** Opens this entry's editor and deletes it with two clicks on Delete. */
async function deleteEntry(
  user: ReturnType<typeof userEvent.setup>,
  item: HTMLElement,
) {
  const editor = await openEntry(user, item)
  await user.click(editor.getByRole('button', { name: 'Delete' }))
  await user.click(
    editor.getByRole('button', { name: 'Click again to delete' }),
  )
}

test('deletes an entry with two clicks on Delete', async () => {
  const { user, entries } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  expect(screen.getByText('1:00 worked')).toBeInTheDocument()
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)

  await deleteEntry(user, first.item)

  expect(confirm).not.toHaveBeenCalled()
  await waitFor(() => expect(listedEntries()).toHaveLength(1))
  expect(editorShown()).toBe(false)
  expect(listedEntries()[0]).toMatchObject({ description: 'Filing' })
  expect(screen.getByText('0:00 worked')).toBeInTheDocument()
  expect(
    (await savedEntries(entries)).map(({ description }) => description),
  ).toEqual(['Filing'])
})

test('keeps the entry after one click on Delete and Esc', async () => {
  const { user, entries } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  const before = await savedEntries(entries)

  const editor = await openEntry(user, first.item)
  await user.click(editor.getByRole('button', { name: 'Delete' }))
  expect(
    editor.getByRole('button', { name: 'Click again to delete' }),
  ).toBeInTheDocument()
  await user.keyboard('{Escape}')

  expect(editorShown()).toBe(false)
  expect(listedEntries()).toHaveLength(2)
  expect(screen.getByText('1:00 worked')).toBeInTheDocument()
  expect(await savedEntries(entries)).toEqual(before)
})

test('shows a deleted label in its entry but does not offer it for new entries', async () => {
  const { user } = await renderPage(workLabels, twoEntries, ['Admin'])

  const [, second] = await findEntries(2)
  expect(second).toMatchObject({ label: 'Admin (deleted)' })
  await user.click(addForm().getByRole('combobox', { name: 'Label' }))
  expect(suggestedLabels()).toEqual(['Client'])
})

test('shows "(unknown label)" for an entry whose label is not stored', async () => {
  const entryRepository = new InMemoryRepository<Entry>()
  const labels = createLabelService(
    new InMemoryRepository<Label>(),
    entryRepository,
    clock,
  )
  const entries = createEntryService(entryRepository, clock)
  for (const { name, billable } of workLabels) {
    const created = await labels.create(name, { billable })
    if (!created.ok) throw new Error(`could not seed label ${name}`)
  }
  const added = await entries.add({
    date: today,
    start: Temporal.PlainTime.from('09:00'),
    end: Temporal.PlainTime.from('10:00'),
    labelId: 'missing',
    description: 'Orphan',
    timeZone,
  })
  if (!added.ok) throw new Error(`could not seed entry: ${added.error}`)

  render(
    <EntriesPage
      syncRevision={0}
      entries={entries}
      labels={labels}
      contracts={createContractService(
        new InMemoryRepository<Contract>(),
        new InMemoryRepository<ExpectedHours>(),
        clock,
      )}
      clock={clock}
      timeZone={timeZone}
    />,
  )

  const [entry] = await findEntries(1)
  expect(entry).toMatchObject({
    label: '(unknown label)',
    description: 'Orphan',
  })
})

/** Waits until the add row shows these texts in Start and End. */
async function expectAddTimes(start: string, end: string) {
  await waitFor(() => {
    expect(addForm().getByLabelText('Start')).toHaveValue(start)
    expect(addForm().getByLabelText('End')).toHaveValue(end)
  })
}

test("prefills the add row with the end of the day's latest entry", async () => {
  await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)

  await expectAddTimes('10:30', '10:30')
})

test('prefills the add row with 09:00 when there are no entries', async () => {
  await renderPage(workLabels)
  await screen.findByText('No entries')

  await expectAddTimes('09:00', '09:00')
})

test('prefills the add row again after an add and resets its label', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:30', '10:30')

  await addEntry(user, { end: '11:15', label: 'Client' })

  const found = await findEntries(2)
  expect(found[1]).toMatchObject({ start: '10:30', end: '11:15' })
  await expectAddTimes('11:15', '11:15')
  expect(addForm().getByRole('combobox', { name: 'Label' })).toHaveValue('')
})

test('opening an entry hides the empty row; closing it shows the prefill again', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  const [first] = await findEntries(1)
  await expectAddTimes('10:30', '10:30')
  await fillAddForm(user, { start: '08:00' })

  let editor = await openEntry(user, first.item)

  expect(
    screen.queryByRole('form', { name: 'Add entry' }),
  ).not.toBeInTheDocument()
  await user.click(editor.getByRole('button', { name: 'Cancel' }))
  await expectAddTimes('10:30', '10:30')

  editor = await openEntry(user, first.item)
  const end = editor.getByLabelText('End')
  await user.clear(end)
  await user.type(end, '12:00{Enter}')

  expect(await screen.findByText('3:00 worked')).toBeInTheDocument()
  await expectAddTimes('12:00', '12:00')
})

test('leaves the add row empty on a day whose latest entry ends at 24:00', async () => {
  await renderPage(workLabels, [
    { date: '2026-11-18', start: '22:00', end: '00:00', label: 'Client' },
  ])
  await findEntries(1)

  await expectAddTimes('', '')
})

test('prefills the add row for the day shown after opening the previous day', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-17', start: '08:00', end: '09:00', label: 'Client' },
  ])
  await screen.findByText('No entries')
  // Today has no entries, so it takes the earliest start of the day before.
  await expectAddTimes('08:00', '08:00')

  await user.click(
    screen.getByRole('button', { name: 'Open Tuesday 17 November' }),
  )
  expect(
    await screen.findByRole('heading', { name: 'Tuesday 17 November 2026' }),
  ).toBeInTheDocument()
  await findEntries(1)

  await expectAddTimes('09:00', '09:00')
})

test('leaves the end empty when the prefilled start is 00:00', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-17', start: '00:00', end: '08:00', label: 'Client' },
  ])
  await screen.findByText('No entries')
  // Today has no entries, so it takes the earliest start of the day before.
  await expectAddTimes('00:00', '')

  await addEntry(user, { label: 'Client' })

  expect(await addForm().findByRole('alert')).toHaveTextContent(
    'Enter a time as HH:MM',
  )
  expect(screen.getByText('No entries')).toBeInTheDocument()
  expect(listedEntries()).toEqual([])
})

test('after an add the next empty row shows the next prefill with focus on End', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:30', '10:30')

  await fillAddForm(user, {
    end: '11:15',
    label: 'Client',
    description: 'Review',
  })
  await user.type(
    addForm().getByRole('combobox', { name: 'Description' }),
    '{Enter}',
  )

  await findEntries(2)
  await expectAddTimes('11:15', '11:15')
  expect(addForm().getByRole('combobox', { name: 'Description' })).toHaveValue(
    '',
  )
  await waitFor(() => {
    expect(addForm().getByLabelText('End')).toHaveFocus()
  })
})

test('puts focus on End after an add with the Add button', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')

  await addEntry(user, { start: '09:00', end: '10:00', label: 'Client' })

  await findEntries(1)
  await expectAddTimes('10:00', '10:00')
  await waitFor(() => {
    expect(addForm().getByLabelText('End')).toHaveFocus()
  })
})

test('moves an untouched End along when Start changes, keeping the prefilled duration', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:30', '10:30')

  await fillAddForm(user, { start: '11:00' })
  await expectAddTimes('11:00', '11:00')

  await fillAddForm(user, { start: '08:45' })
  await expectAddTimes('08:45', '08:45')
})

test('stops moving End along with Start once End was changed', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:30', '10:30')

  await fillAddForm(user, { end: '12:00' })
  await fillAddForm(user, { start: '11:00' })

  await expectAddTimes('11:00', '12:00')
})

test('keeps an empty prefilled End empty when Start changes', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-17', start: '00:00', end: '08:00', label: 'Client' },
  ])
  await screen.findByText('No entries')
  // Today has no entries, so it takes the earliest start of the day before.
  await expectAddTimes('00:00', '')

  await fillAddForm(user, { start: '08:00' })

  await expectAddTimes('08:00', '')
})

// An End that follows a Start of 00:00 would read as midnight, a full day, so
// it stays empty, like the prefill does.
test('leaves an untouched End empty while Start is 00:00, with no duration and no overlap warning', async () => {
  const { user } = await renderPage(workLabels, [standup])
  await findEntries(1)
  await expectAddTimes('11:00', '11:00')

  await fillAddForm(user, { start: '00:00' })

  await expectAddTimes('00:00', '')
  expect(addForm().getByLabelText('End')).not.toHaveAccessibleDescription(
    /Duration/,
  )
  expect(addForm().queryByText(/^Overlaps with/)).not.toBeInTheDocument()
})

test('moves an untouched End along again when Start moves away from 00:00', async () => {
  const { user } = await renderPage(workLabels, [standup])
  await findEntries(1)
  await expectAddTimes('11:00', '11:00')
  await fillAddForm(user, { start: '00:00' })
  await expectAddTimes('00:00', '')

  await fillAddForm(user, { start: '08:00' })

  await expectAddTimes('08:00', '08:00')
})

test('adds a full day when Start is 00:00 and End is typed as 00:00', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')

  await addEntry(user, { start: '00:00', end: '00:00', label: 'Client' })

  const [entry] = await findEntries(1)
  expect(entry).toMatchObject({ start: '00:00', end: '24:00' })
})

test('rejects Enter with Start 00:00 and the empty End that follows it', async () => {
  const { user } = await renderPage(workLabels, [standup])
  await findEntries(1)
  await expectAddTimes('11:00', '11:00')
  await fillAddForm(user, { start: '00:00', label: 'Admin' })

  await user.type(addForm().getByLabelText('Start'), '{Enter}')

  expect(await addForm().findByRole('alert')).toHaveTextContent(
    'Enter a time as HH:MM',
  )
  expect(await findEntries(1)).toHaveLength(1)
})

/** Types in every field of the add row, so a reset is visible in each. */
async function typeInEveryAddField(user: ReturnType<typeof userEvent.setup>) {
  await fillAddForm(user, {
    start: '11:00',
    end: '12:00',
    label: 'Client',
    description: 'Draft',
  })
  await expectAddTimes('11:00', '12:00')
}

/** Checks that the add row shows its prefill again: these times, no label, no description, no message. */
async function expectAddRowReset(start: string, end: string) {
  await expectAddTimes(start, end)
  expect(addForm().getByRole('combobox', { name: 'Label' })).toHaveValue('')
  expect(addForm().getByRole('combobox', { name: 'Description' })).toHaveValue(
    '',
  )
  expect(addForm().queryByRole('alert')).not.toBeInTheDocument()
}

test('Cancel resets the add row to its prefill and adds nothing', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:30', '10:30')
  await typeInEveryAddField(user)

  await user.click(addForm().getByRole('button', { name: 'Cancel' }))

  await expectAddRowReset('10:30', '10:30')
  expect(listedEntries()).toHaveLength(1)
  expect(screen.getByText('1:30 worked')).toBeInTheDocument()
})

test('Esc resets the add row to its prefill and adds nothing', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:30', '10:30')
  await typeInEveryAddField(user)

  await user.keyboard('{Escape}')

  await expectAddRowReset('10:30', '10:30')
  expect(listedEntries()).toHaveLength(1)
  expect(screen.getByText('1:30 worked')).toBeInTheDocument()
})

test('Cancel clears a message in the add row', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')
  await addEntry(user, { start: '09:00', end: '10:00' })
  expect(await addForm().findByRole('alert')).toHaveTextContent('Pick a label')

  await user.click(addForm().getByRole('button', { name: 'Cancel' }))

  await expectAddRowReset('09:00', '09:00')
})

test('after a reset, End moves along with Start again', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:30', '10:30')
  await fillAddForm(user, { end: '12:00' })
  await user.keyboard('{Escape}')
  await expectAddTimes('10:30', '10:30')

  await fillAddForm(user, { start: '11:00' })

  await expectAddTimes('11:00', '11:00')
})

test('shows the keys hint in the add row', async () => {
  await renderPage(workLabels)
  await screen.findByText('No entries')

  expect(addForm().getByText('Enter saves · Esc cancels')).toBeInTheDocument()
})

test('stops moving End along with Start once End was cleared by hand', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:30', '10:30')

  await user.clear(addForm().getByLabelText('End'))
  await fillAddForm(user, { start: '11:00' })

  await expectAddTimes('11:00', '')
})

// Help texts and messages while editing, as in the prototype's editor. Help
// texts are linked to their field (aria-describedby): where the prefill comes
// from for Start, the duration for End and billable or not for Label.
// Messages (end before start, overlaps) show below the fields instead.

/** The live end-after-start message. */
const endNotAfterStart = /^End must be after start/

/**
 * Renders the page like `renderPage`, plus entries today whose label is not
 * stored.
 */
async function renderWithUnknownLabel(
  seedEntries: SeedEntry[],
  orphans: { start: string; end: string; description?: string }[],
) {
  const entryRepository = new InMemoryRepository<Entry>()
  const labels = createLabelService(
    new InMemoryRepository<Label>(),
    entryRepository,
    clock,
  )
  const entries = createEntryService(entryRepository, clock)
  const ids = new Map<string, string>()
  for (const { name, billable } of workLabels) {
    const created = await labels.create(name, { billable })
    if (!created.ok) throw new Error(`could not seed label ${name}`)
    ids.set(name, created.value.id)
  }
  const seeds = [
    ...seedEntries.map((seed) => ({
      ...seed,
      date: Temporal.PlainDate.from(seed.date),
      labelId: ids.get(seed.label) ?? '',
    })),
    ...orphans.map((orphan) => ({
      ...orphan,
      date: today,
      labelId: 'missing',
    })),
  ]
  for (const seed of seeds) {
    const added = await entries.add({
      date: seed.date,
      start: Temporal.PlainTime.from(seed.start),
      end: Temporal.PlainTime.from(seed.end),
      labelId: seed.labelId,
      description: seed.description ?? '',
      timeZone,
    })
    if (!added.ok) throw new Error(`could not seed entry: ${added.error}`)
  }
  render(
    <EntriesPage
      syncRevision={0}
      entries={entries}
      labels={labels}
      contracts={createContractService(
        new InMemoryRepository<Contract>(),
        new InMemoryRepository<ExpectedHours>(),
        clock,
      )}
      clock={clock}
      timeZone={timeZone}
    />,
  )
  await screen.findByRole('heading', { level: 3 })
  return { user: userEvent.setup() }
}

test('shows "End must be after start" in the add row as soon as End is changed to before Start', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:30', '10:30')

  await fillAddForm(user, { end: '10:00' })

  expect(addForm().getByText(endNotAfterStart)).toBeInTheDocument()
  // A message below the fields, not help text of End.
  expect(addForm().getByLabelText('End')).not.toHaveAccessibleDescription(
    endNotAfterStart,
  )
  expect(listedEntries()).toHaveLength(1)

  await fillAddForm(user, { end: '11:00' })

  expect(addForm().queryByText(endNotAfterStart)).not.toBeInTheDocument()
})

test('shows "End must be after start" in the add row when End is changed to equal Start', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:30', '10:30')

  await fillAddForm(user, { end: '10:30' })

  expect(addForm().getByText(endNotAfterStart)).toBeInTheDocument()
})

test('shows "End must be after start" in the add row when Start is moved past a changed End', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:30', '10:30')
  await fillAddForm(user, { end: '11:00' })
  expect(addForm().queryByText(endNotAfterStart)).not.toBeInTheDocument()

  await fillAddForm(user, { start: '11:30' })

  expect(addForm().getByText(endNotAfterStart)).toBeInTheDocument()
})

test('shows no "End must be after start" in the add row before End is changed', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:30', '10:30')
  expect(addForm().queryByText(endNotAfterStart)).not.toBeInTheDocument()

  await fillAddForm(user, { start: '11:00' })

  await expectAddTimes('11:00', '11:00')
  expect(addForm().queryByText(endNotAfterStart)).not.toBeInTheDocument()
})

test('shows "End must be after start" in the editor as soon as End is changed to before Start', async () => {
  const { user, entries } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  const before = await savedEntries(entries)
  const editor = await openEntry(user, first.item)
  expect(editor.queryByText(endNotAfterStart)).not.toBeInTheDocument()
  const end = editor.getByLabelText('End')

  await user.clear(end)
  await user.type(end, '08:30')

  expect(editor.getByText(endNotAfterStart)).toBeInTheDocument()
  expect(await savedEntries(entries)).toEqual(before)

  await user.clear(end)
  await user.type(end, '10:30')

  expect(editor.queryByText(endNotAfterStart)).not.toBeInTheDocument()
})

test('shows "End must be after start" in the editor as soon as Start is moved past End', async () => {
  const { user, entries } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  const before = await savedEntries(entries)
  const editor = await openEntry(user, first.item)
  const start = editor.getByLabelText('Start')

  // End of an existing entry counts as changed from the start.
  await user.clear(start)
  await user.type(start, '10:30')

  expect(editor.getByLabelText('End')).toHaveValue('10:00')
  expect(editor.getByText(endNotAfterStart)).toBeInTheDocument()
  expect(await savedEntries(entries)).toEqual(before)
})

test('shows the duration as help of End in the add row once End is after Start', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:30', '10:30')
  const end = addForm().getByLabelText('End')
  expect(end).not.toHaveAccessibleDescription(/Duration/)

  await fillAddForm(user, { end: '12:00' })

  expect(end).toHaveAccessibleDescription('Duration 1:30')

  await fillAddForm(user, { end: '12' })

  expect(end).not.toHaveAccessibleDescription(/Duration/)
})

test('shows the duration to midnight when End is 00:00 (midnight)', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')

  await fillAddForm(user, { start: '22:30', end: '00:00' })

  expect(addForm().getByLabelText('End')).toHaveAccessibleDescription(
    'Duration 1:30',
  )
})

test("shows the entry's duration as help of End in the editor and updates it", async () => {
  const { user } = await renderPage(workLabels, [
    ...twoEntries,
    { date: '2026-11-18', start: '22:00', end: '00:00', label: 'Client' },
  ])
  const [first, , last] = await findEntries(3)

  let editor = await openEntry(user, first.item)
  let end = editor.getByLabelText('End')
  expect(end).toHaveAccessibleDescription('Duration 1:00')

  await user.clear(end)
  await user.type(end, '10:45')

  expect(end).toHaveAccessibleDescription('Duration 1:45')

  editor = await openEntry(user, last.item)
  end = editor.getByLabelText('End')
  expect(end).toHaveAccessibleDescription('Duration 2:00')
})

test('shows "From previous entry" as help of Start when the add row starts at the previous end', async () => {
  await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:30', '10:30')

  expect(addForm().getByLabelText('Start')).toHaveAccessibleDescription(
    'From previous entry',
  )
})

test('shows "Same as" and the date as help of Start when the add row takes the start of an earlier day', async () => {
  await renderPage(workLabels, [
    { date: '2026-11-11', start: '08:15', end: '09:00', label: 'Client' },
    { date: '2026-11-17', start: '08:45', end: '09:00', label: 'Client' },
  ])
  await screen.findByText('No entries')
  await expectAddTimes('08:15', '08:15')

  expect(addForm().getByLabelText('Start')).toHaveAccessibleDescription(
    'Same as Wed 11 Nov',
  )
})

test('shows "Same as" the most recent earlier day when a week ago has no entries', async () => {
  await renderPage(workLabels, [
    { date: '2026-11-17', start: '08:45', end: '09:00', label: 'Client' },
  ])
  await screen.findByText('No entries')
  await expectAddTimes('08:45', '08:45')

  expect(addForm().getByLabelText('Start')).toHaveAccessibleDescription(
    'Same as Tue 17 Nov',
  )
})

test('shows "Default start" as help of Start when there is nothing to take the start from', async () => {
  await renderPage(workLabels)
  await screen.findByText('No entries')
  await expectAddTimes('09:00', '09:00')

  expect(addForm().getByLabelText('Start')).toHaveAccessibleDescription(
    'Default start',
  )
})

test('hides where the start comes from once Start is changed, and shows it again after Cancel', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:30', '10:30')
  const start = () => addForm().getByLabelText('Start')
  expect(start()).toHaveAccessibleDescription('From previous entry')

  await fillAddForm(user, { start: '11:00' })

  expect(start()).not.toHaveAccessibleDescription(/From previous entry/)
  expect(addForm().queryByText('From previous entry')).not.toBeInTheDocument()

  await user.click(addForm().getByRole('button', { name: 'Cancel' }))

  await expectAddTimes('10:30', '10:30')
  expect(start()).toHaveAccessibleDescription('From previous entry')
})

test('shows "From previous entry" in the next empty row after an add', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')
  const start = () => addForm().getByLabelText('Start')
  expect(start()).toHaveAccessibleDescription('Default start')

  await addEntry(user, { start: '09:00', end: '10:00', label: 'Client' })

  await findEntries(1)
  await expectAddTimes('10:00', '10:00')
  expect(start()).toHaveAccessibleDescription('From previous entry')
})

test('shows no prefill source in the editor of an existing entry', async () => {
  const { user } = await renderPage(workLabels, twoEntries)
  const [, second] = await findEntries(2)
  // The empty row shows its source until an entry is opened.
  expect(addForm().getByLabelText('Start')).toHaveAccessibleDescription(
    'From previous entry',
  )

  const editor = await openEntry(user, second.item)

  expect(editor.getByLabelText('Start')).not.toHaveAccessibleDescription(
    /previous entry|Same as|Default start/,
  )
  expect(editor.queryByText('From previous entry')).not.toBeInTheDocument()
  expect(editor.queryByText(/^Same as/)).not.toBeInTheDocument()
  expect(editor.queryByText('Default start')).not.toBeInTheDocument()
})

test('shows as help of Label whether the picked label is billable', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')
  const label = addForm().getByRole('combobox', { name: 'Label' })
  expect(label).not.toHaveAccessibleDescription(/billable/i)

  await fillAddForm(user, { label: 'Client' })

  expect(label).toHaveAccessibleDescription('Billable')

  await fillAddForm(user, { label: 'Admin' })

  expect(label).toHaveAccessibleDescription('Non-billable')

  await fillAddForm(user, { label: '' })

  expect(label).not.toHaveAccessibleDescription(/billable/i)
})

test("shows as help of Label in the editor whether the entry's label is billable", async () => {
  const { user } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)

  const editor = await openEntry(user, first.item)
  const label = editor.getByRole('combobox', { name: 'Label' })

  expect(label).toHaveAccessibleDescription('Billable')

  await user.clear(label)
  await user.type(label, 'Admin')

  expect(label).toHaveAccessibleDescription('Non-billable')
})

test("shows a deleted label's own billable setting in the editor", async () => {
  const { user } = await renderPage(workLabels, twoEntries, ['Client', 'Admin'])
  const [first, second] = await findEntries(2)

  let editor = await openEntry(user, first.item)
  expect(
    editor.getByRole('combobox', { name: 'Label' }),
  ).toHaveAccessibleDescription('Billable')

  editor = await openEntry(user, second.item)
  expect(
    editor.getByRole('combobox', { name: 'Label' }),
  ).toHaveAccessibleDescription('Non-billable')
})

test('shows no billable help in the editor for a label that is not stored', async () => {
  const { user } = await renderWithUnknownLabel(
    [],
    [{ start: '09:00', end: '10:00', description: 'Orphan' }],
  )
  const [entry] = await findEntries(1)

  const editor = await openEntry(user, entry.item)

  expect(
    editor.getByRole('combobox', { name: 'Label' }),
  ).not.toHaveAccessibleDescription(/billable/i)
  expect(editor.queryByText('Billable')).not.toBeInTheDocument()
  expect(editor.queryByText('Non-billable')).not.toBeInTheDocument()
})

const standup: SeedEntry = {
  date: '2026-11-18',
  start: '10:00',
  end: '11:00',
  label: 'Client',
  description: 'Standup',
}

test('warns in the add row which entry the new one overlaps, and still adds it', async () => {
  const { user } = await renderPage(workLabels, [standup])
  await findEntries(1)
  await expectAddTimes('11:00', '11:00')
  expect(addForm().queryByText(/^Overlaps with/)).not.toBeInTheDocument()

  await fillAddForm(user, { start: '09:30', end: '10:30', label: 'Admin' })

  expect(
    addForm().getByText(
      'Overlaps with “Standup” 10:00–11:00. You can still save.',
    ),
  ).toBeInTheDocument()
  // A warning, not an error, and not help text of a field.
  expect(addForm().queryByRole('alert')).not.toBeInTheDocument()
  expect(addForm().getByLabelText('End')).not.toHaveAccessibleDescription(
    /Overlaps with/,
  )

  await user.click(addForm().getByRole('button', { name: 'Add' }))

  const [added] = await findEntries(2)
  expect(added).toMatchObject({ start: '09:30', end: '10:30', label: 'Admin' })
  expect(addForm().queryByText(/^Overlaps with/)).not.toBeInTheDocument()
})

test('does not warn in the add row for an entry that only touches another', async () => {
  const { user } = await renderPage(workLabels, [standup])
  await findEntries(1)
  await expectAddTimes('11:00', '11:00')

  await fillAddForm(user, { end: '12:00' })

  expect(addForm().getByLabelText('End')).toHaveAccessibleDescription(
    'Duration 1:00',
  )
  expect(addForm().queryByText(/^Overlaps with/)).not.toBeInTheDocument()
})

test('warns in the editor which entry a changed time overlaps, and still saves it', async () => {
  const { user, entries, ids } = await renderPage(workLabels, [
    {
      date: '2026-11-18',
      start: '09:00',
      end: '10:00',
      label: 'Client',
      description: 'Email',
    },
    standup,
  ])
  const [first] = await findEntries(2)
  const editor = await openEntry(user, first.item)
  expect(editor.queryByText(/^Overlaps with/)).not.toBeInTheDocument()
  const end = editor.getByLabelText('End')

  await user.clear(end)
  await user.type(end, '10:30')

  expect(
    editor.getByText(
      'Overlaps with “Standup” 10:00–11:00. You can still save.',
    ),
  ).toBeInTheDocument()
  expect(editor.queryByRole('alert')).not.toBeInTheDocument()

  await user.click(editor.getByRole('button', { name: 'Save' }))

  await waitFor(() => {
    expect(editorShown()).toBe(false)
  })
  expect(await savedEntries(entries)).toEqual([
    {
      time: '09:00-10:30',
      labelId: ids.get('Client'),
      description: 'Email',
    },
    {
      time: '10:00-11:00',
      labelId: ids.get('Client'),
      description: 'Standup',
    },
  ])
})

test('the entry being edited does not overlap itself', async () => {
  const { user } = await renderPage(workLabels, [standup])
  const [first] = await findEntries(1)
  const editor = await openEntry(user, first.item)
  const end = editor.getByLabelText('End')

  await user.clear(end)
  await user.type(end, '11:30')

  expect(end).toHaveAccessibleDescription('Duration 1:30')
  expect(editor.queryByText(/^Overlaps with/)).not.toBeInTheDocument()
})

test('shows the overlap warning when an entry that already overlaps is opened', async () => {
  const { user } = await renderPage(workLabels, [
    {
      date: '2026-11-18',
      start: '09:00',
      end: '10:30',
      label: 'Admin',
      description: 'Email',
    },
    standup,
  ])
  const [, second] = await findEntries(2)

  const editor = await openEntry(user, second.item)

  expect(
    editor.getByText('Overlaps with “Email” 09:00–10:30. You can still save.'),
  ).toBeInTheDocument()
})

test('names every overlapped entry in one warning, by start, by label when it has no description', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:00', label: 'Admin' },
    standup,
  ])
  await findEntries(2)
  await expectAddTimes('11:00', '11:00')

  await fillAddForm(user, { start: '09:30', end: '10:30' })

  expect(
    addForm().getByText(
      'Overlaps with “Admin” 09:00–10:00, “Standup” 10:00–11:00. You can still save.',
    ),
  ).toBeInTheDocument()
})

test('names an overlapped entry without description and with a label that is not stored "(unknown label)"', async () => {
  const { user } = await renderWithUnknownLabel(
    [],
    [{ start: '10:00', end: '11:00' }],
  )
  await findEntries(1)
  await expectAddTimes('11:00', '11:00')

  await fillAddForm(user, { start: '09:30', end: '10:30' })

  expect(
    addForm().getByText(
      'Overlaps with “(unknown label)” 10:00–11:00. You can still save.',
    ),
  ).toBeInTheDocument()
})

test('shows an overlapped entry ending at midnight as ending at 24:00 in the warning', async () => {
  const { user } = await renderPage(workLabels, [
    {
      date: '2026-11-18',
      start: '22:00',
      end: '00:00',
      label: 'Client',
      description: 'Late',
    },
  ])
  await findEntries(1)
  await expectAddTimes('', '')

  await fillAddForm(user, { start: '23:00', end: '00:00' })

  expect(
    addForm().getByText(
      'Overlaps with “Late” 22:00–24:00. You can still save.',
    ),
  ).toBeInTheDocument()
})

// Durations are real time worked, also on the nights the clocks change in
// Europe/Amsterdam (specs/clock-changes.feature).

/**
 * Renders the page like `renderPage`, but with today at noon in Amsterdam on
 * this date, so the page opens on that day.
 */
async function renderOnDay(date: string, seedEntries: SeedEntry[] = []) {
  const dayClock = fixedClock(
    Temporal.PlainDate.from(date)
      .toZonedDateTime({ timeZone, plainTime: '12:00' })
      .toInstant(),
  )
  const entryRepository = new InMemoryRepository<Entry>()
  const labels = createLabelService(
    new InMemoryRepository<Label>(),
    entryRepository,
    dayClock,
  )
  const entries = createEntryService(entryRepository, dayClock)
  const ids = new Map<string, string>()
  for (const { name, billable } of workLabels) {
    const created = await labels.create(name, { billable })
    if (!created.ok) throw new Error(`could not seed label ${name}`)
    ids.set(name, created.value.id)
  }
  for (const seed of seedEntries) {
    const added = await entries.add({
      date: Temporal.PlainDate.from(seed.date),
      start: Temporal.PlainTime.from(seed.start),
      end: Temporal.PlainTime.from(seed.end),
      labelId: ids.get(seed.label) ?? '',
      description: seed.description ?? '',
      timeZone,
    })
    if (!added.ok) throw new Error(`could not seed entry: ${added.error}`)
  }
  render(
    <EntriesPage
      syncRevision={0}
      entries={entries}
      labels={labels}
      contracts={createContractService(
        new InMemoryRepository<Contract>(),
        new InMemoryRepository<ExpectedHours>(),
        dayClock,
      )}
      clock={dayClock}
      timeZone={timeZone}
    />,
  )
  await screen.findByRole('heading', { level: 3 })
  return { user: userEvent.setup() }
}

test('shows the real duration in the editor on the night the clocks go forward', async () => {
  const { user } = await renderOnDay('2026-03-29', [
    { date: '2026-03-29', start: '01:00', end: '04:00', label: 'Client' },
  ])
  expect(
    screen.getByRole('heading', { name: 'Sunday 29 March 2026' }),
  ).toBeInTheDocument()
  const [entry] = await findEntries(1)
  expect(within(entry.item).getByText('2:00')).toBeInTheDocument()

  const editor = await openEntry(user, entry.item)

  expect(editor.getByLabelText('End')).toHaveAccessibleDescription(
    'Duration 2:00',
  )
})

test('shows the real duration in the editor on the night the clocks go back', async () => {
  const { user } = await renderOnDay('2026-10-25', [
    { date: '2026-10-25', start: '01:00', end: '04:00', label: 'Client' },
  ])
  expect(
    screen.getByRole('heading', { name: 'Sunday 25 October 2026' }),
  ).toBeInTheDocument()
  const [entry] = await findEntries(1)
  expect(within(entry.item).getByText('4:00')).toBeInTheDocument()

  const editor = await openEntry(user, entry.item)

  expect(editor.getByLabelText('End')).toHaveAccessibleDescription(
    'Duration 4:00',
  )
})

test('shows the real duration in the add row on the night the clocks go forward', async () => {
  const { user } = await renderOnDay('2026-03-29')
  await screen.findByText('No entries')

  await fillAddForm(user, { start: '01:00', end: '04:00' })

  expect(addForm().getByLabelText('End')).toHaveAccessibleDescription(
    'Duration 2:00',
  )
})

test('shows the real duration in the add row on the night the clocks go back', async () => {
  const { user } = await renderOnDay('2026-10-25')
  await screen.findByText('No entries')

  await fillAddForm(user, { start: '01:00', end: '04:00' })

  expect(addForm().getByLabelText('End')).toHaveAccessibleDescription(
    'Duration 4:00',
  )
})

/** The read-only row button of the listed entry with this description. */
function rowOf(description: string) {
  const found = listedEntries().find(
    (entry) => entry.description === description,
  )
  if (!found) throw new Error(`no listed entry "${description}"`)
  const button = rowButton(found.item)
  if (!button) throw new Error(`the entry "${description}" has no row`)
  return button
}

test('flags overlapping rows with "· overlaps", but not touching or separate ones', async () => {
  await renderPage(workLabels, [
    {
      date: '2026-11-18',
      start: '09:00',
      end: '10:30',
      label: 'Client',
      description: 'First',
    },
    {
      date: '2026-11-18',
      start: '10:00',
      end: '11:00',
      label: 'Admin',
      description: 'Second',
    },
    {
      date: '2026-11-18',
      start: '11:00',
      end: '12:00',
      label: 'Client',
      description: 'Touching',
    },
    {
      date: '2026-11-18',
      start: '14:00',
      end: '15:00',
      label: 'Admin',
      description: 'Separate',
    },
  ])
  await findEntries(4)

  expect(rowOf('First')).toHaveTextContent('· overlaps')
  expect(rowOf('Second')).toHaveTextContent('· overlaps')
  expect(rowOf('Touching')).not.toHaveTextContent('overlaps')
  expect(rowOf('Separate')).not.toHaveTextContent('overlaps')
})

test('shows "—" in the row of an entry without description', async () => {
  await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:00', label: 'Client' },
  ])

  const [entry] = await findEntries(1)
  const button = rowButton(entry.item)
  expect(button).not.toBeNull()
  expect(within(button as HTMLElement).getByText('—')).toBeInTheDocument()
})

test('going to another day closes an open editor and shows the empty row of that day', async () => {
  const { user } = await renderPage(workLabels, [
    {
      date: '2026-11-18',
      start: '09:00',
      end: '10:00',
      label: 'Client',
      description: 'Today',
    },
    {
      date: '2026-11-17',
      start: '11:00',
      end: '12:00',
      label: 'Admin',
      description: 'Yesterday',
    },
  ])
  let [entry] = await findEntries(1)
  await openEntry(user, entry.item)

  await user.click(
    screen.getByRole('button', { name: 'Open Tuesday 17 November' }),
  )

  expect(
    await screen.findByRole('heading', { name: 'Tuesday 17 November 2026' }),
  ).toBeInTheDocument()
  entry = (await findEntries(1))[0]
  expect(entry).toMatchObject({ description: 'Yesterday', open: false })
  expect(editorShown()).toBe(false)
  await expectAddTimes('12:00', '12:00')

  await openEntry(user, entry.item)
  await user.click(
    screen.getByRole('button', { name: 'Open Wednesday 18 November' }),
  )

  expect(
    await screen.findByRole('heading', { name: 'Wednesday 18 November 2026' }),
  ).toBeInTheDocument()
  entry = (await findEntries(1))[0]
  expect(entry).toMatchObject({ description: 'Today', open: false })
  expect(editorShown()).toBe(false)
  await expectAddTimes('10:00', '10:00')

  await user.click(
    screen.getByRole('button', { name: 'Open Tuesday 17 November' }),
  )
  expect(
    await screen.findByRole('heading', { name: 'Tuesday 17 November 2026' }),
  ).toBeInTheDocument()
  entry = (await findEntries(1))[0]
  await openEntry(user, entry.item)
  await user.click(
    screen.getByRole('button', { name: 'Open Wednesday 18 November' }),
  )

  expect(
    await screen.findByRole('heading', { name: 'Wednesday 18 November 2026' }),
  ).toBeInTheDocument()
  entry = (await findEntries(1))[0]
  expect(entry).toMatchObject({ description: 'Today', open: false })
  expect(editorShown()).toBe(false)
  await expectAddTimes('10:00', '10:00')
})

test("puts focus on the saved entry's row after Save, also when it moved", async () => {
  const { user } = await renderPage(workLabels, twoEntries)
  const [, second] = await findEntries(2)
  const editor = await openEntry(user, second.item)
  const start = editor.getByLabelText('Start')
  await user.clear(start)
  await user.type(start, '08:00')

  await user.click(editor.getByRole('button', { name: 'Save' }))

  await waitFor(() =>
    expect(listedEntries().map(({ description }) => description)).toEqual([
      'Filing',
      'Email',
    ]),
  )
  await waitFor(() => expect(rowOf('Filing')).toHaveFocus())
})

test("puts focus on the entry's row after Cancel", async () => {
  const { user } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  const editor = await openEntry(user, first.item)

  await user.click(editor.getByRole('button', { name: 'Cancel' }))

  expect(editorShown()).toBe(false)
  await waitFor(() => expect(rowOf('Email')).toHaveFocus())
})

test("puts focus on the entry's row after Esc", async () => {
  const { user } = await renderPage(workLabels, twoEntries)
  const [, second] = await findEntries(2)
  await openEntry(user, second.item)

  await user.keyboard('{Escape}')

  expect(editorShown()).toBe(false)
  await waitFor(() => expect(rowOf('Filing')).toHaveFocus())
})

test('after adding an entry that ends at 24:00 the next empty row is empty with focus on Start', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:00', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:00', '10:00')

  await addEntry(user, { end: '00:00', label: 'Client' })

  const found = await findEntries(2)
  expect(found[1]).toMatchObject({ start: '10:00', end: '24:00' })
  await expectAddTimes('', '')
  await waitFor(() => {
    expect(addForm().getByLabelText('Start')).toHaveFocus()
  })
})

// On the night the clocks go forward 02:00–02:59 doesn't exist: a start of
// 02:30 becomes 03:30, past an end of 03:00. The real times decide whether End
// is after Start (specs/clock-changes.feature).

test('shows "End must be after start" and no duration in the add row when the start moves past the end as the clocks go forward', async () => {
  const { user } = await renderOnDay('2026-03-29')
  await screen.findByText('No entries')

  await fillAddForm(user, { start: '02:30', end: '03:00' })

  expect(addForm().getByText(endNotAfterStart)).toBeInTheDocument()
  expect(addForm().getByLabelText('End')).not.toHaveAccessibleDescription(
    /Duration/,
  )
})

test('rejects adding an entry whose start moves past its end as the clocks go forward', async () => {
  const { user } = await renderOnDay('2026-03-29')
  await screen.findByText('No entries')

  await addEntry(user, { start: '02:30', end: '03:00', label: 'Client' })

  expect(await addForm().findByRole('alert')).toHaveTextContent(
    endNotAfterStart,
  )
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getByText('No entries')).toBeInTheDocument()
  expect(listedEntries()).toEqual([])
})

test('rejects adding with Enter an entry whose start moves past its end as the clocks go forward', async () => {
  const { user } = await renderOnDay('2026-03-29')
  await screen.findByText('No entries')

  await fillAddForm(user, { start: '02:30', end: '03:00', label: 'Client' })
  await user.type(addForm().getByLabelText('End'), '{Enter}')

  expect(await addForm().findByRole('alert')).toHaveTextContent(
    endNotAfterStart,
  )
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getByText('No entries')).toBeInTheDocument()
  expect(listedEntries()).toEqual([])
})

test('shows "End must be after start" and rejects the save in the editor when the start moves past the end as the clocks go forward', async () => {
  const { user } = await renderOnDay('2026-03-29', [
    { date: '2026-03-29', start: '01:00', end: '04:00', label: 'Client' },
  ])
  const [entry] = await findEntries(1)
  const editor = await openEntry(user, entry.item)
  const start = editor.getByLabelText('Start')
  const end = editor.getByLabelText('End')

  await user.clear(start)
  await user.type(start, '02:30')
  await user.clear(end)
  await user.type(end, '03:00')

  expect(editor.getByText(endNotAfterStart)).toBeInTheDocument()
  expect(end).not.toHaveAccessibleDescription(/Duration/)

  await user.type(end, '{Enter}')

  expect(await editor.findByRole('alert')).toHaveTextContent(endNotAfterStart)
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(editorShown()).toBe(true)

  await user.click(editor.getByRole('button', { name: 'Cancel' }))

  expect(listedEntries()).toMatchObject([
    { start: '01:00', end: '04:00', label: 'Client' },
  ])
})

// On the night the clocks go forward 02:00–02:59 doesn't exist and becomes an
// hour later; on the night they go back it occurs twice and the first one is
// used. The messages area warns about such a Start or End, like the overlap
// warning: a warning, not an error (specs/clock-changes.feature).

/** Any clock-change warning. */
const clockChangeWarning = /doesn't exist on|occurs twice on/

test("warns in the add row that a start doesn't exist as the clocks go forward", async () => {
  const { user } = await renderOnDay('2026-03-29')
  await screen.findByText('No entries')

  await fillAddForm(user, { start: '02:30', end: '04:00' })

  expect(
    addForm().getByText(
      "02:30 doesn't exist on Sun 29 Mar (the clocks go forward); it's saved as 03:30.",
    ),
  ).toBeInTheDocument()
  // A warning, not an error, and not help text of a field.
  expect(addForm().queryByRole('alert')).not.toBeInTheDocument()
  expect(addForm().getByLabelText('Start')).not.toHaveAccessibleDescription(
    clockChangeWarning,
  )
})

test('warns in the add row that a start occurs twice as the clocks go back', async () => {
  const { user } = await renderOnDay('2026-10-25')
  await screen.findByText('No entries')

  await fillAddForm(user, { start: '02:30', end: '04:00' })

  expect(
    addForm().getByText(
      '02:30 occurs twice on Sun 25 Oct (the clocks go back); the first one is used.',
    ),
  ).toBeInTheDocument()
  expect(addForm().queryByRole('alert')).not.toBeInTheDocument()
})

test("warns in the add row that an end doesn't exist as the clocks go forward", async () => {
  const { user } = await renderOnDay('2026-03-29')
  await screen.findByText('No entries')

  await fillAddForm(user, { start: '01:00', end: '02:30' })

  expect(
    addForm().getByText(
      "02:30 doesn't exist on Sun 29 Mar (the clocks go forward); it's saved as 03:30.",
    ),
  ).toBeInTheDocument()
  expect(addForm().getAllByText(clockChangeWarning)).toHaveLength(1)
})

test("warns in the add row for both a start and an end that don't exist, start first", async () => {
  const { user } = await renderOnDay('2026-03-29')
  await screen.findByText('No entries')

  await fillAddForm(user, { start: '02:15', end: '02:45' })

  const startWarning = addForm().getByText(
    "02:15 doesn't exist on Sun 29 Mar (the clocks go forward); it's saved as 03:15.",
  )
  const endWarning = addForm().getByText(
    "02:45 doesn't exist on Sun 29 Mar (the clocks go forward); it's saved as 03:45.",
  )
  expect(
    startWarning.compareDocumentPosition(endWarning) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  expect(addForm().getAllByText(clockChangeWarning)).toHaveLength(2)
})

test("warns in the editor that a changed start doesn't exist as the clocks go forward", async () => {
  const { user } = await renderOnDay('2026-03-29', [
    { date: '2026-03-29', start: '01:00', end: '04:00', label: 'Client' },
  ])
  const [entry] = await findEntries(1)
  const editor = await openEntry(user, entry.item)
  expect(editor.queryByText(clockChangeWarning)).not.toBeInTheDocument()
  const start = editor.getByLabelText('Start')

  await user.clear(start)
  await user.type(start, '02:30')

  expect(
    editor.getByText(
      "02:30 doesn't exist on Sun 29 Mar (the clocks go forward); it's saved as 03:30.",
    ),
  ).toBeInTheDocument()
  expect(editor.queryByRole('alert')).not.toBeInTheDocument()
})

test("adds an entry despite the warning that its start doesn't exist, saved an hour later", async () => {
  const { user } = await renderOnDay('2026-03-29')
  await screen.findByText('No entries')

  await addEntry(user, { start: '02:30', end: '04:00', label: 'Client' })

  const [added] = await findEntries(1)
  expect(added).toMatchObject({ start: '03:30', end: '04:00', label: 'Client' })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('shows no clock-change warning for 02:30 on a normal day', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')

  await fillAddForm(user, { start: '02:30', end: '04:00' })

  expect(addForm().getByLabelText('End')).toHaveAccessibleDescription(
    'Duration 1:30',
  )
  expect(addForm().queryByText(clockChangeWarning)).not.toBeInTheDocument()
})

test('shows no clock-change warning for normal times on a clock-change day', async () => {
  const { user } = await renderOnDay('2026-03-29')
  await screen.findByText('No entries')

  await fillAddForm(user, { start: '01:00', end: '04:00' })

  expect(addForm().getByLabelText('End')).toHaveAccessibleDescription(
    'Duration 2:00',
  )
  expect(addForm().queryByText(clockChangeWarning)).not.toBeInTheDocument()
})

test('the clock-change warning goes away when the time is changed to a normal one', async () => {
  const { user } = await renderOnDay('2026-03-29')
  await screen.findByText('No entries')

  await fillAddForm(user, { start: '02:30', end: '04:00' })
  expect(addForm().getByText(clockChangeWarning)).toBeInTheDocument()

  await fillAddForm(user, { start: '01:30' })

  expect(addForm().queryByText(clockChangeWarning)).not.toBeInTheDocument()
})

test('warns once in the add row when the prefilled start and end are the same time that occurs twice', async () => {
  await renderOnDay('2026-10-25', [
    { date: '2026-10-25', start: '01:00', end: '02:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('02:30', '02:30')

  expect(
    addForm().getAllByText(
      '02:30 occurs twice on Sun 25 Oct (the clocks go back); the first one is used.',
    ),
  ).toHaveLength(1)
})

test('warns right away in the editor of an entry whose start occurs twice', async () => {
  const { user } = await renderOnDay('2026-10-25', [
    { date: '2026-10-25', start: '02:30', end: '04:00', label: 'Client' },
  ])
  const [entry] = await findEntries(1)

  const editor = await openEntry(user, entry.item)

  expect(
    editor.getByText(
      '02:30 occurs twice on Sun 25 Oct (the clocks go back); the first one is used.',
    ),
  ).toBeInTheDocument()
  expect(editor.queryByRole('alert')).not.toBeInTheDocument()
})

// Label is a combobox, as in the prototype: typing a few letters suggests the
// labels that contain them, those that start with them first. Arrow keys move
// the active suggestion, Enter or Tab picks it, a click picks it and keeps
// focus in Label, Esc closes only the list.

const suggestionLabels = [
  { name: 'Project', billable: true },
  { name: 'Support', billable: true },
  { name: 'Lunch', billable: false },
  { name: 'Projects', billable: true },
]

/** The Label field of the add row, or of the given editor. */
function labelField(scope = addForm()) {
  return scope.getByRole('combobox', { name: 'Label' })
}

/** The options of the open suggestion list; none while it is closed. */
function suggestionOptions() {
  const list = screen.queryByRole('listbox')
  return list ? within(list).queryAllByRole('option') : []
}

/** The name shown in a suggestion, without its billable help. */
function suggestionName(option: HTMLElement) {
  return (option.textContent ?? '')
    .replace(/(Non-billable|Billable)$/, '')
    .trim()
}

/** The names of the labels in the open suggestion list, in order. */
function suggestedLabels() {
  return suggestionOptions().map(suggestionName)
}

/** The suggestion with this name. */
function suggestion(name: string) {
  const found = suggestionOptions().find(
    (option) => suggestionName(option) === name,
  )
  if (!found) throw new Error(`no suggestion ${name}: ${suggestedLabels()}`)
  return found
}

/** The name of the active suggestion, if any. */
function activeSuggestion() {
  const active = suggestionOptions().filter(
    (option) => option.getAttribute('aria-selected') === 'true',
  )
  expect(active.length).toBeLessThanOrEqual(1)
  return active[0] && suggestionName(active[0])
}

/** Checks that the suggestion list of this Label field is closed. */
function expectListClosed(field: HTMLElement) {
  expect(field).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
}

test('Label is an empty combobox with a placeholder in a new add row', async () => {
  await renderPage(workLabels)
  await screen.findByText('No entries')

  const label = labelField()
  expect(label).toHaveValue('')
  expect(label).toHaveAttribute('placeholder', 'Type a few letters')
  expect(label).toHaveAttribute('aria-autocomplete', 'list')
  expectListClosed(label)
})

test('Label suggests all labels on focus, none of them active', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')
  const label = labelField()

  await user.click(label)

  expect(label).toHaveAttribute('aria-expanded', 'true')
  const list = screen.getByRole('listbox')
  expect(label).toHaveAttribute('aria-controls', list.id)
  expect(suggestedLabels()).toEqual(['Admin', 'Client'])
  expect(activeSuggestion()).toBeUndefined()
  expect(label).not.toHaveAttribute('aria-activedescendant')
})

test('typing in Label suggests the labels that contain the letters, those that start with them first', async () => {
  const { user } = await renderPage(suggestionLabels)
  await screen.findByText('No entries')
  const label = labelField()

  await user.type(label, 'p')

  expect(suggestedLabels()).toEqual(['Project', 'Projects', 'Support'])
  expect(activeSuggestion()).toBe('Project')
  expect(label).toHaveAttribute(
    'aria-activedescendant',
    suggestion('Project').id,
  )
  // The matched letters are highlighted.
  expect(suggestion('Project').querySelector('mark')).toHaveTextContent('P')
  expect(suggestion('Support').querySelector('mark')).toHaveTextContent('p')

  await user.type(label, 'roj')

  expect(suggestedLabels()).toEqual(['Project', 'Projects'])
  expect(suggestion('Projects').querySelector('mark')).toHaveTextContent('Proj')
})

test('each suggested label shows whether it is billable', async () => {
  const { user } = await renderPage(suggestionLabels)
  await screen.findByText('No entries')

  await user.type(labelField(), 'u')

  expect(suggestedLabels()).toEqual(['Lunch', 'Support'])
  expect(within(suggestion('Lunch')).getByText('Non-billable')).toBeVisible()
  expect(within(suggestion('Support')).getByText('Billable')).toBeVisible()
})

test('the arrow keys move the active suggestion', async () => {
  const { user } = await renderPage(suggestionLabels)
  await screen.findByText('No entries')
  const label = labelField()
  await user.type(label, 'p')

  await user.keyboard('{ArrowDown}')
  expect(activeSuggestion()).toBe('Projects')
  expect(label).toHaveAttribute(
    'aria-activedescendant',
    suggestion('Projects').id,
  )

  await user.keyboard('{ArrowDown}')
  expect(activeSuggestion()).toBe('Support')

  await user.keyboard('{ArrowUp}')
  expect(activeSuggestion()).toBe('Projects')
})

test('Enter picks the active suggestion without adding the entry', async () => {
  const { user, entries, ids } = await renderPage(suggestionLabels)
  await screen.findByText('No entries')
  await fillAddForm(user, { start: '09:00', end: '10:00' })
  const label = labelField()
  await user.type(label, 'p')
  await user.keyboard('{ArrowDown}')

  await user.keyboard('{Enter}')

  expect(label).toHaveValue('Projects')
  expectListClosed(label)
  expect(label).toHaveFocus()
  expect(addForm().queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByText('No entries')).toBeInTheDocument()

  // With the list closed, Enter adds the entry.
  await user.keyboard('{Enter}')

  await findEntries(1)
  expect(await savedEntries(entries)).toEqual([
    { time: '09:00-10:00', labelId: ids.get('Projects'), description: '' },
  ])
})

test('Tab picks the active suggestion', async () => {
  const { user } = await renderPage(suggestionLabels)
  await screen.findByText('No entries')
  const label = labelField()
  await user.type(label, 'sup')

  await user.tab()

  expect(label).toHaveValue('Support')
  expect(label).not.toHaveFocus()
  expectListClosed(label)
  expect(label).toHaveAccessibleDescription('Billable')
})

test('clicking a suggestion picks it and keeps focus in Label', async () => {
  const { user } = await renderPage(suggestionLabels)
  await screen.findByText('No entries')
  const label = labelField()
  await user.type(label, 'p')

  await user.click(suggestion('Support'))

  expect(label).toHaveValue('Support')
  expect(label).toHaveFocus()
  expectListClosed(label)
})

test('Esc in Label closes only the list; a second Esc resets the add row', async () => {
  const { user } = await renderPage(workLabels, [
    { date: '2026-11-18', start: '09:00', end: '10:30', label: 'Client' },
  ])
  await findEntries(1)
  await expectAddTimes('10:30', '10:30')
  await fillAddForm(user, { end: '12:00' })
  const label = labelField()
  await user.type(label, 'cl')

  await user.keyboard('{Escape}')

  expectListClosed(label)
  expect(label).toHaveValue('cl')
  expect(addForm().getByLabelText('End')).toHaveValue('12:00')

  await user.keyboard('{Escape}')

  await expectAddRowReset('10:30', '10:30')
})

test('Esc in Label of the editor closes only the list; a second Esc closes the editor', async () => {
  const { user, entries } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  const before = await savedEntries(entries)
  const editor = await openEntry(user, first.item)
  const label = labelField(editor)
  await user.click(label)
  expect(label).toHaveAttribute('aria-expanded', 'true')

  await user.keyboard('{Escape}')

  expectListClosed(label)
  expect(editorShown()).toBe(true)

  await user.keyboard('{Escape}')

  expect(editorShown()).toBe(false)
  expect(await savedEntries(entries)).toEqual(before)
})

test('Enter in Label adds the entry when the list is closed', async () => {
  const { user, entries, ids } = await renderPage(workLabels)
  await screen.findByText('No entries')
  await fillAddForm(user, { start: '09:00', end: '10:00', label: 'Client' })
  await user.keyboard('{Escape}')
  expectListClosed(labelField())

  await user.keyboard('{Enter}')

  await findEntries(1)
  expect(await savedEntries(entries)).toEqual([
    { time: '09:00-10:00', labelId: ids.get('Client'), description: '' },
  ])
})

test('leaving Label closes the list', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')
  const label = labelField()
  await user.click(label)
  expect(label).toHaveAttribute('aria-expanded', 'true')

  await user.click(addForm().getByLabelText('Start'))

  expectListClosed(label)
})

test('a typed label name counts as that label, ignoring case', async () => {
  const { user, entries, ids } = await renderPage(workLabels)
  await screen.findByText('No entries')

  await addEntry(user, { start: '09:00', end: '10:00', label: 'client' })

  const [entry] = await findEntries(1)
  expect(entry).toMatchObject({ label: 'Client' })
  expect(await savedEntries(entries)).toEqual([
    { time: '09:00-10:00', labelId: ids.get('Client'), description: '' },
  ])
})

test('rejects a typed label name that is no label', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')

  await addEntry(user, { start: '09:00', end: '10:00', label: 'Travel' })

  expect(await addForm().findByRole('alert')).toHaveTextContent(
    'There is no label “Travel”. Pick one from the list or add it in Settings.',
  )
  expect(labelField()).toHaveValue('Travel')
  expect(screen.getByText('No entries')).toBeInTheDocument()
})

test('the billable help of Label follows the typed or picked label', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')
  const label = labelField()

  await user.type(label, 'Cli')
  expect(label).not.toHaveAccessibleDescription(/billable/i)

  await user.type(label, 'ent')
  expect(label).toHaveAccessibleDescription('Billable')

  await user.clear(label)
  await user.type(label, 'ad{Enter}')
  expect(label).toHaveValue('Admin')
  expect(label).toHaveAccessibleDescription('Non-billable')
})

test('the editor shows a deleted label and keeps it when Label is not changed', async () => {
  const { user, entries, ids } = await renderPage(workLabels, twoEntries, [
    'Admin',
  ])
  const [, second] = await findEntries(2)
  const editor = await openEntry(user, second.item)
  expect(labelField(editor)).toHaveValue('Admin (deleted)')
  const description = editor.getByRole('combobox', { name: 'Description' })
  await user.clear(description)
  await user.type(description, 'Archive')

  await user.click(editor.getByRole('button', { name: 'Save' }))

  await waitFor(async () =>
    expect((await savedEntries(entries))[1]).toEqual({
      time: '15:00-16:00',
      labelId: ids.get('Admin'),
      description: 'Archive',
    }),
  )
  expect(editorShown()).toBe(false)
  expect(listedEntries()[1]).toMatchObject({ label: 'Admin (deleted)' })
})

test('the editor does not suggest deleted labels, and picking another replaces a deleted one', async () => {
  const { user, entries, ids } = await renderPage(workLabels, twoEntries, [
    'Admin',
  ])
  const [, second] = await findEntries(2)
  const editor = await openEntry(user, second.item)
  const label = labelField(editor)

  await user.clear(label)
  expect(suggestedLabels()).toEqual(['Client'])
  await user.type(label, 'ad')
  expect(suggestedLabels()).toEqual([])

  await user.clear(label)
  await user.type(label, 'cl{Enter}')
  expect(label).toHaveValue('Client')
  await user.click(editor.getByRole('button', { name: 'Save' }))

  await waitFor(async () =>
    expect((await savedEntries(entries))[1].labelId).toBe(ids.get('Client')),
  )
  expect(listedEntries()[1]).toMatchObject({ label: 'Client' })
})

test('the editor shows "(unknown label)" for a label that is not stored and keeps it on Save', async () => {
  const { user } = await renderWithUnknownLabel(
    [],
    [{ start: '09:00', end: '10:00', description: 'Orphan' }],
  )
  const [entry] = await findEntries(1)
  const editor = await openEntry(user, entry.item)
  expect(labelField(editor)).toHaveValue('(unknown label)')
  const end = editor.getByLabelText('End')
  await user.clear(end)
  await user.type(end, '10:30')

  await user.click(editor.getByRole('button', { name: 'Save' }))

  await waitFor(() => expect(editorShown()).toBe(false))
  expect(listedEntries()[0]).toMatchObject({
    end: '10:30',
    label: '(unknown label)',
    description: 'Orphan',
  })
})

test('Esc that resets the add row leaves the Label list closed, and a following Enter fills no label', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')
  const label = labelField()
  await user.type(label, 'Travel')
  expectListClosed(label)

  await user.keyboard('{Escape}')

  expect(label).toHaveValue('')
  expectListClosed(label)

  await user.keyboard('{Enter}')

  expect(labelField()).toHaveValue('')
  expectListClosed(labelField())
})

test('a label name typed before the labels arrive counts as that label once they do', async () => {
  const entryRepository = new InMemoryRepository<Entry>()
  const labelService = createLabelService(
    new InMemoryRepository<Label>(),
    entryRepository,
    clock,
  )
  const created = await labelService.create('Client', { billable: true })
  if (!created.ok) throw new Error('could not seed label Client')
  const client = created.value
  const entryService = createEntryService(entryRepository, clock)
  const row = (labels: Label[]) => (
    <AddEntryRow
      entries={entryService}
      date={today}
      labels={labels}
      descriptions={[]}
      timeZone={timeZone}
      prefill={undefined}
      warn={() => undefined}
      focused={false}
      onAdded={() => {}}
    />
  )
  const { rerender } = render(row([]))
  const user = userEvent.setup()
  await fillAddForm(user, { start: '09:00', end: '10:00', label: 'Client' })

  rerender(row([client]))

  expect(labelField()).toHaveAccessibleDescription('Billable')

  await user.click(addForm().getByRole('button', { name: 'Add' }))

  await waitFor(async () =>
    expect(await savedEntries(entryService)).toEqual([
      { time: '09:00-10:00', labelId: client.id, description: '' },
    ]),
  )
})

test('Enter while composing text (IME) does not pick the active suggestion', async () => {
  const { user } = await renderPage(suggestionLabels)
  await screen.findByText('No entries')
  const label = labelField()
  await user.type(label, 'p')
  expect(activeSuggestion()).toBe('Project')

  fireEvent.keyDown(label, { key: 'Enter', isComposing: true })

  expect(label).toHaveValue('p')
  expect(label).toHaveAttribute('aria-expanded', 'true')
  expect(activeSuggestion()).toBe('Project')
})

test('pressing on a suggestion does not pick it yet; the click does', async () => {
  const { user } = await renderPage(suggestionLabels)
  await screen.findByText('No entries')
  const label = labelField()
  await user.type(label, 'p')

  fireEvent.pointerDown(suggestion('Support'))

  expect(label).toHaveValue('p')
  expect(label).toHaveAttribute('aria-expanded', 'true')

  await user.click(suggestion('Support'))

  expect(label).toHaveValue('Support')
  expect(label).toHaveFocus()
})

test('pressing the mouse on the suggestion list keeps focus in the field', async () => {
  const { user } = await renderPage(suggestionLabels)
  await screen.findByText('No entries')
  await user.type(labelField(), 'p')

  // fireEvent returns false when the default was prevented.
  expect(fireEvent.mouseDown(suggestion('Support'))).toBe(false)
  expect(fireEvent.mouseDown(screen.getByRole('listbox'))).toBe(false)
})

test('the Label list is named after its field', async () => {
  const { user } = await renderPage(workLabels)
  await screen.findByText('No entries')

  await user.click(labelField())

  expect(screen.getByRole('listbox', { name: 'Label' })).toBeVisible()
})

// Description is a combobox too: typing suggests earlier descriptions that
// contain the letters, most recently used first, each with the label it was
// used with last. Picking one also fills in that label, unless it is deleted,
// and keeps focus in Description. The list does not open on focus, only once
// you type or press ↓.

const descriptionLabels = [
  { name: 'Client', billable: true },
  { name: 'Admin', billable: false },
  { name: 'Support', billable: true },
]

/** Entries on earlier days; most recently used first: Customer call, Daily standup, Invoice export API. */
const earlierEntries: SeedEntry[] = [
  {
    date: '2026-11-16',
    start: '09:00',
    end: '10:00',
    label: 'Client',
    description: 'Invoice export API',
  },
  {
    date: '2026-11-17',
    start: '09:00',
    end: '09:15',
    label: 'Admin',
    description: 'Daily standup',
  },
  {
    date: '2026-11-17',
    start: '10:00',
    end: '11:00',
    label: 'Support',
    description: 'Customer call',
  },
]

/** The Description field of the add row, or of the given editor. */
function descriptionField(scope = addForm()) {
  return scope.getByRole('combobox', { name: 'Description' })
}

/** The description shown in a suggestion, without its label chip. */
function suggestedDescription(option: HTMLElement) {
  const copy = option.cloneNode(true) as HTMLElement
  copy.querySelector('.chip')?.remove()
  return (copy.textContent ?? '').trim()
}

/** The descriptions in the open suggestion list, in order. */
function suggestedDescriptions() {
  return suggestionOptions().map(suggestedDescription)
}

/** The suggestion with this description. */
function descriptionSuggestion(description: string) {
  const found = suggestionOptions().find(
    (option) => suggestedDescription(option) === description,
  )
  if (!found) {
    throw new Error(
      `no suggestion ${description}: ${suggestedDescriptions().join(', ')}`,
    )
  }
  return found
}

/** The label chip of a suggestion, if any. */
function chipOf(option: HTMLElement) {
  return option.querySelector('.chip')
}

test('Description is an empty combobox with a placeholder whose list does not open on focus', async () => {
  const { user } = await renderPage(descriptionLabels, earlierEntries)
  await screen.findByText('No entries')
  const description = descriptionField()
  expect(description).toHaveValue('')
  expect(description).toHaveAttribute(
    'placeholder',
    'Type to see earlier descriptions',
  )
  expect(description).toHaveAttribute('aria-autocomplete', 'list')

  await user.click(description)

  expect(description).toHaveFocus()
  expectListClosed(description)
})

test('typing in Description suggests earlier descriptions with their label, most recent first', async () => {
  const { user } = await renderPage(descriptionLabels, earlierEntries)
  await screen.findByText('No entries')
  const description = descriptionField()

  await user.type(description, 'a')

  expect(description).toHaveAttribute('aria-expanded', 'true')
  expect(description).toHaveAttribute(
    'aria-controls',
    screen.getByRole('listbox').id,
  )
  expect(suggestedDescriptions()).toEqual([
    'Customer call',
    'Daily standup',
    'Invoice export API',
  ])
  expect(activeSuggestion()).toBeDefined()
  expect(description).toHaveAttribute(
    'aria-activedescendant',
    descriptionSuggestion('Customer call').id,
  )
  // The matched letters are highlighted.
  expect(
    descriptionSuggestion('Customer call').querySelector('mark'),
  ).toHaveTextContent('a')
  expect(
    descriptionSuggestion('Invoice export API').querySelector('mark'),
  ).toHaveTextContent('A')
  // Each with the chip of its label, "nb" when it is not billable.
  const support = chipOf(descriptionSuggestion('Customer call'))
  expect(support).toHaveTextContent('Support')
  expect(support).not.toHaveClass('nb')
  const admin = chipOf(descriptionSuggestion('Daily standup'))
  expect(admin).toHaveTextContent('Admin')
  expect(admin).toHaveClass('nb')

  await user.type(description, 'nd')

  expect(suggestedDescriptions()).toEqual(['Daily standup'])
  expect(
    descriptionSuggestion('Daily standup').querySelector('mark'),
  ).toHaveTextContent('and')
})

test('typing in Description that matches no earlier description shows no list', async () => {
  const { user } = await renderPage(descriptionLabels, earlierEntries)
  await screen.findByText('No entries')
  const description = descriptionField()

  await user.type(description, 'xyz')

  expectListClosed(description)
})

test('ArrowDown in an empty Description opens the most recent descriptions, none of them active', async () => {
  const { user } = await renderPage(descriptionLabels, earlierEntries)
  await screen.findByText('No entries')
  const description = descriptionField()
  await user.click(description)

  await user.keyboard('{ArrowDown}')

  expect(description).toHaveAttribute('aria-expanded', 'true')
  expect(suggestedDescriptions()).toEqual([
    'Customer call',
    'Daily standup',
    'Invoice export API',
  ])
  expect(activeSuggestion()).toBeUndefined()
  expect(description).not.toHaveAttribute('aria-activedescendant')
})

test('Enter picks a description and its label, keeps focus in Description, then a second Enter adds the entry', async () => {
  const { user, entries, ids } = await renderPage(
    descriptionLabels,
    earlierEntries,
  )
  await screen.findByText('No entries')
  await fillAddForm(user, { start: '13:00', end: '14:00', label: 'Client' })
  const description = descriptionField()
  await user.type(description, 'stand')

  await user.keyboard('{Enter}')

  expect(description).toHaveValue('Daily standup')
  expect(description).toHaveFocus()
  expectListClosed(description)
  // The label used with it last replaces the one already chosen.
  expect(labelField()).toHaveValue('Admin')
  expect(labelField()).toHaveAccessibleDescription('Non-billable')
  expect(screen.getByText('No entries')).toBeInTheDocument()

  await user.keyboard('{Enter}')

  await findEntries(1)
  expect(await savedEntries(entries)).toEqual([
    {
      time: '13:00-14:00',
      labelId: ids.get('Admin'),
      description: 'Daily standup',
    },
  ])
})

test('clicking a description picks it and its label and keeps focus in Description', async () => {
  const { user } = await renderPage(descriptionLabels, earlierEntries)
  await screen.findByText('No entries')
  const description = descriptionField()
  await user.type(description, 'c')

  await user.click(descriptionSuggestion('Customer call'))

  expect(description).toHaveValue('Customer call')
  expect(description).toHaveFocus()
  expectListClosed(description)
  expect(labelField()).toHaveValue('Support')
  expect(labelField()).toHaveAccessibleDescription('Billable')
})

test('a description whose last label is deleted has no chip, and picking it leaves Label as it was', async () => {
  const { user } = await renderPage(descriptionLabels, earlierEntries, [
    'Support',
  ])
  await screen.findByText('No entries')
  await fillAddForm(user, { label: 'Client' })
  const description = descriptionField()
  await user.type(description, 'cust')

  expect(suggestedDescriptions()).toEqual(['Customer call'])
  expect(chipOf(descriptionSuggestion('Customer call'))).toBeNull()

  await user.keyboard('{Enter}')

  expect(description).toHaveValue('Customer call')
  expect(labelField()).toHaveValue('Client')
  expect(labelField()).toHaveAccessibleDescription('Billable')
})

test('Esc in Description closes only the list; a second Esc resets the add row', async () => {
  const { user } = await renderPage(descriptionLabels, earlierEntries)
  await screen.findByText('No entries')
  const start = addForm().getByLabelText('Start')
  const end = addForm().getByLabelText('End')
  const prefill = [
    (start as HTMLInputElement).value,
    (end as HTMLInputElement).value,
  ] as const
  await fillAddForm(user, { end: '23:00' })
  const description = descriptionField()
  await user.type(description, 'stand')

  await user.keyboard('{Escape}')

  expectListClosed(description)
  expect(description).toHaveValue('stand')
  expect(end).toHaveValue('23:00')

  await user.keyboard('{Escape}')

  await expectAddRowReset(...prefill)
})

test('an added description is suggested in the next add row', async () => {
  const { user } = await renderPage(descriptionLabels)
  await screen.findByText('No entries')

  await addEntry(user, {
    start: '09:00',
    end: '10:00',
    label: 'Client',
    description: 'Quarterly report',
  })
  await findEntries(1)
  await user.type(descriptionField(), 'quar')

  expect(suggestedDescriptions()).toEqual(['Quarterly report'])
  expect(chipOf(descriptionSuggestion('Quarterly report'))).toHaveTextContent(
    'Client',
  )
})

test('the editor suggests earlier descriptions, and picking one replaces the label', async () => {
  const { user, entries, ids } = await renderPage(descriptionLabels, [
    ...earlierEntries,
    {
      date: '2026-11-18',
      start: '09:00',
      end: '10:00',
      label: 'Client',
      description: 'Review',
    },
  ])
  const [entry] = await findEntries(1)
  const editor = await openEntry(user, entry.item)
  const description = descriptionField(editor)
  await user.clear(description)

  await user.type(description, 'stand')

  expect(suggestedDescriptions()).toEqual(['Daily standup'])

  await user.keyboard('{Enter}')

  expect(description).toHaveValue('Daily standup')
  expect(description).toHaveFocus()
  expect(labelField(editor)).toHaveValue('Admin')
  expect(editorShown()).toBe(true)

  await user.click(editor.getByRole('button', { name: 'Save' }))

  await waitFor(async () =>
    expect(await savedEntries(entries)).toEqual([
      {
        time: '09:00-10:00',
        labelId: ids.get('Admin'),
        description: 'Daily standup',
      },
    ]),
  )
  expect(listedEntries()[0]).toMatchObject({
    label: 'Admin',
    description: 'Daily standup',
  })
})

test('the Description list is named after its field', async () => {
  const { user } = await renderPage(descriptionLabels, earlierEntries)
  await screen.findByText('No entries')

  await user.type(descriptionField(), 'a')

  expect(screen.getByRole('listbox', { name: 'Description' })).toBeVisible()
})

/** An error of a storage that failed, reported to a storage status the way the app's repositories do. */
async function reportedStorageError(): Promise<unknown> {
  const fail = () => Promise.reject(new Error('The storage failed'))
  const failing: Repository<Label> = { all: fail, get: fail, save: fail }
  const reporting = new ReportingRepository(
    failing,
    createStorageStatus(),
    'test',
  )
  return reporting.all().then(
    () => {
      throw new Error('the failing storage did not fail')
    },
    (error: unknown) => error,
  )
}

/** Makes every save of the in-memory storage fail from now on, as a full storage does. */
async function failSaves() {
  const error = await reportedStorageError()
  return vi.spyOn(InMemoryRepository.prototype, 'save').mockRejectedValue(error)
}

/** Lets a failed storage action finish, so a rejection it leaves unhandled is reported in this test. */
async function settle() {
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
}

test('a failed add keeps the typed values in the add row', async () => {
  const { user, entries } = await renderPage(workLabels)
  await screen.findByText('No entries')
  const save = await failSaves()

  await addEntry(user, {
    start: '09:00',
    end: '10:30',
    label: 'Client',
    description: 'Review',
  })
  await waitFor(() => expect(save).toHaveBeenCalled())
  await settle()

  const row = addForm()
  expect(row.getByLabelText('Start')).toHaveValue('09:00')
  expect(row.getByLabelText('End')).toHaveValue('10:30')
  expect(row.getByRole('combobox', { name: 'Label' })).toHaveValue('Client')
  expect(row.getByRole('combobox', { name: 'Description' })).toHaveValue(
    'Review',
  )
  expect(row.queryByRole('alert')).not.toBeInTheDocument()
  expect(listedEntries()).toEqual([])
  expect(await savedEntries(entries)).toEqual([])
})

test('a failed save keeps the editor open with the typed values', async () => {
  const { user, entries } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  const before = await savedEntries(entries)
  const editor = await openEntry(user, first.item)
  const save = await failSaves()

  await user.clear(editor.getByLabelText('End'))
  await user.type(editor.getByLabelText('End'), '11:15')
  await user.clear(editor.getByRole('combobox', { name: 'Description' }))
  await user.type(
    editor.getByRole('combobox', { name: 'Description' }),
    'Review',
  )
  await user.click(editor.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(save).toHaveBeenCalled())
  await settle()

  expect(editorShown()).toBe(true)
  expect(editor.getByLabelText('Start')).toHaveValue('09:00')
  expect(editor.getByLabelText('End')).toHaveValue('11:15')
  expect(editor.getByRole('combobox', { name: 'Description' })).toHaveValue(
    'Review',
  )
  expect(editor.queryByRole('alert')).not.toBeInTheDocument()
  expect(await savedEntries(entries)).toEqual(before)
})

test('a failed delete keeps the editor open and the entry', async () => {
  const { user, entries } = await renderPage(workLabels, twoEntries)
  const [first] = await findEntries(2)
  const before = await savedEntries(entries)
  const save = await failSaves()

  await deleteEntry(user, first.item)
  await waitFor(() => expect(save).toHaveBeenCalled())
  await settle()

  expect(editorShown()).toBe(true)
  const editor = within(screen.getByRole('form', { name: 'Edit entry' }))
  expect(editor.getByRole('combobox', { name: 'Description' })).toHaveValue(
    'Email',
  )
  expect(listedEntries()).toHaveLength(2)
  expect(await savedEntries(entries)).toEqual(before)
})

// A sync that stored records from another device raises `syncRevision`: the
// page loads again, but an open editor keeps what was typed in it.

/** Adds an entry straight to the services, as a sync does with one from another device. */
async function storeFromOtherDevice(
  entries: ReturnType<typeof createEntryService>,
  labelId: string | undefined,
  { date, start, end, description = '' }: Omit<SeedEntry, 'label'>,
) {
  const added = await entries.add({
    date: Temporal.PlainDate.from(date),
    start: Temporal.PlainTime.from(start),
    end: Temporal.PlainTime.from(end),
    labelId: labelId ?? '',
    description,
    timeZone,
  })
  if (!added.ok) throw new Error(`could not store entry: ${added.error}`)
}

test('a raised syncRevision shows an entry stored meanwhile, with the worked hours and the prefill', async () => {
  const { entries, ids, syncedTo } = await renderPage(workLabels, twoEntries)
  await findEntries(2)
  expect(screen.getByText('1:00 worked')).toBeInTheDocument()
  expect(addForm().getByLabelText('Start')).toHaveValue('16:00')

  await storeFromOtherDevice(entries, ids.get('Client'), {
    date: '2026-11-18',
    start: '16:00',
    end: '17:30',
    description: 'Review',
  })
  syncedTo(1)

  await waitFor(() => expect(listedEntries()).toHaveLength(3))
  expect(listedEntries()[2]).toMatchObject({
    start: '16:00',
    end: '17:30',
    label: 'Client',
    description: 'Review',
  })
  expect(await screen.findByText('2:30 worked')).toBeInTheDocument()
  await waitFor(() =>
    expect(addForm().getByLabelText('Start')).toHaveValue('17:30'),
  )
})

test('a raised syncRevision keeps an open entry editor, its typed text and its focus; Save then saves it', async () => {
  const { user, entries, ids, syncedTo } = await renderPage(
    workLabels,
    twoEntries,
  )
  const [first] = await findEntries(2)
  const editor = await openEntry(user, first.item)
  const description = editor.getByRole('combobox', { name: 'Description' })
  await user.clear(description)
  await user.type(description, 'Not saved yet')

  await storeFromOtherDevice(entries, ids.get('Client'), {
    date: '2026-11-18',
    start: '12:00',
    end: '13:00',
    description: 'Lunch meeting',
  })
  syncedTo(1)

  await waitFor(() => expect(listedEntries()).toHaveLength(3))
  expect(listedEntries()[1]).toMatchObject({
    start: '12:00',
    end: '13:00',
    description: 'Lunch meeting',
  })
  expect(editorShown()).toBe(true)
  expect(listedEntries()[0]).toMatchObject({ open: true })
  expect(description).toHaveValue('Not saved yet')
  expect(description).toHaveFocus()

  await user.click(editor.getByRole('button', { name: 'Save' }))

  await waitFor(() => expect(editorShown()).toBe(false))
  expect(listedEntries()[0]).toMatchObject({ description: 'Not saved yet' })
  expect((await savedEntries(entries))[0].description).toBe('Not saved yet')
})

test('a raised syncRevision keeps the text typed in the add row and its focus', async () => {
  const { user, entries, ids, syncedTo } = await renderPage(
    workLabels,
    twoEntries,
  )
  await findEntries(2)
  await fillAddForm(user, { description: 'Planning' })
  const description = addForm().getByRole('combobox', { name: 'Description' })

  await storeFromOtherDevice(entries, ids.get('Client'), {
    date: '2026-11-18',
    start: '16:00',
    end: '17:30',
  })
  syncedTo(1)

  await waitFor(() => expect(listedEntries()).toHaveLength(3))
  await waitFor(() =>
    expect(addForm().getByLabelText('Start')).toHaveValue('17:30'),
  )
  expect(addForm().getByRole('combobox', { name: 'Description' })).toBe(
    description,
  )
  expect(description).toHaveValue('Planning')
  expect(description).toHaveFocus()
})
