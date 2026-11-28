import type { ReactNode } from 'react'
import { useLayoutEffect, useRef } from 'react'
import type { Temporal } from 'temporal-polyfill'
import type { BillingCycle, Period } from '../domain/contracts.ts'
import { isWithin, periodOf } from '../domain/contracts.ts'
import { adjacentPeriod } from '../domain/overview.ts'
import type { Slide } from './swipe.ts'
import { slideOf } from './swipe.ts'
import { periodTitle } from './summaryMessages.ts'

interface PeriodBarProps {
  /** Goes to the other screens on a phone. */
  menu?: ReactNode
  /** Undefined while loading: the bar then holds only the menu. */
  period: Period | undefined
  cycle: BillingCycle
  /** The first period to go back to; undefined while loading. */
  first: Period | undefined
  today: Temporal.PlainDate
  /** `slide` is the way the days slide in; undefined for no slide. */
  onGoTo: (period: Period, slide?: Slide) => void
}

/** Names the period shown, with buttons to go to other periods. */
export function PeriodBar({
  menu,
  period,
  cycle,
  first,
  today,
  onGoTo,
}: PeriodBarProps) {
  const { previousRef, titleRef, nextRef, focusHandlers } = useKeptFocus()
  const text = period && periodTitle(period, cycle)
  if (!menu && !period) return null
  const previous = period && adjacentPeriod(period, cycle, first, today, -1)
  const next = period && adjacentPeriod(period, cycle, first, today, 1)

  return (
    <div className="period-bar" {...focusHandlers}>
      {menu}
      {period && text && (
        <>
          <button
            ref={previousRef}
            className="icon-btn"
            type="button"
            aria-label={`Previous ${cycle}`}
            disabled={!previous}
            onClick={() => previous && onGoTo(previous, slideOf(-1))}
          >
            ‹
          </button>
          <div className="ptitle">
            <h2 ref={titleRef} className="period-title" tabIndex={-1}>
              {text.title}
            </h2>
            {/* The styles show one of the two. */}
            <span className="period-sub full">{text.sub}</span>
            {text.short && (
              <span className="period-sub short">{text.short}</span>
            )}
          </div>
          <button
            ref={nextRef}
            className="icon-btn"
            type="button"
            aria-label={`Next ${cycle}`}
            disabled={!next}
            onClick={() => next && onGoTo(next, slideOf(1))}
          >
            ›
          </button>
          <span className="spacer" />
          {!isWithin(today, period) && (
            <button
              className="icon-btn"
              type="button"
              aria-label="Go to today"
              title="Go to today"
              onClick={() => onGoTo(periodOf(today, cycle))}
            >
              <TodayIcon />
            </button>
          )}
        </>
      )}
    </div>
  )
}

/**
 * Keeps focus in the bar when the focused button becomes disabled or disappears: it moves to an
 * arrow button that is enabled, or else to the title.
 */
function useKeptFocus() {
  const previousRef = useRef<HTMLButtonElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  // The document no longer knows the focused element once it is removed.
  const focused = useRef<Element | null>(null)

  useLayoutEffect(() => {
    const element = focused.current
    if (!element) return
    if (element.isConnected && !element.matches(':disabled')) return
    const arrows = [previousRef.current, nextRef.current]
    const enabled = arrows.find((arrow) => arrow && !arrow.disabled)
    const target = enabled ?? titleRef.current
    target?.focus()
  })

  const focusHandlers = {
    onFocus(event: { target: Element }) {
      // The menu's own buttons stay enabled and in place.
      focused.current = event.target.closest('.menu-wrap') ? null : event.target
    },
    onBlur() {
      focused.current = null
    },
  }
  return { previousRef, titleRef, nextRef, focusHandlers }
}

/** A calendar page with a day marked. */
function TodayIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
    >
      <rect x="2" y="3" width="12" height="11" rx="2" />
      <path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" />
      <circle cx="8" cy="10" r="1.6" fill="currentColor" stroke="none" />
    </svg>
  )
}
