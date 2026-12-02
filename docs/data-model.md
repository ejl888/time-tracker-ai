# Data model

The contract between the web app, the backend (phase 2) and the mobile app. Change it in the same PR as any model
change. Business rules live in [requirements.md](requirements.md) and the [specs](../specs); this document describes
what is stored.

## Value types

| Type | Format | Example | Java |
|---|---|---|---|
| Id | UUID v4, generated on the device | `"0b6f5a1e-…"` | `UUID` |
| Instant | UTC, ISO 8601 with milliseconds | `"2026-11-18T08:00:00.000Z"` | `Instant` |
| Time zone | IANA name | `"Europe/Amsterdam"` | `String`, checked against `ZoneId.getAvailableZoneIds()` |
| Date | ISO 8601 calendar date | `"2026-11-18"` | `LocalDate` |
| Minutes | Whole minutes, may be negative where noted | `2160` (= 36:00) | `int` |

Durations and hour amounts are always whole minutes, never fractions of hours, and are shown as `H:MM`.

## Common fields

Every record has:

| Field | Type | Notes |
|---|---|---|
| `id` | Id | Generated on the device, so records can be created offline without conflicts |
| `createdAt` | Instant | |
| `updatedAt` | Instant | Set by the device on every change; the backend stores it as sent and finds changes by its own sequence number (roadmap decision 29) |
| `deleted` | boolean | Soft delete: deleted records are kept, so sync can pass deletions on |

## Records

### Label

| Field | Type | Notes |
|---|---|---|
| `name` | string | Trimmed; unique among labels that are not deleted, ignoring case (Unicode lower case, any locale; accents count) |
| `billable` | boolean | Fixed once an entry that is not deleted uses the label |

### Entry

| Field | Type | Notes |
|---|---|---|
| `start` | Instant | |
| `end` | Instant | After `start`; at most the start of the next day in `timeZone` (shown as `24:00`) |
| `timeZone` | Time zone | The zone the entry was entered in; the device's zone when created |
| `description` | string | May be empty |
| `labelId` | Id | Required; may point to a deleted label, which is still shown |

An entry is always shown in its own `timeZone`, not the device's, so its times do not shift when travelling.
The **date** of an entry is the local date of `start` in its `timeZone`; it is derived, not stored.
The **duration** is `end − start`, so it is correct on the nights the clocks change.

Converting a local date and time to an instant follows Java's `ZonedDateTime` behaviour (`compatible` in the
`Temporal` API): a time that does not exist (clocks go forward) moves forward by the gap; a time that occurs twice
(clocks go back) uses the earlier one.

### Contract

| Field | Type | Notes |
|---|---|---|
| `startDate` | Date | |
| `endDate` | Date or `null` | Last day of the contract; `null` while it is ongoing |
| `billingCycle` | `"week"` or `"month"` | Weeks run Monday to Sunday |
| `billableLimit` | Minutes | Maximum billed per period |
| `startingBalance` | Minutes | Default 0; may be negative |

Contracts never overlap. An entry belongs to the contract whose dates include the entry's date.

### ExpectedHours

| Field | Type | Notes |
|---|---|---|
| `contractId` | Id | |
| `periodStart` | Date | Monday of the week or first day of the month, matching the contract's billing cycle |
| `expected` | Minutes | Expected billable hours for the period |

At most one record per contract and period that is not deleted. Without one, the billed hours of the period are 0.

## Derived, never stored

Billing periods, worked hours, billed hours, balance and hours left to work are calculated from the records above
(see [requirements.md](requirements.md)).

## Sync API

The backend stores every record as the device sends it and numbers each change (roadmap decisions 20, 21, 29).
All paths are under `/api`; records on the wire are the JSON of the records above, field for field.

| Request | What |
|---|---|
| `PUT /api/labels/{id}`, `/api/entries/{id}`, `/api/contracts/{id}`, `/api/expected-hours/{id}` | The whole record; it replaces what the backend has for that id, so the change that arrives last wins. `204 No Content` |
| `GET /api/changes?since=<n>&limit=<m>` | The records changed after sequence number `n` (default 0, at least 0), at most `m` (default 500, 1 to 1000) |
| `GET /api/events` | A stream of Server-Sent Events (`text/event-stream`) that stays open: an event `changed` after each stored change, with its sequence number as data |

A page of changes:

```json
{ "labels": [], "entries": [], "contracts": [], "expectedHours": [], "sequence": 42, "more": false }
```

- Each record appears once, in its latest state; deleted records are included (`deleted: true`).
- `sequence` is the highest sequence number in the page, or `since` when the page is empty. A device stores it and
  asks again with `since=sequence` while `more` is `true`; `since=0` fetches everything.
- The sequence number is the backend's: it is not a field of the records and devices never send it.
- Input is read strictly, so a record comes back exactly as sent. A `400` with an `application/problem+json` body,
  and nothing stored, for:
  - a missing or `null` field, except `endDate` of a contract, which may be `null` or left out;
  - an unknown field, such as `sequence`;
  - a value of the wrong type: no fractions where whole minutes are expected, and no conversion between strings,
    numbers and booleans (`"2160"` is not a number, `123` is not a name);
  - an instant in any other form than `2026-11-18T08:00:00.000Z` (UTC, exactly three digits of milliseconds, `Z`);
  - a time zone that is not an IANA name, such as `+01:00`;
  - a path id that differs from the body's `id`;
  - a `since` or `limit` out of range.
- Domain rules, such as unique label names, are not checked (decision 23).

The event stream only says that something changed (decision 20):

```text
:connected

event:changed
data: 43

:heartbeat
```

- A device fetches the changes itself with `GET /api/changes`, after an event and after (re)connecting, since events
  sent while it was not connected are not repeated. Its own changes are announced too.
- A comment (`:`) opens the stream and follows every 25 seconds, so proxies keep a quiet stream open and the backend
  finds streams of devices that left.

## Storage in phase 1

The browser's localStorage holds one key per record type, each with a JSON array of records:
`timetracker.labels`, `timetracker.entries`, `timetracker.contracts`, `timetracker.expectedHours`.
`timetracker.schemaVersion` holds the model version (now `1`), so later model changes can convert stored data.
Only the repository implementation reads or writes these keys.

The sync (roadmap step 8) keeps its own keys next to them:

| Key | Holds |
|---|---|
| `timetracker.syncQueue` | The changes not yet sent, as a JSON array of `{ "kind": "label" \| "entry" \| "contract" \| "expectedHours", "record": … }`, oldest first; at most one per record, the latest |
| `timetracker.syncSequence` | The `sequence` of the last page of changes fetched; absent until this browser fetched its first page |
| `timetracker.syncFirstQueued` | Set while the first sync has queued all local records but not yet fetched; keeps them from being queued twice |

## Not yet in the model

Added together with their stories: Client and Project (US-12), 4-week blocks (open question 1 in the requirements).
