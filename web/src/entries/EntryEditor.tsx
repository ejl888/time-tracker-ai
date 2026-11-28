import { useEffect, useRef, useState } from 'react'
import type { EntryChanges, RecentDescription } from '../domain/entries.ts'
import { dateOf, endTimeOf, startTimeOf } from '../domain/entries.ts'
import type { Entry, Label } from '../domain/records.ts'
import { formatTime } from '../domain/timeText.ts'
import type {
  Draft,
  EntryResult,
  LabelChoice,
  TimesWarning,
} from './EntryForm.tsx'
import { EntryForm } from './EntryForm.tsx'

interface EntryEditorProps {
  entry: Entry
  /** Labels that are not deleted, to pick from. */
  labels: Label[]
  /** Earlier descriptions, to suggest. */
  descriptions: RecentDescription[]
  /** The entry's own label, which may be deleted; undefined when it is not stored. */
  label: Label | undefined
  /** Warns about the typed times, e.g. which other entries they overlap. */
  warn: TimesWarning
  update: (changes: EntryChanges) => Promise<EntryResult>
  remove: () => Promise<EntryResult>
  /** Called after the entry was saved or deleted. */
  onDone: () => void
  /** Called when the editor closes without saving. */
  onCancel: () => void
}

/**
 * The fields of the entry; Label shows the name of its label, or of its own choice when that is deleted or unknown.
 * End shows midnight as 00:00, as a time field can't show 24:00; saving 00:00 keeps the entry ending at midnight.
 */
function draftOf(entry: Entry, label: Label | undefined): Draft {
  return {
    startText: formatTime(startTimeOf(entry)),
    endText: formatTime(endTimeOf(entry)),
    labelText: ownLabelOf(entry, label)?.name ?? label?.name ?? '',
    description: entry.description,
  }
}

/** The entry's own label as a choice when it is unknown or deleted, so it can be kept; undefined otherwise. */
function ownLabelOf(
  entry: Entry,
  label: Label | undefined,
): LabelChoice | undefined {
  if (!label) return { value: entry.labelId, name: '(unknown label)' }
  if (label.deleted) {
    const name = `${label.name} (deleted)`
    return { value: label.id, name, billable: label.billable }
  }
  return undefined
}

/**
 * The inline editor of a listed entry, with focus on Description. Save or Enter saves; Cancel or Esc closes without
 * saving. Delete takes two clicks. A rejected save keeps the editor open with the typed values and shows why.
 */
export function EntryEditor({
  entry,
  labels,
  descriptions,
  label,
  warn,
  update,
  remove,
  onDone,
  onCancel,
}: EntryEditorProps) {
  const [draft, setDraft] = useState(() => draftOf(entry, label))
  const descriptionRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    descriptionRef.current?.focus()
  }, [])

  return (
    <EntryForm
      name="Edit entry"
      submitText="Save"
      draft={draft}
      date={dateOf(entry)}
      timeZone={entry.timeZone}
      onChange={(changes) => setDraft({ ...draft, ...changes })}
      labels={labels}
      descriptions={descriptions}
      ownLabel={ownLabelOf(entry, label)}
      endTouched
      warn={warn}
      save={update}
      remove={remove}
      onDone={onDone}
      onCancel={onCancel}
      descriptionRef={descriptionRef}
    />
  )
}
