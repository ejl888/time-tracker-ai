import assert from 'node:assert/strict'
import { Then, When } from '@cucumber/cucumber'
import type { DataTable } from '@cucumber/cucumber'
import {
  descriptionSuggestions,
  labelNamed,
  labelSuggestions,
} from '../../src/domain/suggestions.ts'
import type { TimetrackerWorld } from '../support/world.ts'

When(
  'I type {string} in Label',
  async function (this: TimetrackerWorld, typed: string) {
    this.labelSuggestions = labelSuggestions(
      typed,
      await this.labelService.list(),
    )
  },
)

// A regular expression instead of {string}: in an Examples row the typed text can itself be quoted to keep its
// spaces ("  Lunch "), which {string} cannot match. The inner quotes are removed, as with {name}.
When(
  /^I type "(.*)" in Label without picking a suggestion$/,
  async function (this: TimetrackerWorld, text: string) {
    const typed =
      text.length >= 2 && text.startsWith('"') && text.endsWith('"')
        ? text.slice(1, -1)
        : text
    this.typedLabel = {
      typed,
      label: labelNamed(typed, await this.labelService.list()),
    }
  },
)

/** The names of the labels last suggested; fails the step if nothing was typed in Label. */
function suggestedNames(world: TimetrackerWorld): string[] {
  assert.ok(world.labelSuggestions, 'nothing was typed in Label')
  return world.labelSuggestions.map((label) => label.name)
}

Then(
  'the suggested labels are:',
  function (this: TimetrackerWorld, table: DataTable) {
    const expected = table.hashes().map(({ label }) => label)
    assert.deepEqual(suggestedNames(this), expected)
  },
)

Then('no labels are suggested', function (this: TimetrackerWorld) {
  assert.deepEqual(suggestedNames(this), [])
})

Then('the label is not found', function (this: TimetrackerWorld) {
  assert.ok(this.typedLabel, 'nothing was typed in Label')
  assert.equal(
    this.typedLabel.label,
    undefined,
    `"${this.typedLabel.typed}" names ${this.typedLabel.label?.name}`,
  )
})

// Like 'the label is {name}', but not for "the label is rejected" in labels.steps.ts, which would be ambiguous.
Then(
  /^the label is (?!rejected$)("[^"]*"|[^\s"]+)$/,
  function (this: TimetrackerWorld, text: string) {
    const name = text.startsWith('"') ? text.slice(1, -1) : text
    assert.ok(this.typedLabel, 'nothing was typed in Label')
    assert.equal(
      this.typedLabel.label?.name,
      name,
      `the label typed as "${this.typedLabel.typed}"`,
    )
  },
)

When(
  'I type {string} in Description',
  async function (this: TimetrackerWorld, typed: string) {
    this.descriptionSuggestions = descriptionSuggestions(
      typed,
      await this.entryService.recentDescriptions(),
      await this.labelService.list(),
    )
  },
)

/** The descriptions last suggested with their label's name, '' without a label; fails if nothing was typed. */
function suggestedDescriptions(
  world: TimetrackerWorld,
): { description: string; label: string }[] {
  assert.ok(world.descriptionSuggestions, 'nothing was typed in Description')
  return world.descriptionSuggestions.map(({ description, label }) => ({
    description,
    label: label?.name ?? '',
  }))
}

Then(
  'the suggested descriptions are:',
  function (this: TimetrackerWorld, table: DataTable) {
    const expected = table.hashes().map(({ description, label }) => ({
      description: description ?? '',
      label: label ?? '',
    }))
    assert.deepEqual(suggestedDescriptions(this), expected)
  },
)

Then('no descriptions are suggested', function (this: TimetrackerWorld) {
  assert.deepEqual(suggestedDescriptions(this), [])
})
