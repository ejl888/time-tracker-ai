import type { ReactNode } from 'react'
import { useState } from 'react'
import type { Clock } from '../domain/clock.ts'
import type { ContractService, Period } from '../domain/contracts.ts'
import { periodOf } from '../domain/contracts.ts'
import type { EntryService } from '../domain/entries.ts'
import { todayIn } from '../domain/entries.ts'
import type { LabelService } from '../domain/labels.ts'
import {
  adjacentPeriod,
  dayAfter,
  daysShown,
  firstPeriod,
  openDay,
  overviewCycle,
} from '../domain/overview.ts'
import { dayOf } from './day.ts'
import { DayList } from './DayList.tsx'
import { OpenDay } from './OpenDay.tsx'
import { PeriodBar } from './PeriodBar.tsx'
import { PeriodSummary } from './PeriodSummary.tsx'
import type { Slide } from './swipe.ts'
import { slideOf } from './swipe.ts'
import {
  useContract,
  useFirstDate,
  usePeriodEntries,
  usePrefill,
} from './useOverview.ts'
import { useArrowKeys } from './useArrowKeys.ts'
import { useSwipe } from './useSwipe.ts'
import { editorOf, focusesAddRow, useView } from './useView.ts'
import { scrollToTop } from '../scrollToTop.ts'
import '../sticky.css'
import './entries.css'

interface EntriesPageProps {
  entries: EntryService
  labels: LabelService
  contracts: ContractService
  clock: Clock
  timeZone: string
  /** Raised after a sync stored records from another device, to load them again. */
  syncRevision: number
  /** Goes to the other screens on a phone. */
  menu?: ReactNode
}

/** The days of the billing period with one open, today by default, and a bar to go to other periods. */
export function EntriesPage({
  entries,
  labels,
  contracts,
  clock,
  timeZone,
  syncRevision,
  menu,
}: EntriesPageProps) {
  const today = todayIn(clock.now(), timeZone)
  const {
    view,
    goTo,
    step,
    revealed,
    open,
    edit,
    cancelEdit,
    edited,
    added,
    refresh,
  } = useView(today)
  const [shownSync, setShownSync] = useState(syncRevision)
  if (syncRevision !== shownSync) {
    setShownSync(syncRevision)
    refresh()
  }
  const { date, revision } = view
  const contract = useContract(contracts, syncRevision)
  const firstDate = useFirstDate(entries, revision)
  const cycle = overviewCycle(contract ?? undefined)
  const period = contract === undefined ? undefined : periodOf(date, cycle)
  const first =
    contract === undefined || firstDate === undefined
      ? undefined
      : firstPeriod(contract ?? undefined, firstDate ?? undefined, today)
  const loaded = usePeriodEntries(entries, labels, period, revision)
  const prefill = usePrefill(entries, date, revision)
  const [slide, setSlide] = useState<Slide>()

  function goToPeriod(other: Period, way?: Slide) {
    setSlide(way)
    goTo(openDay(other, today))
    scrollToTop()
  }

  /** Goes one period forward (1) or back (-1), if there is one; returns whether it did. */
  function stepPeriod(way: -1 | 1): boolean {
    const other = period && adjacentPeriod(period, cycle, first, today, way)
    if (other) goToPeriod(other, slideOf(way))
    return other !== undefined
  }

  /** Opens the day above (-1) or below (1) the open one, if there is one; returns whether it did. */
  function stepDay(way: -1 | 1): boolean {
    const other = period && dayAfter(daysShown(period, today), date, way)
    if (other === undefined) return false
    // Take focus away, so the sticky bar's scroll padding applies again when the day scrolls into view.
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur()
    step(other)
    return true
  }

  const swipe = useSwipe(stepPeriod)
  useArrowKeys((axis, way) => (axis === 'period' ? stepPeriod : stepDay)(way))

  return (
    <section className="entries-page" {...swipe}>
      <div className="sticky-top">
        <PeriodBar
          menu={menu}
          period={period}
          cycle={cycle}
          first={first}
          today={today}
          onGoTo={goToPeriod}
        />
        <PeriodSummary
          contracts={contracts}
          entries={entries}
          labels={labels}
          contract={contract}
          period={period}
          today={today}
          revision={revision}
        />
      </div>
      {period && loaded && (
        <DayList
          days={daysShown(period, today).map((shown) => dayOf(shown, loaded))}
          openDate={date}
          today={today}
          onOpen={open}
          slide={slide}
          renderOpen={(day) => (
            <OpenDay
              key={day.date.toString()}
              day={day}
              revealed={view.reveal}
              onRevealed={revealed}
              isToday={day.date.equals(today)}
              entries={entries}
              timeZone={timeZone}
              {...editorOf(view, loaded.revision)}
              prefill={prefill?.prefill}
              focused={focusesAddRow(view, prefill?.revision)}
              onEdit={edit}
              onCancelEdit={cancelEdit}
              onEdited={edited}
              onAdded={() => added(day.date)}
            />
          )}
        />
      )}
    </section>
  )
}
