import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Temporal } from 'temporal-polyfill'
import { expect, onTestFinished, test, vi } from 'vitest'
import { fixedClock } from '../domain/clock.ts'
import {
  type ContractFields,
  createContractService,
} from '../domain/contracts.ts'
import { createEntryService } from '../domain/entries.ts'
import { createLabelService } from '../domain/labels.ts'
import type {
  Contract,
  Entry,
  ExpectedHours,
  Label,
} from '../domain/records.ts'
import { InMemoryRepository } from '../domain/repository.ts'
import { EntriesPage } from './EntriesPage.tsx'

// The arrow keys on the Entries page: ← → go to another period like a swipe, ↑ ↓ open the day above or below (#79).

const timeZone = 'Europe/Amsterdam'

/** Starts in week 45. */
const weekly: ContractFields = {
  startDate: '2026-11-02',
  billingCycle: 'week',
  billableLimit: 36 * 60,
  startingBalance: 0,
}

const monthly: ContractFields = {
  startDate: '2026-09-15',
  billingCycle: 'month',
  billableLimit: 150 * 60,
  startingBalance: 0,
}

/** An entry to seed on the Client label, like `{ date: '2026-11-18', start: '09:00', end: '10:00' }`. */
interface SeedEntry {
  date: string
  start: string
  end: string
}

/** Renders the Entries page on in-memory services, Wed 18 Nov 2026 at noon in Amsterdam (week 47). */
async function renderPage(
  contract: ContractFields = weekly,
  seedEntries: SeedEntry[] = [],
) {
  const clock = fixedClock(
    Temporal.PlainDate.from('2026-11-18')
      .toZonedDateTime({ timeZone, plainTime: '12:00' })
      .toInstant(),
  )
  const entryRepository = new InMemoryRepository<Entry>()
  const labels = createLabelService(
    new InMemoryRepository<Label>(),
    entryRepository,
    clock,
  )
  const entries = createEntryService(entryRepository, clock)
  const contracts = createContractService(
    new InMemoryRepository<Contract>(),
    new InMemoryRepository<ExpectedHours>(),
    clock,
  )
  const label = await labels.create('Client', { billable: true })
  if (!label.ok) throw new Error(`could not seed label: ${label.error}`)
  const saved = await contracts.save(contract)
  if (!saved.ok) throw new Error(`could not seed contract: ${saved.error}`)
  for (const seed of seedEntries) {
    const added = await entries.add({
      date: Temporal.PlainDate.from(seed.date),
      start: Temporal.PlainTime.from(seed.start),
      end: Temporal.PlainTime.from(seed.end),
      labelId: label.value.id,
      description: '',
      timeZone,
    })
    if (!added.ok) throw new Error(`could not seed entry: ${added.error}`)
  }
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
  const { unmount, rerender } = render(page(0))
  return {
    user: userEvent.setup(),
    unmount,
    contracts,
    /** Shows the page as after a sync that stored records from another device. */
    syncedTo: (syncRevision: number) => rerender(page(syncRevision)),
  }
}

/** Queries inside the period bar. */
function bar() {
  const found = document.querySelector<HTMLElement>('div.period-bar')
  if (!found) throw new Error('there is no period bar')
  return within(found)
}

/** Waits until the bar shows this period and the list this open day, e.g. "Friday 13 November 2026". */
async function waitForPeriod(title: string, openDay: string) {
  await waitFor(() => {
    expect(bar().getByRole('heading', { level: 2 })).toHaveTextContent(title)
    expect(screen.getByRole('heading', { level: 3 })).toHaveAccessibleName(
      openDay,
    )
  })
}

// The weeks of the weekly contract.
const week45 = () => waitForPeriod('Week 45', 'Friday 6 November 2026')
const week46 = () => waitForPeriod('Week 46', 'Friday 13 November 2026')
const week47 = () => waitForPeriod('Week 47', 'Wednesday 18 November 2026')

/** Waits until the first period is known, so going back is possible. */
async function waitForPrevious(name = 'Previous week') {
  await waitFor(() => expect(bar().getByRole('button', { name })).toBeEnabled())
}

function dayList() {
  const found = document.querySelector<HTMLElement>('div.day-list')
  if (!found) throw new Error('there is no day list')
  return found
}

/** The section of the open day. */
function activeDay() {
  const found = document.querySelector<HTMLElement>('section.day.active')
  if (!found) throw new Error('there is no open day')
  return found
}

/** Waits until this day is open, e.g. "Tuesday 17 November". */
async function waitForActive(name: string) {
  await waitFor(() => expect(activeDay()).toHaveAttribute('aria-label', name))
}

/** Presses an arrow key with focus on the page; false when the keydown was `defaultPrevented`. */
function press(key: string, init: { altKey?: boolean; repeat?: boolean } = {}) {
  return fireEvent.keyDown(document, { key, ...init })
}

/** Scrolls the page down, and back to the top after the test. */
function scrollDown() {
  document.documentElement.scrollTop = 300
  onTestFinished(() => {
    document.documentElement.scrollTop = 0
  })
}

/** Checks that the page still shows week 47 as loaded, without a slide or a scroll. */
async function stillWeek47() {
  await week47()
  expect(dayList()).not.toHaveClass('slide-prev')
  expect(dayList()).not.toHaveClass('slide-next')
  expect(document.documentElement.scrollTop).toBe(300)
}

/** Stubs `scrollIntoView`, which jsdom lacks, until the end of the test. */
function stubScrollIntoView() {
  const scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll
  onTestFinished(() => {
    delete (Element.prototype as Partial<Element>).scrollIntoView
  })
  return scroll
}

/** The add row of the open day, once its prefill is shown. */
async function findAddRow() {
  const row = await screen.findByRole('form', { name: 'Add entry' })
  await waitFor(() =>
    expect(within(row).getByLabelText('Start')).not.toHaveValue(''),
  )
  return row
}

// ← and →

test('← goes to the previous week and → to the next one, like a swipe', async () => {
  await renderPage()
  await week47()
  await waitForPrevious()

  scrollDown()
  press('ArrowLeft')
  await week46()
  expect(dayList()).toHaveClass('slide-prev')
  expect(dayList()).not.toHaveClass('slide-next')
  expect(document.documentElement.scrollTop).toBe(0)

  press('ArrowLeft')
  await week45()
  expect(dayList()).toHaveClass('slide-prev')

  scrollDown()
  press('ArrowRight')
  await week46()
  expect(dayList()).toHaveClass('slide-next')
  expect(dayList()).not.toHaveClass('slide-prev')
  expect(document.documentElement.scrollTop).toBe(0)
})

test('← goes to the previous month', async () => {
  await renderPage(monthly)
  await waitForPeriod('November 2026', 'Wednesday 18 November 2026')
  await waitForPrevious('Previous month')

  press('ArrowLeft')

  await waitForPeriod('October 2026', 'Friday 30 October 2026')
  expect(dayList()).toHaveClass('slide-prev')
})

test('→ in the current week does nothing, like Next', async () => {
  await renderPage()
  await week47()
  await waitForPrevious()
  expect(bar().getByRole('button', { name: 'Next week' })).toBeDisabled()
  scrollDown()

  expect(press('ArrowRight')).toBe(true)

  await stillWeek47()
})

test('← in the first week does nothing', async () => {
  await renderPage()
  await week47()
  await waitForPrevious()
  press('ArrowLeft')
  await week46()
  press('ArrowLeft')
  await week45()
  const list = dayList()
  scrollDown()

  expect(press('ArrowLeft')).toBe(true)

  await week45()
  expect(dayList()).toBe(list)
  expect(document.documentElement.scrollTop).toBe(300)
})

// ↑ and ↓

test('↓ opens the day below and ↑ the day above', async () => {
  await renderPage()
  await week47()
  await waitForActive('Wednesday 18 November')

  press('ArrowDown')
  await waitForActive('Tuesday 17 November')
  press('ArrowDown')
  await waitForActive('Monday 16 November')
  press('ArrowUp')
  await waitForActive('Tuesday 17 November')
  press('ArrowUp')
  await waitForActive('Wednesday 18 November')
})

test('↑ on the top day and ↓ on the bottom day do nothing', async () => {
  await renderPage()
  await week47()
  await waitForActive('Wednesday 18 November')

  expect(press('ArrowUp')).toBe(true)
  await week47()
  await waitForActive('Wednesday 18 November')

  press('ArrowDown')
  press('ArrowDown')
  await waitForActive('Monday 16 November')
  expect(press('ArrowDown')).toBe(true)
  expect(bar().getByRole('heading', { level: 2 })).toHaveTextContent('Week 47')
  await waitForActive('Monday 16 November')
})

test('↑ and ↓ open weekend days too', async () => {
  await renderPage()
  await week47()
  await waitForPrevious()
  press('ArrowLeft')
  await week46()
  await waitForActive('Friday 13 November')

  press('ArrowUp')
  await waitForActive('Saturday 14 November')
  press('ArrowUp')
  await waitForActive('Sunday 15 November')
  press('ArrowUp')
  expect(bar().getByRole('heading', { level: 2 })).toHaveTextContent('Week 46')
  await waitForActive('Sunday 15 November')
  press('ArrowDown')
  press('ArrowDown')
  await waitForActive('Friday 13 November')
})

test('↑ and ↓ do not move focus into the add row', async () => {
  await renderPage()
  await week47()

  press('ArrowDown')
  await waitForActive('Tuesday 17 November')
  const row = await findAddRow()
  expect(row).not.toContainElement(document.activeElement as HTMLElement)

  press('ArrowUp')
  await waitForActive('Wednesday 18 November')
  const top = await findAddRow()
  expect(top).not.toContainElement(document.activeElement as HTMLElement)
})

test('↓ with focus in the period bar takes the focus away, like a swipe', async () => {
  await renderPage()
  await week47()
  await waitForPrevious()
  const previous = bar().getByRole('button', { name: 'Previous week' })
  previous.focus()
  expect(previous).toHaveFocus()

  fireEvent.keyDown(previous, { key: 'ArrowDown' })

  await waitForActive('Tuesday 17 November')
  expect(document.activeElement).toBe(document.body)
})

test('↓ scrolls the day it opens into view', async () => {
  const scroll = stubScrollIntoView()
  await renderPage()
  await week47()
  await waitForActive('Wednesday 18 November')
  expect(scroll).not.toHaveBeenCalled()

  press('ArrowDown')

  await waitForActive('Tuesday 17 November')
  await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1))
  expect(scroll).toHaveBeenCalledWith({ block: 'nearest' })
  expect(scroll.mock.contexts[0]).toBe(activeDay())
})

test('clicking a day or going to another week does not scroll a day into view', async () => {
  const scroll = stubScrollIntoView()
  const { user } = await renderPage()
  await week47()
  await waitForPrevious()

  await user.click(
    screen.getByRole('button', { name: 'Open Monday 16 November' }),
  )
  await waitForActive('Monday 16 November')
  await findAddRow()

  press('ArrowLeft')
  await week46()
  await findAddRow()

  expect(scroll).not.toHaveBeenCalled()
})

test('a day scrolled into view does not scroll again when the list loads again', async () => {
  const scroll = stubScrollIntoView()
  const { contracts, syncedTo } = await renderPage()
  await week47()
  await waitForActive('Wednesday 18 November')

  press('ArrowDown')
  await waitForActive('Tuesday 17 November')
  await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1))

  // A sync brings a monthly contract: the list loads the month, and Tuesday opens again.
  const saved = await contracts.save(monthly)
  if (!saved.ok) throw new Error(`could not change contract: ${saved.error}`)
  syncedTo(1)
  await waitForPeriod('November 2026', 'Tuesday 17 November 2026')
  await waitForActive('Tuesday 17 November')
  await findAddRow()

  expect(scroll).toHaveBeenCalledTimes(1)
})

// When the arrows do nothing

test('the arrows do nothing while typing in the add row', async () => {
  const { user } = await renderPage()
  await week47()
  await waitForPrevious()
  const start = within(await findAddRow()).getByLabelText('Start')
  await user.click(start)
  scrollDown()

  fireEvent.keyDown(start, { key: 'ArrowDown' })
  fireEvent.keyDown(start, { key: 'ArrowLeft' })

  await stillWeek47()
  await waitForActive('Wednesday 18 November')
  expect(start).toHaveFocus()
})

test('the arrows do nothing with Alt held', async () => {
  await renderPage()
  await week47()
  await waitForPrevious()
  scrollDown()

  expect(press('ArrowDown', { altKey: true })).toBe(true)
  expect(press('ArrowLeft', { altKey: true })).toBe(true)

  await stillWeek47()
  await waitForActive('Wednesday 18 November')
})

test('a handled arrow key does not also scroll the page', async () => {
  await renderPage()
  await week47()
  await waitForPrevious()

  expect(press('ArrowDown')).toBe(false)
  await waitForActive('Tuesday 17 November')
  expect(press('ArrowLeft')).toBe(false)
  await week46()
})

test('the arrows do nothing after the page is gone', async () => {
  const { unmount } = await renderPage()
  await week47()
  await waitForPrevious()

  unmount()

  expect(press('ArrowDown')).toBe(true)
  expect(press('ArrowLeft')).toBe(true)
})

test('the arrows do nothing on the buttons of the entry editor', async () => {
  const { user } = await renderPage(weekly, [
    { date: '2026-11-18', start: '09:00', end: '10:00' },
  ])
  await week47()
  await waitForPrevious()
  await user.click(await screen.findByRole('button', { name: /^09:00–/ }))
  const editor = within(await screen.findByRole('form', { name: 'Edit entry' }))
  const description = editor.getByRole('combobox', { name: 'Description' })
  await user.type(description, 'Typed change')
  const save = editor.getByRole('button', { name: 'Save' })
  save.focus()
  scrollDown()

  expect(fireEvent.keyDown(save, { key: 'ArrowDown' })).toBe(true)
  expect(fireEvent.keyDown(save, { key: 'ArrowLeft' })).toBe(true)

  await stillWeek47()
  await waitForActive('Wednesday 18 November')
  expect(screen.getByRole('form', { name: 'Edit entry' })).toBeInTheDocument()
  expect(
    within(screen.getByRole('form', { name: 'Edit entry' })).getByRole(
      'combobox',
      { name: 'Description' },
    ),
  ).toHaveValue('Typed change')
  expect(save).toHaveFocus()
})

test('the arrows do nothing on the Add button of the add row', async () => {
  await renderPage()
  await week47()
  await waitForPrevious()
  const add = within(await findAddRow()).getByRole('button', { name: 'Add' })
  add.focus()
  scrollDown()

  expect(fireEvent.keyDown(add, { key: 'ArrowDown' })).toBe(true)
  expect(fireEvent.keyDown(add, { key: 'ArrowLeft' })).toBe(true)

  await stillWeek47()
  await waitForActive('Wednesday 18 November')
  expect(add).toHaveFocus()
})

test('a held ← or → does not repeat, so it goes only one period', async () => {
  await renderPage()
  await week47()
  await waitForPrevious()
  scrollDown()

  expect(press('ArrowLeft', { repeat: true })).toBe(true)

  await stillWeek47()

  expect(press('ArrowLeft')).toBe(false)
  await week46()
  expect(press('ArrowRight', { repeat: true })).toBe(true)
  await week46()
})

test('a held ↑ or ↓ repeats, so it keeps opening the next day', async () => {
  await renderPage()
  await week47()
  await waitForActive('Wednesday 18 November')

  expect(press('ArrowDown')).toBe(false)
  await waitForActive('Tuesday 17 November')
  expect(press('ArrowDown', { repeat: true })).toBe(false)
  await waitForActive('Monday 16 November')
  expect(press('ArrowUp', { repeat: true })).toBe(false)
  await waitForActive('Tuesday 17 November')
})
