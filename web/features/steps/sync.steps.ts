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
export function devicesOf(world: TimetrackerWorld): Devices {
  assert.ok(world.devices, 'the laptop and the phone are not connected')
  return world.devices
}

/** Adds a billable label on the device through its label service. */
export async function addLabel(device: Device, name: string): Promise<Label> {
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

/** The label with this name on the device that is not deleted; fails the step if there is none. */
async function existingLabel(device: Device, name: string): Promise<Label> {
  const label = await device.findLabel(name)
  assert.ok(label, `no label ${name} on the ${device}`)
  return label
}

/** Fails the step when a change through the label service is rejected. */
function assertChanged(
  result: { ok: boolean },
  what: string,
  device: Device,
): void {
  assert.ok(
    result.ok,
    `could not ${what} on the ${device}: ${JSON.stringify(result)}`,
  )
}

/** Asserts the device has a label with this name that is not deleted, and returns it. */
export async function assertHasLabel(
  device: Device,
  name: string,
): Promise<Label> {
  const label = await device.findLabel(name)
  const names = (await device.labelService.list()).map((l) => l.name)
  assert.ok(
    label,
    `no label ${name} on the ${device}; labels: ${JSON.stringify(names)}`,
  )
  return label
}

/** The laptop adds the billable label, it reaches the backend and the phone fetches it. */
async function labelOnBothDevices(
  world: TimetrackerWorld,
  name: string,
): Promise<void> {
  const devices = devicesOf(world)
  const { laptop } = devices
  await devices.on(laptop, () => addLabel(laptop, name))
  for (const device of devices.all()) await assertHasLabel(device, name)
}

/** Asserts every device has the label and it is billable. */
async function bothHaveBillableLabel(
  world: TimetrackerWorld,
  name: string,
): Promise<void> {
  for (const device of devicesOf(world).all()) {
    const label = await assertHasLabel(device, name)
    assert.equal(
      label.billable,
      true,
      `label ${name} on the ${device} billable`,
    )
  }
}

When(
  'I rename the label {string} to {string} on the {device}',
  async function (
    this: TimetrackerWorld,
    oldName: string,
    newName: string,
    deviceName: DeviceName,
  ) {
    const devices = devicesOf(this)
    const device = devices.named(deviceName)
    const label = await existingLabel(device, oldName)
    const result = await devices.on(device, () =>
      device.labelService.rename(label.id, newName),
    )
    assertChanged(result, `rename label ${oldName} to ${newName}`, device)
  },
)

When(
  'I make the label {string} non-billable on the {device}',
  async function (
    this: TimetrackerWorld,
    name: string,
    deviceName: DeviceName,
  ) {
    const devices = devicesOf(this)
    const device = devices.named(deviceName)
    const label = await existingLabel(device, name)
    const result = await devices.on(device, () =>
      device.labelService.setBillable(label.id, false),
    )
    assertChanged(result, `make label ${name} non-billable`, device)
  },
)

When(
  'I delete the label {string} on the {device}',
  async function (
    this: TimetrackerWorld,
    name: string,
    deviceName: DeviceName,
  ) {
    const devices = devicesOf(this)
    const device = devices.named(deviceName)
    const label = await existingLabel(device, name)
    const result = await devices.on(device, () =>
      device.labelService.remove(label.id),
    )
    assertChanged(result, `delete label ${name}`, device)
  },
)

Given(
  'the {device} is offline',
  function (this: TimetrackerWorld, deviceName: DeviceName) {
    devicesOf(this).named(deviceName).goOffline()
  },
)

When(
  'the {device} is online again',
  async function (this: TimetrackerWorld, deviceName: DeviceName) {
    const devices = devicesOf(this)
    const device = devices.named(deviceName)
    await devices.on(device, () => device.goOnline())
  },
)

Given(
  'the app on the {device} is closed',
  function (this: TimetrackerWorld, deviceName: DeviceName) {
    devicesOf(this).named(deviceName).closeApp()
  },
)

When(
  'I open the app on the {device}',
  async function (this: TimetrackerWorld, deviceName: DeviceName) {
    const devices = devicesOf(this)
    const device = devices.named(deviceName)
    await devices.on(device, () => device.openApp())
  },
)

Given(
  'the label {string} is on both devices',
  async function (this: TimetrackerWorld, name: string) {
    await labelOnBothDevices(this, name)
  },
)

Given(
  'the billable label {string} is on both devices',
  async function (this: TimetrackerWorld, name: string) {
    await labelOnBothDevices(this, name)
    await bothHaveBillableLabel(this, name)
  },
)

Then(
  'both devices have the label {string}',
  async function (this: TimetrackerWorld, name: string) {
    for (const device of devicesOf(this).all()) {
      await assertHasLabel(device, name)
    }
  },
)

Then(
  'both devices have the billable label {string}',
  async function (this: TimetrackerWorld, name: string) {
    await bothHaveBillableLabel(this, name)
  },
)

Then(
  'the {device} has no label {string} or {string}',
  async function (
    this: TimetrackerWorld,
    deviceName: DeviceName,
    name: string,
    otherName: string,
  ) {
    const device = devicesOf(this).named(deviceName)
    for (const absent of [name, otherName]) {
      assert.equal(
        await device.findLabel(absent),
        undefined,
        `label ${absent} on the ${device}`,
      )
    }
  },
)

Then(
  'the label {string} is deleted on the {device}',
  async function (
    this: TimetrackerWorld,
    name: string,
    deviceName: DeviceName,
  ) {
    const device = devicesOf(this).named(deviceName)
    const named = (await device.repositories.label.all()).filter(
      (label) => label.name === name,
    )
    assert.equal(named.length, 1, `labels ${name} on the ${device}`)
    assert.equal(
      named[0].deleted,
      true,
      `label ${name} on the ${device} deleted`,
    )
  },
)
