import { useId, useRef, useState } from 'react'
import type { FocusEvent, KeyboardEvent, PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { Temporal } from 'temporal-polyfill'
import { periodResult } from '../domain/balance.ts'
import type { ContractService, Period } from '../domain/contracts.ts'
import { coversPeriod } from '../domain/contracts.ts'
import type { Contract } from '../domain/records.ts'
import {
  formatMinutes,
  formatSignedMinutes,
  parseHours,
} from '../domain/timeText.ts'
import {
  INVALID_HOURS_MESSAGE,
  contractErrorMessage,
} from '../settings/contractMessages.ts'
import { ignoreReported } from '../storage/ignoreReported.ts'
import { useStoredText } from '../useStoredText.ts'
import { Metric } from './Metric.tsx'
import {
  BEFORE_CONTRACT_MESSAGE,
  NO_CONTRACT_MESSAGE,
  balanceAfterNote,
  balanceAfterTitle,
  balanceInNote,
  balanceInTitle,
  expectedNote,
  isCapped,
  leftNote,
  workedNote,
} from './summaryMessages.ts'
import type { LoadedSummary, SummaryServices } from './useSummary.ts'
import { useSummary } from './useSummary.ts'
import './summary.css'

interface PeriodSummaryProps extends SummaryServices {
  /** The current contract: undefined while loading, null when there is none. */
  contract: Contract | null | undefined
  /** The period shown; undefined while the contract is loading. */
  period: Period | undefined
  today: Temporal.PlainDate
  /** Raised when entries changed, to load the totals again. */
  revision: number
}

/**
 * The summary above the days: the balance, expected and worked hours of the period, and the
 * hours left or the balance after it.
 */
export function PeriodSummary({
  contracts,
  entries,
  labels,
  contract,
  period,
  today,
  revision,
}: PeriodSummaryProps) {
  const { loaded, showExpected } = useSummary(
    { contracts, entries, labels },
    contract,
    period,
    revision,
  )

  return (
    <section className="summary" aria-label="Period summary">
      {contract === null && <p className="hint">{NO_CONTRACT_MESSAGE}</p>}
      {contract && period && loaded && (
        <SummaryContent
          contracts={contracts}
          contract={contract}
          period={period}
          today={today}
          loaded={loaded}
          onExpectedSaved={(expected) =>
            showExpected(period.start.toString(), expected)
          }
        />
      )}
    </section>
  )
}

/** The tone a balance is shown in; none when it is zero. */
function toneOf(balance: number): 'pos' | 'neg' | undefined {
  if (balance === 0) return undefined
  return balance > 0 ? 'pos' : 'neg'
}

/** The note before the contract start, else the metrics of the period. */
function SummaryContent({
  contracts,
  contract,
  period,
  today,
  loaded,
  onExpectedSaved,
}: {
  contracts: ContractService
  contract: Contract
  period: Period
  today: Temporal.PlainDate
  loaded: LoadedSummary
  onExpectedSaved: (expected: number | undefined) => void
}) {
  if (!coversPeriod(contract, period)) {
    return <p className="hint">{BEFORE_CONTRACT_MESSAGE}</p>
  }
  const { expected, totals } = loaded
  const { balanceIn, worked } = totals
  const result = periodResult(
    contract.billableLimit,
    expected,
    balanceIn,
    worked.billable,
  )
  const isPast = Temporal.PlainDate.compare(period.end, today) < 0
  return (
    <>
      <Metric
        name="Balance in"
        title={balanceInTitle(contract.billingCycle)}
        value={formatSignedMinutes(balanceIn)}
        tone={toneOf(balanceIn)}
        note={balanceInNote(contract.billingCycle)}
      />
      <ExpectedMetric
        key={period.start.toString()}
        contracts={contracts}
        contract={contract}
        period={period}
        stored={expected}
        onSaved={onExpectedSaved}
      />
      <Metric
        name="Worked"
        value={formatMinutes(worked.billable)}
        note={workedNote(worked.nonBillable)}
      />
      {isPast ? (
        <Metric
          name="Balance after"
          title={balanceAfterTitle(contract.billingCycle)}
          value={formatSignedMinutes(result.balanceAfter)}
          tone={toneOf(result.balanceAfter)}
          note={balanceAfterNote(result.balanceAfter)}
        />
      ) : (
        <LeftMetric
          limit={contract.billableLimit}
          expected={expected}
          balanceIn={balanceIn}
          left={result.left}
        />
      )}
    </>
  )
}

/** The hours left in the current period; "–" until expected hours are entered. */
function LeftMetric({
  limit,
  expected,
  balanceIn,
  left,
}: {
  limit: number
  expected: number | undefined
  balanceIn: number
  /** Negative when more is worked than needed for a balance of 0:00. */
  left: number
}) {
  return (
    <Metric
      name="Left"
      value={expected === undefined ? '–' : formatMinutes(Math.max(0, left))}
      note={leftNote(limit, expected, balanceIn, left)}
    />
  )
}

/** The text an expected value is shown as; empty when none is entered. */
function textOf(expected: number | undefined): string {
  return expected === undefined ? '' : formatMinutes(expected)
}

/** The Expected field of a period, saved when it is left or Enter is pressed. */
function ExpectedMetric({
  contracts,
  contract,
  period,
  stored,
  onSaved,
}: {
  contracts: ContractService
  contract: Contract
  period: Period
  /** The expected minutes stored for the period; an untouched field follows them. */
  stored: number | undefined
  /** Called with the new expected minutes after they were saved. */
  onSaved: (expected: number | undefined) => void
}) {
  const { billableLimit, billingCycle } = contract
  const id = useId()
  const [text, setText, fillIn] = useStoredText(textOf(stored))
  const [error, setError] = useState<string>()
  const selectOnRelease = useRef(false)
  const pressed = useRef(false)

  const typed = text.trim() === '' ? undefined : parseHours(text)
  // The note follows what is typed; while that is not valid, it follows the stored value.
  const shownValue = text.trim() === '' || typed !== undefined ? typed : stored

  async function save() {
    if (text.trim() !== '' && typed === undefined) {
      setError(INVALID_HOURS_MESSAGE)
      return
    }
    const result = await contracts.setExpected(
      contract,
      period.start.toString(),
      typed,
    )
    if (!result.ok) {
      setError(contractErrorMessage(result.error))
      return
    }
    onSaved(typed)
    setText(textOf(typed))
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    // Leaving the field saves it, so Enter only leaves it.
    if (event.key === 'Enter') event.currentTarget.blur()
    if (event.key === 'Escape') {
      // Handled here, so an open menu does not take focus.
      event.preventDefault()
      setText(textOf(stored))
      setError(undefined)
      selectOnRelease.current = false
    }
  }

  /** An empty field gets the limit, selected, so leaving saves it and typing replaces it. */
  function fillInLimit(event: FocusEvent<HTMLInputElement>) {
    if (text.trim() !== '') return
    const field = event.currentTarget
    // Select only once the limit is in the field: selecting the still-empty field makes typed
    // text land after the limit instead of replacing it.
    flushSync(() => fillIn(textOf(billableLimit)))
    field.select()
    selectOnRelease.current = pressed.current
  }

  /**
   * Selects the filled-in limit again on the release of the pointer press that focused the field: iOS/Safari put
   * the caret there on that release, which drops the selection. After a keyboard focus, and on later releases,
   * the caret stays where the release put it.
   */
  function reselectLimit(event: PointerEvent<HTMLInputElement>) {
    pressed.current = false
    if (!selectOnRelease.current) return
    selectOnRelease.current = false
    event.currentTarget.select()
  }

  return (
    <div className="metric">
      <label className="k" htmlFor={id} title="Expected billable hours">
        Expected
      </label>
      <input
        className={error ? 'exp-input invalid' : 'exp-input'}
        id={id}
        type="text"
        placeholder={textOf(billableLimit)}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setError(undefined)
          selectOnRelease.current = false
        }}
        onPointerDown={() => {
          pressed.current = true
        }}
        onFocus={fillInLimit}
        onPointerUp={reselectLimit}
        onBlur={() => {
          selectOnRelease.current = false
          pressed.current = false
          void save().catch(ignoreReported)
        }}
        onKeyDown={handleKey}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error ? (
        <span className="n err" id={`${id}-error`} role="alert">
          {error}
        </span>
      ) : (
        // On phones only a capped value keeps its note.
        <span className={isCapped(billableLimit, shownValue) ? 'n keep' : 'n'}>
          {expectedNote(billingCycle, billableLimit, shownValue)}
        </span>
      )}
    </div>
  )
}
