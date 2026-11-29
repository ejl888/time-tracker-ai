import { Temporal } from 'temporal-polyfill'
import { afterEach, expect, test, vi } from 'vitest'
import { fixedClock } from '../domain/clock.ts'
import { createContractService } from '../domain/contracts.ts'
import { createEntryService } from '../domain/entries.ts'
import { createLabelService } from '../domain/labels.ts'
import type {
  BaseRecord,
  Contract,
  Entry,
  ExpectedHours,
  Label,
} from '../domain/records.ts'
import { InMemoryRepository } from '../domain/repository.ts'
import { createBackendClient } from './backend.ts'
import type { Kind } from './kinds.ts'

// The backend refuses unknown and missing fields, so a record sent has exactly the fields of docs/data-model.md.
const COMMON = ['id', 'createdAt', 'updatedAt', 'deleted']
const FIELDS: Record<Kind, string[]> = {
  label: [...COMMON, 'name', 'billable'],
  entry: [...COMMON, 'start', 'end', 'timeZone', 'description', 'labelId'],
  contract: [
    ...COMMON,
    'startDate',
    'endDate',
    'billingCycle',
    'billableLimit',
    'startingBalance',
  ],
  expectedHours: [...COMMON, 'contractId', 'periodStart', 'expected'],
}
const PATHS: Record<Kind, string> = {
  label: 'labels',
  entry: 'entries',
  contract: 'contracts',
  expectedHours: 'expected-hours',
}

afterEach(() => {
  vi.unstubAllGlobals()
})

/** One record of each kind, made by the app's own services. */
async function recordsOfEachKind(): Promise<Record<Kind, BaseRecord>> {
  const clock = fixedClock(
    Temporal.ZonedDateTime.from(
      '2026-11-30T12:00:00[Europe/Amsterdam]',
    ).toInstant(),
  )
  const entries = new InMemoryRepository<Entry>()
  const labels = createLabelService(
    new InMemoryRepository<Label>(),
    entries,
    clock,
  )
  const contracts = createContractService(
    new InMemoryRepository<Contract>(),
    new InMemoryRepository<ExpectedHours>(),
    clock,
  )
  const label = await labels.create('Support')
  if (!label.ok) throw new Error(label.error)
  const entry = await createEntryService(entries, clock).add({
    date: Temporal.PlainDate.from('2026-11-30'),
    start: Temporal.PlainTime.from('09:00'),
    end: Temporal.PlainTime.from('12:30'),
    labelId: label.value.id,
    description: 'Fixed the login page',
    timeZone: 'Europe/Amsterdam',
  })
  if (!entry.ok) throw new Error(entry.error)
  const contract = await contracts.save({
    startDate: '2026-11-02',
    billingCycle: 'week',
    billableLimit: 2160,
    startingBalance: 0,
  })
  if (!contract.ok) throw new Error(contract.error)
  const expected = await contracts.setExpected(
    contract.value,
    '2026-11-30',
    2160,
  )
  if (!expected.ok || !expected.value) throw new Error('no expected hours')
  return {
    label: label.value,
    entry: entry.value,
    contract: contract.value,
    expectedHours: expected.value,
  }
}

test.each(Object.keys(FIELDS) as Kind[])(
  'a %s is sent to its path with exactly the fields of the data model',
  async (kind) => {
    const record = (await recordsOfEachKind())[kind]
    const fetch = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(null, { status: 204 }),
    )
    vi.stubGlobal('fetch', fetch)

    await createBackendClient().put(kind, record)

    const [input, init] = fetch.mock.calls[0]
    expect(String(input)).toBe(`/api/${PATHS[kind]}/${record.id}`)
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual([...FIELDS[kind]].sort())
  },
)
