import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Temporal } from 'temporal-polyfill'
import { afterEach, expect, test, vi } from 'vitest'
import { fixedClock } from '../domain/clock.ts'
import {
  type ContractFields,
  createContractService,
} from '../domain/contracts.ts'
import type { Contract, ExpectedHours } from '../domain/records.ts'
import { InMemoryRepository } from '../domain/repository.ts'
import type { Repository } from '../domain/repository.ts'
import { ReportingRepository } from '../storage/reportingRepository.ts'
import { createStorageStatus } from '../storage/storageStatus.ts'
import { ContractPanel } from './ContractPanel.tsx'

const timeZone = 'Europe/Amsterdam'
// Wednesday 25 November 2026, 10:00 in Amsterdam; that week starts on Monday 23 November.
const clock = fixedClock(Temporal.Instant.from('2026-11-25T09:00:00Z'))

const savedContract: ContractFields = {
  startDate: '2026-11-02',
  billingCycle: 'week',
  billableLimit: 32 * 60,
  startingBalance: 0,
}

/**
 * Renders the panel on an in-memory contract service. With `seed` a contract
 * is saved first; with `expectedIn` it also gets expected hours for that
 * period start, which locks its cycle, start and limit.
 */
async function renderPanel(seed?: ContractFields, expectedIn?: string) {
  const contracts = createContractService(
    new InMemoryRepository<Contract>(),
    new InMemoryRepository<ExpectedHours>(),
    clock,
  )
  if (seed) {
    const saved = await contracts.save(seed)
    if (!saved.ok) throw new Error(`could not seed contract: ${saved.error}`)
    if (expectedIn) {
      const set = await contracts.setExpected(saved.value, expectedIn, 36 * 60)
      if (!set.ok) throw new Error(`could not seed expected: ${set.error}`)
    }
  }
  const panel = (syncRevision: number) => (
    <ContractPanel
      contracts={contracts}
      clock={clock}
      timeZone={timeZone}
      syncRevision={syncRevision}
    />
  )
  const { rerender } = render(panel(0))
  await screen.findByRole('heading', { name: 'Contract' })
  return {
    user: userEvent.setup(),
    contracts,
    /** Shows the panel as after a sync that stored records from another device. */
    syncedTo: (syncRevision: number) => rerender(panel(syncRevision)),
  }
}

function cycleButton(name: 'Week' | 'Month') {
  const group = screen.getByRole('group', { name: 'Billing cycle' })
  return within(group).getByRole('button', { name })
}

function limitField(cycle: 'week' | 'month' = 'week') {
  return screen.getByRole('textbox', {
    name: `Billable limit per ${cycle}`,
  }) as HTMLInputElement
}

function startField() {
  return screen.getByLabelText('Contract start') as HTMLInputElement
}

function balanceField() {
  return screen.getByRole('textbox', {
    name: 'Starting balance',
  }) as HTMLInputElement
}

function saveButton() {
  return screen.getByRole('button', { name: 'Save contract' })
}

async function replace(
  user: ReturnType<typeof userEvent.setup>,
  field: HTMLElement,
  text: string,
) {
  await user.clear(field)
  await user.type(field, text)
}

test('shows the heading and the hint', async () => {
  await renderPanel()

  expect(
    screen.getByText(
      'These settings drive how billed hours and the balance are calculated.',
    ),
  ).toBeInTheDocument()
})

test('without a contract, shows the defaults and stores nothing', async () => {
  const { contracts } = await renderPanel()

  expect(await screen.findByDisplayValue('36:00')).toBe(limitField())
  expect(cycleButton('Week')).toHaveAttribute('aria-pressed', 'true')
  expect(cycleButton('Month')).toHaveAttribute('aria-pressed', 'false')
  expect(startField()).toHaveAttribute('type', 'date')
  expect(startField()).toHaveValue('2026-11-23')
  expect(balanceField()).toHaveValue('0:00')
  expect(await contracts.current()).toBeUndefined()
})

test('shows the help texts', async () => {
  await renderPanel()

  expect(
    screen.getByText('With a monthly cycle everything is per month.'),
  ).toBeInTheDocument()
  expect(
    screen.getByText('The most you may bill in one week.'),
  ).toBeInTheDocument()
  expect(
    screen.getByText(
      'Use when you start halfway through a project. + is built up, − is still to work.',
    ),
  ).toBeInTheDocument()
})

test('speaks of a month when the monthly cycle is chosen', async () => {
  const { user } = await renderPanel()

  await user.click(cycleButton('Month'))

  expect(cycleButton('Month')).toHaveAttribute('aria-pressed', 'true')
  expect(cycleButton('Week')).toHaveAttribute('aria-pressed', 'false')
  expect(limitField('month')).toBeInTheDocument()
  expect(
    screen.getByText('The most you may bill in one month.'),
  ).toBeInTheDocument()
})

test('sets the limit that fits the chosen billing cycle', async () => {
  const { user } = await renderPanel()

  await user.click(cycleButton('Month'))
  expect(limitField('month')).toHaveValue('156:00')

  await user.click(cycleButton('Week'))
  expect(limitField('week')).toHaveValue('36:00')
})

test('replaces a typed limit when another billing cycle is chosen', async () => {
  const { user } = await renderPanel()

  await replace(user, limitField(), '40')
  await user.click(cycleButton('Month'))
  expect(limitField('month')).toHaveValue('156:00')

  await replace(user, limitField('month'), '140')
  await user.click(cycleButton('Week'))
  expect(limitField('week')).toHaveValue('36:00')
})

test.each([
  ['Week', 'week', '40'],
  ['Month', 'month', '140'],
] as const)(
  'keeps a typed limit when the selected cycle %s is clicked again',
  async (name, cycle, limit) => {
    const { user } = await renderPanel({
      ...savedContract,
      billingCycle: cycle,
    })

    await replace(user, limitField(cycle), limit)
    await user.click(cycleButton(name))

    expect(cycleButton(name)).toHaveAttribute('aria-pressed', 'true')
    expect(limitField(cycle)).toHaveValue(limit)
  },
)

test('saves the limit that came with the chosen billing cycle', async () => {
  const { user, contracts } = await renderPanel()

  await user.click(cycleButton('Month'))
  await user.click(saveButton())

  expect(await screen.findByRole('status')).toHaveTextContent('Contract saved')
  expect(await contracts.current()).toEqual(
    expect.objectContaining({ billingCycle: 'month', billableLimit: 9360 }),
  )
})

test('saves the defaults as the contract', async () => {
  const { user, contracts } = await renderPanel()

  await user.click(saveButton())

  expect(await screen.findByRole('status')).toHaveTextContent('Contract saved')
  expect(await contracts.current()).toEqual(
    expect.objectContaining({
      billingCycle: 'week',
      billableLimit: 36 * 60,
      startDate: '2026-11-23',
      startingBalance: 0,
      endDate: null,
    }),
  )
})

test('saves the entered values and shows them afterwards', async () => {
  const { user, contracts } = await renderPanel()

  await user.click(cycleButton('Month'))
  await replace(user, limitField('month'), '140')
  await replace(user, startField(), '2026-11-01')
  await replace(user, balanceField(), '5')
  await user.click(saveButton())

  expect(await screen.findByRole('status')).toHaveTextContent('Contract saved')
  expect(await contracts.current()).toEqual(
    expect.objectContaining({
      billingCycle: 'month',
      billableLimit: 140 * 60,
      startDate: '2026-11-01',
      startingBalance: 5 * 60,
    }),
  )
  expect(cycleButton('Month')).toHaveAttribute('aria-pressed', 'true')
  expect(limitField('month')).toHaveValue('140:00')
  expect(startField()).toHaveValue('2026-11-01')
  expect(balanceField()).toHaveValue('+5:00')
})

test('shows a saved contract', async () => {
  await renderPanel({ ...savedContract, startingBalance: -90 })

  expect(await screen.findByDisplayValue('32:00')).toBe(limitField())
  expect(cycleButton('Week')).toHaveAttribute('aria-pressed', 'true')
  expect(startField()).toHaveValue('2026-11-02')
  expect(balanceField()).toHaveValue('-1:30')
})

test('changes a saved contract', async () => {
  const { user, contracts } = await renderPanel(savedContract)
  await screen.findByDisplayValue('32:00')

  await replace(user, limitField(), '36:00')
  await user.click(saveButton())

  expect(await screen.findByRole('status')).toHaveTextContent('Contract saved')
  expect(await contracts.current()).toEqual(
    expect.objectContaining({ billableLimit: 36 * 60 }),
  )
})

test('rejects a billable limit of 0', async () => {
  const { user, contracts } = await renderPanel()

  await replace(user, limitField(), '0')
  await user.click(saveButton())

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The billable limit must be more than 0:00',
  )
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(await contracts.current()).toBeUndefined()
})

test.each(['36.5', 'abc'])('rejects %s as billable limit', async (text) => {
  const { user, contracts } = await renderPanel()

  await replace(user, limitField(), text)
  await user.click(saveButton())

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Use hours like 36 or 36:00',
  )
  expect(await contracts.current()).toBeUndefined()
})

test('rejects a starting balance that is not in hours', async () => {
  const { user, contracts } = await renderPanel()

  await replace(user, balanceField(), 'abc')
  await user.click(saveButton())

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Use hours like 36 or 36:00',
  )
  expect(await contracts.current()).toBeUndefined()
})

test('locks cycle, limit and start once expected hours are entered', async () => {
  await renderPanel(savedContract, '2026-11-23')
  await screen.findByDisplayValue('32:00')

  expect(cycleButton('Week')).toBeDisabled()
  expect(cycleButton('Month')).toBeDisabled()
  expect(limitField()).toBeDisabled()
  expect(startField()).toBeDisabled()
  expect(balanceField()).toBeEnabled()
  expect(
    screen.getByText('Locked: expected hours are entered for this contract'),
  ).toBeInTheDocument()
})

test('does not lock a contract without expected hours', async () => {
  await renderPanel(savedContract)
  await screen.findByDisplayValue('32:00')

  expect(cycleButton('Week')).toBeEnabled()
  expect(limitField()).toBeEnabled()
  expect(startField()).toBeEnabled()
  expect(
    screen.queryByText('Locked: expected hours are entered for this contract'),
  ).not.toBeInTheDocument()
})

test('still saves the starting balance of a locked contract', async () => {
  const { user, contracts } = await renderPanel(savedContract, '2026-11-23')
  await screen.findByDisplayValue('32:00')

  await replace(user, balanceField(), '-2:00')
  await user.click(saveButton())

  expect(await screen.findByRole('status')).toHaveTextContent('Contract saved')
  expect(await contracts.current()).toEqual(
    expect.objectContaining({ billableLimit: 32 * 60, startingBalance: -120 }),
  )
  expect(balanceField()).toHaveValue('-2:00')
})

test('asks for a start date when Contract start is cleared and stores nothing', async () => {
  const { user, contracts } = await renderPanel()

  await user.clear(startField())
  await user.click(saveButton())

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Enter a start date',
  )
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(await contracts.current()).toBeUndefined()
})

/** A promise that is resolved by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/** A service with a stored contract, for tests that hold its answers pending. */
async function storedContract(fields: ContractFields) {
  const contracts = createContractService(
    new InMemoryRepository<Contract>(),
    new InMemoryRepository<ExpectedHours>(),
    clock,
  )
  const saved = await contracts.save(fields)
  if (!saved.ok) throw new Error(`could not seed contract: ${saved.error}`)
  return { contracts, contract: saved.value }
}

test('removes "Contract saved" when a text field is edited', async () => {
  const { user } = await renderPanel(savedContract)
  await screen.findByDisplayValue('32:00')
  await user.click(saveButton())
  expect(await screen.findByRole('status')).toHaveTextContent('Contract saved')

  await user.type(balanceField(), '1')

  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('removes "Contract saved" when the billing cycle is switched', async () => {
  const { user } = await renderPanel(savedContract)
  await screen.findByDisplayValue('32:00')
  await user.click(saveButton())
  expect(await screen.findByRole('status')).toHaveTextContent('Contract saved')

  await user.click(cycleButton('Month'))

  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('shows no contract fields until the stored contract has loaded', async () => {
  const { contracts, contract } = await storedContract({
    ...savedContract,
    billableLimit: 40 * 60,
  })
  const loading = deferred<Contract | undefined>()
  const current = vi
    .spyOn(contracts, 'current')
    .mockReturnValue(loading.promise)

  render(
    <ContractPanel
      contracts={contracts}
      clock={clock}
      timeZone={timeZone}
      syncRevision={0}
    />,
  )
  await waitFor(() => expect(current).toHaveBeenCalled())

  expect(screen.queryAllByRole('textbox')).toHaveLength(0)
  expect(screen.queryByLabelText('Contract start')).not.toBeInTheDocument()
  expect(
    screen.queryByRole('group', { name: 'Billing cycle' }),
  ).not.toBeInTheDocument()

  await act(async () => loading.resolve(contract))

  expect(await screen.findByDisplayValue('40:00')).toBe(limitField())
})

test('never enables the locked fields while the lock is still loading', async () => {
  const { contracts } = await storedContract(savedContract)
  const loading = deferred<boolean>()
  const isLocked = vi
    .spyOn(contracts, 'isLocked')
    .mockReturnValue(loading.promise)

  render(
    <ContractPanel
      contracts={contracts}
      clock={clock}
      timeZone={timeZone}
      syncRevision={0}
    />,
  )
  await waitFor(() => expect(isLocked).toHaveBeenCalled())
  // Lets any update that does not wait for the lock show up.
  await act(async () => {})

  for (const field of [
    screen.queryByRole('textbox', { name: /^Billable limit/ }),
    screen.queryByLabelText('Contract start'),
    screen.queryByRole('button', { name: 'Week' }),
    screen.queryByRole('button', { name: 'Month' }),
  ]) {
    if (field) expect(field).toBeDisabled()
  }

  await act(async () => loading.resolve(true))

  expect(await screen.findByDisplayValue('32:00')).toBe(limitField())
  expect(limitField()).toBeDisabled()
  expect(startField()).toBeDisabled()
  expect(cycleButton('Week')).toBeDisabled()
  expect(cycleButton('Month')).toBeDisabled()
})

test('saves a starting balance typed with a real minus sign', async () => {
  const { user, contracts } = await renderPanel()

  // U+2212, as in the help text, not the keyboard's "-".
  await replace(user, balanceField(), '−2:00')
  await user.click(saveButton())

  expect(await screen.findByRole('status')).toHaveTextContent('Contract saved')
  expect(await contracts.current()).toEqual(
    expect.objectContaining({ startingBalance: -120 }),
  )
})

test.each([
  ['billable limit', () => limitField()],
  ['starting balance', () => balanceField()],
])('uses the normal keyboard for the %s', async (_name, field) => {
  await renderPanel()

  expect([null, 'text']).toContain(field().getAttribute('inputmode'))
})

test('removes the error when the rejected limit is edited', async () => {
  const { user } = await renderPanel()
  await replace(user, limitField(), 'abc')
  await user.click(saveButton())
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Use hours like 36 or 36:00',
  )

  await user.type(limitField(), '{Backspace}')

  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('removes the error when the billing cycle is switched', async () => {
  const { user } = await renderPanel()
  await replace(user, limitField(), 'abc')
  await user.click(saveButton())
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Use hours like 36 or 36:00',
  )

  await user.click(cycleButton('Month'))

  expect(limitField('month')).toHaveValue('156:00')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test.each([
  ['Contract start', () => startField(), '2026-11-16'],
  ['Starting balance', () => balanceField(), '5:00'],
])(
  'removes the error of a refused contract when %s is edited',
  async (_name, field, text) => {
    const { user } = await renderPanel()
    await replace(user, limitField(), '0:00')
    await user.click(saveButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The billable limit must be more than 0:00',
    )

    await replace(user, field(), text)

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  },
)

/** An error of a storage that failed, reported to a storage status the way the app's repositories do. */
async function reportedStorageError(): Promise<unknown> {
  const fail = () => Promise.reject(new Error('The storage failed'))
  const failing: Repository<Contract> = { all: fail, get: fail, save: fail }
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

/** Makes every read of the in-memory storage fail from now on, as a blocked storage does. */
async function failReads() {
  const error = await reportedStorageError()
  return vi.spyOn(InMemoryRepository.prototype, 'all').mockRejectedValue(error)
}

/** Lets a failed storage action finish, so a rejection it leaves unhandled is reported in this test. */
async function settle() {
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
}

afterEach(() => {
  vi.restoreAllMocks()
})

test('a failed load keeps showing no contract fields', async () => {
  const all = await failReads()

  await renderPanel()
  await waitFor(() => expect(all).toHaveBeenCalled())
  await settle()

  expect(
    screen.queryByRole('button', { name: 'Save contract' }),
  ).not.toBeInTheDocument()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
})

test('a failed save keeps the typed values and does not say it is saved', async () => {
  const { user, contracts } = await renderPanel()
  await screen.findByDisplayValue('36:00')
  const save = await failSaves()

  await user.click(cycleButton('Month'))
  await replace(user, limitField('month'), '140')
  await replace(user, startField(), '2026-11-01')
  await replace(user, balanceField(), '5')
  await user.click(saveButton())
  await waitFor(() => expect(save).toHaveBeenCalled())
  await settle()

  expect(cycleButton('Month')).toHaveAttribute('aria-pressed', 'true')
  expect(limitField('month')).toHaveValue('140')
  expect(startField()).toHaveValue('2026-11-01')
  expect(balanceField()).toHaveValue('5')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(await contracts.current()).toBeUndefined()
})

test('a save counts as done when reading the lock afterwards fails', async () => {
  const { user, contracts } = await renderPanel(savedContract)
  await screen.findByDisplayValue('32:00')
  const error = await reportedStorageError()
  const isLocked = vi.spyOn(contracts, 'isLocked').mockRejectedValue(error)

  await replace(user, limitField(), '36')
  await user.click(saveButton())
  await waitFor(() => expect(isLocked).toHaveBeenCalled())
  await settle()

  expect(screen.getByRole('status')).toHaveTextContent('Contract saved')
  expect(limitField()).toHaveValue('36:00')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(await contracts.current()).toEqual(
    expect.objectContaining({ billableLimit: 36 * 60 }),
  )
})

// A sync that stored records from another device raises `syncRevision`: the
// form shows the stored contract again, unless the user has changed a field.

/** Saves the contract straight to the service, as a sync does with one from another device. */
async function storeFromOtherDevice(
  contracts: Awaited<ReturnType<typeof renderPanel>>['contracts'],
  fields: ContractFields,
) {
  const saved = await contracts.save(fields)
  if (!saved.ok) throw new Error(`could not store contract: ${saved.error}`)
}

test('a raised syncRevision shows the values of a contract changed on another device', async () => {
  const { contracts, syncedTo } = await renderPanel(savedContract)
  await screen.findByDisplayValue('32:00')

  await storeFromOtherDevice(contracts, {
    ...savedContract,
    billableLimit: 40 * 60,
    startingBalance: 90,
  })
  syncedTo(1)

  await waitFor(() => expect(limitField()).toHaveValue('40:00'))
  expect(balanceField()).toHaveValue('+1:30')
  expect(startField()).toHaveValue('2026-11-02')
  expect(cycleButton('Week')).toHaveAttribute('aria-pressed', 'true')
})

test('a raised syncRevision keeps a changed field that is not saved; Save then stores it', async () => {
  const { user, contracts, syncedTo } = await renderPanel(savedContract)
  await screen.findByDisplayValue('32:00')
  await storeFromOtherDevice(contracts, {
    ...savedContract,
    billableLimit: 40 * 60,
  })
  syncedTo(1)
  await waitFor(() => expect(limitField()).toHaveValue('40:00'))

  await replace(user, balanceField(), '5')
  await storeFromOtherDevice(contracts, {
    ...savedContract,
    billableLimit: 38 * 60,
    startingBalance: -60,
  })
  syncedTo(2)
  await settle()

  expect(balanceField()).toHaveValue('5')
  expect(balanceField()).toHaveFocus()
  expect(limitField()).toHaveValue('40:00')

  await user.click(saveButton())

  expect(await screen.findByRole('status')).toHaveTextContent('Contract saved')
  expect(await contracts.current()).toEqual(
    expect.objectContaining({
      billableLimit: 40 * 60,
      startingBalance: 5 * 60,
    }),
  )
})

test('a raised syncRevision locks cycle, limit and start once expected hours were entered on another device', async () => {
  const { contracts, syncedTo } = await renderPanel(savedContract)
  await screen.findByDisplayValue('32:00')
  expect(limitField()).toBeEnabled()

  const current = await contracts.current()
  const set = await contracts.setExpected(current!, '2026-11-23', 36 * 60)
  if (!set.ok) throw new Error(`could not store expected: ${set.error}`)
  syncedTo(1)

  expect(
    await screen.findByText(
      'Locked: expected hours are entered for this contract',
    ),
  ).toBeInTheDocument()
  expect(cycleButton('Week')).toBeDisabled()
  expect(cycleButton('Month')).toBeDisabled()
  expect(limitField()).toBeDisabled()
  expect(startField()).toBeDisabled()
  expect(balanceField()).toBeEnabled()
  expect(limitField()).toHaveValue('32:00')
})
