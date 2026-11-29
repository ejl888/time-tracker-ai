import assert from 'node:assert/strict'
import { Given, Then, When } from '@cucumber/cucumber'
import { Devices } from '../support/devices.ts'
import type { DeviceName } from '../support/devices.ts'
import type { TimetrackerWorld } from '../support/world.ts'
import { addLabel, assertHasLabel, devicesOf } from './sync.steps.ts'

// Steps of specs/first-sync.feature, with the texts of the backend's FirstSyncSteps.

Given(
  'the {device} is connected to the backend',
  async function (this: TimetrackerWorld, deviceName: DeviceName) {
    // Only this device uses the backend; the other one runs the app as it was before sync.
    const devices = new Devices([deviceName])
    this.devices = devices
    const device = devices.named(deviceName)
    await devices.on(device, () => device.sync.syncNow())
  },
)

Given(
  'the backend has the label {string} from the {device}',
  async function (
    this: TimetrackerWorld,
    name: string,
    deviceName: DeviceName,
  ) {
    const devices = devicesOf(this)
    const device = devices.named(deviceName)
    assert.ok(device.connected, `the ${device} is connected`)
    const before = devices.backend.sequence
    await devices.on(device, () => addLabel(device, name))
    assert.ok(
      devices.backend.sequence > before,
      `label ${name} from the ${device} reached the backend`,
    )
  },
)

/** A label the device made before it used the backend: only in its local records, never queued or synced. */
Given(
  'the {device} has the label {string} from before it used the backend',
  async function (
    this: TimetrackerWorld,
    deviceName: DeviceName,
    name: string,
  ) {
    const devices = devicesOf(this)
    const device = devices.named(deviceName)
    assert.ok(!device.connected, `the ${device} is not connected yet`)
    await devices.on(device, () => addLabel(device, name))
  },
)

When(
  'the {device} connects to the backend for the first time',
  async function (this: TimetrackerWorld, deviceName: DeviceName) {
    const devices = devicesOf(this)
    const device = devices.named(deviceName)
    assert.ok(!device.connected, `the ${device} is not connected yet`)
    await devices.on(device, () => device.connect())
  },
)

Then(
  'both devices have the labels {string} and {string}',
  async function (this: TimetrackerWorld, name: string, otherName: string) {
    for (const device of devicesOf(this).all()) {
      for (const labelName of [name, otherName]) {
        await assertHasLabel(device, labelName)
      }
    }
  },
)
