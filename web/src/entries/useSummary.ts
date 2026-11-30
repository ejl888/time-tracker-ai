import { useEffect, useRef, useState } from 'react'
import { Temporal } from 'temporal-polyfill'
import { balanceBefore, workedInPeriod } from '../domain/balance.ts'
import type { WorkedMinutes } from '../domain/balance.ts'
import type { ContractService, Period } from '../domain/contracts.ts'
import { periodOf } from '../domain/contracts.ts'
import type { EntryService } from '../domain/entries.ts'
import type { LabelService } from '../domain/labels.ts'
import type { Contract } from '../domain/records.ts'
import { ignoreReported } from '../storage/ignoreReported.ts'

export interface SummaryServices {
  contracts: ContractService
  entries: EntryService
  labels: LabelService
}

/** The totals of a period, in minutes. */
export interface Totals {
  /** The balance carried into the period. */
  balanceIn: number
  worked: WorkedMinutes
}

/** The loaded values of a period. */
export interface LoadedSummary {
  expected: number | undefined
  totals: Totals
}

/** The expected minutes loaded for the contract and the period that starts on `periodStart`. */
interface LoadedExpected {
  contract: Contract
  periodStart: string
  expected: number | undefined
}

/** The totals loaded for the contract and the period that starts on `periodStart`. */
interface LoadedTotals {
  contract: Contract
  periodStart: string
  totals: Totals
}

/** Loads the records up to the end of the period and works out its totals. */
async function loadTotals(
  contract: Contract,
  period: Period,
  { contracts, entries, labels }: SummaryServices,
): Promise<Totals> {
  const [expected, worked] = await Promise.all([
    contracts.expectedRecords(contract),
    entries.until(period.end),
  ])
  const used = await labels.usedBy(worked)
  return {
    balanceIn: balanceBefore(contract, period, expected, worked, used),
    worked: workedInPeriod(contract, period, worked, used),
  }
}

/**
 * The values of the period, once loaded. A raised revision loads them
 * again, keeping the shown ones until then.
 */
export function useSummary(
  { contracts, entries, labels }: SummaryServices,
  contract: Contract | null | undefined,
  period: Period | undefined,
  revision: number,
): {
  /** The values of the period, or undefined until all of them are loaded. */
  loaded: LoadedSummary | undefined
  /** Shows the saved expected minutes of a period; ignored when that period is no longer shown. */
  showExpected: (periodStart: string, expected: number | undefined) => void
} {
  const [loadedExpected, setLoadedExpected] = useState<LoadedExpected>()
  const [loadedTotals, setLoadedTotals] = useState<LoadedTotals>()
  // Counts the saves of Expected, so a load that started before one does not revert it.
  const saves = useRef(0)

  // Loaded per period start, so moving to another day of the period keeps what is shown.
  const periodStart = period?.start.toString()

  useEffect(() => {
    if (!contract || periodStart === undefined) return
    let current = true
    const savesBefore = saves.current
    void contracts
      .expectedFor(contract, periodStart)
      .then((expected) => {
        if (current && saves.current === savesBefore) {
          setLoadedExpected({ contract, periodStart, expected })
        }
      })
      .catch(ignoreReported)
    return () => {
      current = false
    }
  }, [contract, periodStart, revision, contracts])

  useEffect(() => {
    if (!contract || periodStart === undefined) return
    let current = true
    const start = Temporal.PlainDate.from(periodStart)
    void loadTotals(contract, periodOf(start, contract.billingCycle), {
      contracts,
      entries,
      labels,
    })
      .then((totals) => {
        if (current) setLoadedTotals({ contract, periodStart, totals })
      })
      .catch(ignoreReported)
    return () => {
      current = false
    }
  }, [contract, periodStart, revision, contracts, entries, labels])

  // Values of another period or contract are not shown; returning to them shows them once loaded again.
  const shows = (values: LoadedExpected | LoadedTotals | undefined) =>
    values?.contract === contract && values?.periodStart === periodStart
  const loaded =
    shows(loadedExpected) &&
    shows(loadedTotals) &&
    loadedExpected &&
    loadedTotals
      ? { expected: loadedExpected.expected, totals: loadedTotals.totals }
      : undefined

  function showExpected(savedStart: string, expected: number | undefined) {
    saves.current += 1
    setLoadedExpected((previous) =>
      previous?.periodStart === savedStart
        ? { ...previous, expected }
        : previous,
    )
  }

  return { loaded, showExpected }
}
