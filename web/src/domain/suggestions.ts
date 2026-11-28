import type { RecentDescription } from './entries.ts'
import { sameName } from './labels.ts'
import type { Label } from './records.ts'

/** Something with a name that can be typed, e.g. a label; deleted ones are never suggested or named. */
interface Named {
  name: string
  deleted?: boolean
}

/** The typed text as it is matched: trimmed and in lower case. */
function matchText(typed: string): string {
  return typed.trim().toLowerCase()
}

/**
 * The labels suggested for the typed letters: those whose name contains them, ignoring case and the spaces around
 * them; those that start with them first, then by name. With nothing typed, all labels by name. Deleted labels are
 * skipped.
 */
export function labelSuggestions(typed: string, labels: Label[]): Label[] {
  const text = matchText(typed)
  const startsWith = (label: Label) => label.name.toLowerCase().startsWith(text)
  return labels
    .filter((label) => !label.deleted)
    .filter((label) => label.name.toLowerCase().includes(text))
    .sort(
      (a, b) =>
        Number(startsWith(b)) - Number(startsWith(a)) ||
        a.name.localeCompare(b.name),
    )
}

/**
 * The label whose name is the typed text, ignoring case and the spaces around it, as label names are compared;
 * never a deleted one. Works for anything named like a label, e.g. the choices of a form.
 */
export function labelNamed<T extends Named>(
  typed: string,
  labels: T[],
): T | undefined {
  return labels.find((label) => !label.deleted && sameName(label.name, typed))
}

/** An earlier description to suggest, with its last label; undefined when that is deleted or not stored. */
export interface DescriptionSuggestion {
  description: string
  label: Label | undefined
}

/** How many earlier descriptions are suggested at most. */
const MAX_DESCRIPTIONS = 6

/**
 * The earlier descriptions suggested for the typed letters: those that contain them, ignoring case and the spaces
 * around them; one that is the typed text, ignoring case and the spaces around it, first, then the rest in the order
 * given (most recent first). At most six, each with its label unless that is deleted.
 */
export function descriptionSuggestions(
  typed: string,
  recent: RecentDescription[],
  labels: Label[],
): DescriptionSuggestion[] {
  const text = matchText(typed)
  const isExact = ({ description }: RecentDescription) =>
    matchText(description) === text
  const matches = recent.filter(({ description }) =>
    description.toLowerCase().includes(text),
  )
  return [
    ...matches.filter(isExact),
    ...matches.filter((match) => !isExact(match)),
  ]
    .slice(0, MAX_DESCRIPTIONS)
    .map(({ description, labelId }) => ({
      description,
      label: labels.find((label) => label.id === labelId && !label.deleted),
    }))
}
