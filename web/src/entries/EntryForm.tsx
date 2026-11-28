import { useId, useState } from 'react'
import type { FormEvent, Ref } from 'react'
import type { Temporal } from 'temporal-polyfill'
import type {
  EntryError,
  NewEntry,
  RecentDescription,
  TimeRange,
} from '../domain/entries.ts'
import {
  clockChangeNotes,
  durationOfRange,
  timesInOrder,
} from '../domain/entries.ts'
import type { Entry, Label } from '../domain/records.ts'
import type { Result } from '../domain/result.ts'
import {
  descriptionSuggestions,
  labelNamed,
  labelSuggestions,
} from '../domain/suggestions.ts'
import { parseEndTime, parseTime } from '../domain/timeText.ts'
import { formatMinutes } from '../domain/workedHours.ts'
import { ignoreReported } from '../storage/ignoreReported.ts'
import { Combobox } from './Combobox.tsx'
import { Highlight } from './Highlight.tsx'
import { cancelOnEscape } from './cancelOnEscape.ts'
import {
  clockChangeMessage,
  entryErrorMessage,
  INVALID_TIME_MESSAGE,
  unknownLabelMessage,
} from './entryMessages.ts'
import { choicesOf } from './labelChoices.ts'

export type EntryResult = Result<Entry, EntryError>

/** The texts of an entry form's fields. */
export interface Draft {
  startText: string
  endText: string
  /** The text in Label; the label it names, ignoring case, is the entry's label. */
  labelText: string
  description: string
}

/** A draft with its times parsed, ready to save. */
export type DraftFields = Pick<
  NewEntry,
  'start' | 'end' | 'labelId' | 'description'
>

/** A label that the text in Label can name. */
export interface LabelChoice {
  value: string
  name: string
  /** Whether the label is billable; undefined for a choice that is no stored label. */
  billable?: boolean
}

/** The warning for a draft's times, or undefined when there is nothing to warn about. */
export type TimesWarning = (
  start: Temporal.PlainTime,
  end: Temporal.PlainTime,
) => string | undefined

/** The help texts and live messages for a draft, as it is typed. */
interface DraftCheck {
  /** "Duration H:MM", when the times are in order. */
  duration?: string
  /** Why End is wrong (not after Start), once End was changed. */
  endError?: string
  warning?: string | undefined
  /** Warnings about a Start or End on the night the clocks change, start first. */
  clockChanges?: string[]
}

/** The draft's times parsed, or undefined when Start or End is not a valid time. */
function parseTimes(
  draft: Draft,
): Pick<DraftFields, 'start' | 'end'> | undefined {
  const start = parseTime(draft.startText)
  const end = parseEndTime(draft.endText)
  return start && end ? { start, end } : undefined
}

/** Where a draft's times are: the date and time zone of its entry. */
type DraftPlace = Pick<TimeRange, 'date' | 'timeZone'>

/**
 * Checks a draft's times as they are typed; nothing to say while Start or End is not a valid time.
 * The duration is the real time worked on the date in the time zone, as the entry would be stored.
 */
function checkDraft(
  draft: Draft,
  place: DraftPlace,
  endTouched: boolean,
  warn: TimesWarning | undefined,
): DraftCheck {
  const times = parseTimes(draft)
  if (!times) return {}
  const { start, end } = times
  const range = { ...place, start, end }
  const clockChanges = clockChangeNotes(range).map((note) =>
    clockChangeMessage(note, place.date),
  )
  if (timesInOrder(range)) {
    return {
      duration: `Duration ${formatMinutes(durationOfRange(range))}`,
      warning: warn?.(start, end),
      clockChanges,
    }
  }
  return endTouched
    ? { endError: entryErrorMessage('end-not-after-start'), clockChanges }
    : { clockChanges }
}

/** "Billable" or "Non-billable"; undefined for no label or one that is not stored. */
function billableHelp(
  choice: Pick<LabelChoice, 'billable'> | undefined,
): string | undefined {
  if (choice?.billable === undefined) return undefined
  return choice.billable ? 'Billable' : 'Non-billable'
}

interface EntryFormProps {
  /** The form's accessible name. */
  name: string
  /** The text of the submit button. */
  submitText: string
  draft: Draft
  /** The date of the entry, to work out the duration. */
  date: Temporal.PlainDate
  /** The IANA time zone the entry is entered in, to work out the duration. */
  timeZone: string
  onChange: (changes: Partial<Draft>) => void
  /** Labels that are not deleted, to suggest and pick from. */
  labels: Label[]
  /** Earlier descriptions, to suggest as Description is typed. */
  descriptions: RecentDescription[]
  /** The entry's own label when it is deleted or not stored; it can be kept, but is not suggested. */
  ownLabel?: LabelChoice | undefined
  /** Whether End counts as changed, so an end that is not after the start shows a message right away. */
  endTouched: boolean
  /** Help text of Start, e.g. where a prefilled start comes from. */
  startHelp?: string | undefined
  /** Warns about the typed times, e.g. which entries they overlap. */
  warn?: TimesWarning
  save: (fields: DraftFields) => Promise<EntryResult>
  /** Deletes the entry; without it the form has no Delete button. */
  remove?: () => Promise<EntryResult>
  /** Called after a successful save or delete. */
  onDone: () => void
  /** Called on Cancel or Esc. */
  onCancel: () => void
  startRef?: Ref<HTMLInputElement>
  endRef?: Ref<HTMLInputElement>
  descriptionRef?: Ref<HTMLInputElement>
}

/**
 * The fields and actions of an entry: Start, End, Description and Label, each with its label above, as in the
 * prototype's editor. Start and End are time pickers in steps of 15 minutes; an incomplete time is not valid.
 * Submit or Enter saves; Cancel or Esc cancels; Delete, when given, takes two clicks.
 * Label suggests the labels that contain the typed letters; a typed name counts as that label, ignoring case.
 * Description suggests earlier descriptions that contain the typed letters, each with its label; picking one also
 * picks that label, unless it is deleted.
 * A rejected save or delete shows why, also a typed label name that is no label. While you type, the fields show
 * help (Start's `startHelp`, the duration under End, billable or not under Label), and the messages show an end that
 * is not after the start once End was changed, the warning from `warn`, and a Start or End that doesn't exist or
 * occurs twice as the clocks change.
 */
export function EntryForm({
  name,
  submitText,
  draft,
  date,
  timeZone,
  onChange,
  labels,
  descriptions,
  ownLabel,
  endTouched,
  startHelp,
  warn,
  save,
  remove,
  onDone,
  onCancel,
  startRef,
  endRef,
  descriptionRef,
}: EntryFormProps) {
  const [message, setMessage] = useState<string>()
  const [deleteArmed, setDeleteArmed] = useState(false)
  const id = useId()
  const { startText, endText, labelText, description } = draft
  const check = checkDraft(draft, { date, timeZone }, endTouched, warn)
  const labelChoices = ownLabel
    ? [ownLabel, ...choicesOf(labels)]
    : choicesOf(labels)
  // Resolved from the text each time, so a name typed before the labels arrive counts once they do.
  const labelChoice = labelNamed(labelText, labelChoices)
  const labelHelp = billableHelp(labelChoice)

  /** Why an action was rejected; without a label, a typed name that is no label is named. */
  function rejectionMessage(error: EntryError): string {
    const typed = labelText.trim()
    return error === 'no-label' && typed !== ''
      ? unknownLabelMessage(typed)
      : entryErrorMessage(error)
  }

  /** Runs an action, then reports it as done or shows why it was rejected; a failed action rejects, without done. */
  async function run(action: Promise<EntryResult>) {
    const result = await action
    if (!result.ok) {
      setMessage(rejectionMessage(result.error))
      return
    }
    setMessage(undefined)
    onDone()
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const times = parseTimes(draft)
    if (!times) {
      setMessage(INVALID_TIME_MESSAGE)
      return
    }
    const labelId = labelChoice?.value ?? ''
    void run(save({ ...times, labelId, description })).catch(ignoreReported)
  }

  function cancel() {
    setMessage(undefined)
    setDeleteArmed(false)
    onCancel()
  }

  /** The first click arms Delete; the second click deletes. */
  function clickDelete() {
    if (!remove) return
    if (deleteArmed) void run(remove()).catch(ignoreReported)
    else setDeleteArmed(true)
  }

  return (
    <form
      className="edit-form"
      aria-label={name}
      noValidate
      autoComplete="off"
      onSubmit={submit}
      onKeyDown={cancelOnEscape(cancel)}
    >
      <div className="edit-grid">
        <div className="field">
          <label htmlFor={`${id}-start`}>Start</label>
          <input
            id={`${id}-start`}
            type="time"
            step={900}
            className="num"
            ref={startRef}
            aria-describedby={`${id}-start-help`}
            value={startText}
            onChange={(e) => onChange({ startText: e.target.value })}
          />
          <span className="help" id={`${id}-start-help`}>
            {startHelp}
          </span>
        </div>
        <div className="field">
          <label htmlFor={`${id}-end`}>End</label>
          <input
            id={`${id}-end`}
            type="time"
            step={900}
            className="num"
            ref={endRef}
            aria-describedby={`${id}-end-help`}
            value={endText}
            onChange={(e) => onChange({ endText: e.target.value })}
          />
          <span className="help" id={`${id}-end-help`}>
            {check.duration}
          </span>
        </div>
        <div className="field wide">
          <label id={`${id}-description-name`} htmlFor={`${id}-description`}>
            Description
          </label>
          <Combobox
            id={`${id}-description`}
            labelledBy={`${id}-description-name`}
            inputRef={descriptionRef}
            placeholder="Type to see earlier descriptions"
            value={description}
            onChange={(text) => onChange({ description: text })}
            items={descriptionSuggestions(description, descriptions, labels)}
            itemKey={(suggestion) => suggestion.description}
            renderItem={({ description: text, label }) => (
              <>
                <span>
                  <Highlight text={text} typed={description} />
                </span>
                {label && (
                  <span className={label.billable ? 'chip' : 'chip nb'}>
                    {label.name}
                  </span>
                )}
              </>
            )}
            onPick={({ description: text, label }) =>
              onChange(
                label
                  ? { description: text, labelText: label.name }
                  : { description: text },
              )
            }
          />
        </div>
        <div className="field wide">
          <label id={`${id}-label-name`} htmlFor={`${id}-label`}>
            Label
          </label>
          <Combobox
            id={`${id}-label`}
            labelledBy={`${id}-label-name`}
            aria-describedby={`${id}-label-help`}
            placeholder="Type a few letters"
            openOnFocus
            value={labelText}
            onChange={(text) => onChange({ labelText: text })}
            items={labelSuggestions(labelText, labels)}
            itemKey={(label) => label.id}
            renderItem={(label) => (
              <>
                <span>
                  <Highlight text={label.name} typed={labelText} />
                </span>
                <span className="help">{billableHelp(label)}</span>
              </>
            )}
            onPick={(label) => onChange({ labelText: label.name })}
          />
          <span className="help" id={`${id}-label-help`}>
            {labelHelp}
          </span>
        </div>
      </div>
      <div className="msgs">
        {message && (
          <p className="msg err" role="alert">
            {message}
          </p>
        )}
        {check.endError && check.endError !== message && (
          <p className="msg err">{check.endError}</p>
        )}
        {check.warning && <p className="msg warn">{check.warning}</p>}
        {check.clockChanges?.map((warning) => (
          <p key={warning} className="msg warn">
            {warning}
          </p>
        ))}
      </div>
      <div className="actions">
        <button className="btn primary small" type="submit">
          {submitText}
        </button>
        <button className="btn small" type="button" onClick={cancel}>
          Cancel
        </button>
        {remove && (
          <button
            className="btn danger small"
            type="button"
            onClick={clickDelete}
          >
            {deleteArmed ? 'Click again to delete' : 'Delete'}
          </button>
        )}
        <span className="spacer" />
        <span className="keys">Enter saves · Esc cancels</span>
      </div>
    </form>
  )
}
