import assert from 'node:assert/strict'
import { Given, Then, When } from '@cucumber/cucumber'
import { Temporal } from 'temporal-polyfill'
import type { Contract, Label } from '../../src/domain/records.ts'
import type { Kind } from '../../src/sync/kinds.ts'
import { Devices } from '../support/devices.ts'
import type { Device, DeviceName } from '../support/devices.ts'
import { ZONE } from '../support/world.ts'
import type { TimetrackerWorld } from '../support/world.ts'

/** The devices of the scenario; fails the step if they are not connected yet. */
function devicesOf(world: TimetrackerWorld): Devices {
  assert.ok(world.devices, 'the laptop and the phone are not connected')
  return world.devices
}

/** Adds a billable label on the device through its label service. */
async function addLabel(device: Device, name: string): Promise<Label> {
  const result = await device.labelService.create(name, { billable: true })
  assert.ok(
    result.ok,
    `could not add label ${name} on the ${device}: ${JSON.stringify(result)}`,
  )
  return result.value
}

/** An ongoing contract of 36:00 billable a week from Monday 2 November 2026, starting 1:30 behind. */
async function addContract(device: Device): Promise<Contract> {
  const result = await device.contractService.save({
    startDate: '2026-11-02',
    billingCycle: 'week',
    billableLimit: 2160,
    startingBalance: -90,
  })
  assert.ok(
    result.ok,
    `could not set up the contract on the ${device}: ${JSON.stringify(result)}`,
  )
  return result.value
}

Given(
  'the laptop and the phone are connected to the backend',
  async function (this: TimetrackerWorld) {
    const devices = new Devices()
    this.devices = devices
    for (const device of devices.all()) {
      await devices.on(device, () => device.sync.syncNow())
    }
  },
)

When(
  'I add the label {string} on the {device}',
  async function (
    this: TimetrackerWorld,
    name: string,
    deviceName: DeviceName,
  ) {
    const devices = devicesOf(this)
    const device = devices.named(deviceName)
    await devices.on(device, () => addLabel(device, name))
  },
)

Then(
  'the {device} has the label {string}',
  async function (
    this: TimetrackerWorld,
    deviceName: DeviceName,
    name: string,
  ) {
    const device = devicesOf(this).named(deviceName)
    const label = await device.findLabel(name)
    const names = (await device.labelService.list()).map((l) => l.name)
    assert.ok(
      label,
      `no label ${name} on the ${device}; labels: ${JSON.stringify(names)}`,
    )
  },
)

When(
  'I add {aRecord} on the {device}',
  async function (this: TimetrackerWorld, kind: Kind, deviceName: DeviceName) {
    const devices = devicesOf(this)
    const device = devices.named(deviceName)
    const on = <R>(action: () => Promise<R>) => devices.on(device, action)
    switch (kind) {
      case 'label': {
        const record = await on(() => addLabel(device, 'Support'))
        this.addedRecord = { kind, record }
        break
      }
      case 'entry': {
        const label = await on(() => addLabel(device, 'Support'))
        // Monday 30 November 2026, 09:00–12:30 in Amsterdam.
        const result = await on(() =>
          device.entryService.add({
            date: Temporal.PlainDate.from('2026-11-30'),
            start: Temporal.PlainTime.from('09:00'),
            end: Temporal.PlainTime.from('12:30'),
            labelId: label.id,
            description: 'Fixed the login page',
            timeZone: ZONE,
          }),
        )
        assert.ok(
          result.ok,
          `could not add the entry: ${JSON.stringify(result)}`,
        )
        this.addedRecord = { kind, record: result.value }
        break
      }
      case 'contract': {
        const record = await on(() => addContract(device))
        this.addedRecord = { kind, record }
        break
      }
      case 'expectedHours': {
        const contract = await on(() => addContract(device))
        // 36:00 expected in the week of Monday 30 November 2026.
        const result = await on(() =>
          device.contractService.setExpected(contract, '2026-11-30', 2160),
        )
        assert.ok(
          result.ok && result.value,
          `could not set expected hours: ${JSON.stringify(result)}`,
        )
        this.addedRecord = { kind, record: result.value }
        break
      }
    }
  },
)

Then(
  'the {device} has the same {record}',
  async function (this: TimetrackerWorld, deviceName: DeviceName, kind: Kind) {
    const device = devicesOf(this).named(deviceName)
    const added = this.addedRecord
    assert.ok(added, 'no record was added')
    assert.equal(added.kind, kind, 'the kind of the record added')
    const record = await device.repositories[kind].get(added.record.id)
    assert.deepEqual(
      record,
      added.record,
      `${kind} ${added.record.id} on the ${device}`,
    )
  },
)
