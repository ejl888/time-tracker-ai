package nl.codeable.timetracker.sync;

import static org.assertj.core.api.Assertions.assertThat;

import io.cucumber.java.ParameterType;
import io.cucumber.java.en.Given;
import io.cucumber.java.en.Then;
import io.cucumber.java.en.When;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import nl.codeable.timetracker.sync.TestDevice.ContractJson;
import nl.codeable.timetracker.sync.TestDevice.EntryJson;
import nl.codeable.timetracker.sync.TestDevice.ExpectedHoursJson;
import nl.codeable.timetracker.sync.TestDevice.LabelJson;
import nl.codeable.timetracker.sync.TestDevice.RecordJson;

/** Steps of specs/sync.feature. */
public class SyncSteps {

    private final Devices devices;

    /** The record the last "I add …" step talks about. */
    private RecordJson added;

    public SyncSteps(Devices devices) {
        this.devices = devices;
    }

    @ParameterType("laptop|phone")
    public TestDevice device(String name) {
        return devices.named(name);
    }

    @ParameterType("a label|an entry|a contract|expected hours")
    public RecordKind aRecord(String text) {
        return RecordKind.named(text);
    }

    @ParameterType("label|entry|contract|expected hours")
    public RecordKind record(String text) {
        return RecordKind.named(text);
    }

    @Given("the laptop and the phone are connected to the backend")
    public void theLaptopAndThePhoneAreConnectedToTheBackend() {
        devices.all().forEach(device -> reached(device, device.connect()));
    }

    @When("I add the label {string} on the {device}")
    public void iAddTheLabelOnThe(String name, TestDevice device) {
        reached(device, device.addLabel(name, true));
    }

    @When("I rename the label {string} to {string} on the {device}")
    public void iRenameTheLabelToOnThe(String oldName, String newName, TestDevice device) {
        reached(device, device.renameLabel(oldName, newName));
    }

    @When("I make the label {string} non-billable on the {device}")
    public void iMakeTheLabelNonBillableOnThe(String name, TestDevice device) {
        reached(device, device.makeLabelNonBillable(name));
    }

    @When("I delete the label {string} on the {device}")
    public void iDeleteTheLabelOnThe(String name, TestDevice device) {
        reached(device, device.deleteLabel(name));
    }

    @Given("the {device} is offline")
    public void theDeviceIsOffline(TestDevice device) {
        device.goOffline();
    }

    @When("the {device} is online again")
    public void theDeviceIsOnlineAgain(TestDevice device) {
        reached(device, device.goOnline());
    }

    @Given("the app on the {device} is closed")
    public void theAppOnTheDeviceIsClosed(TestDevice device) {
        device.closeApp();
    }

    @When("I open the app on the {device}")
    public void iOpenTheAppOnThe(TestDevice device) {
        reached(device, device.openApp());
    }

    @Given("the label {string} is on both devices")
    public void theLabelIsOnBothDevices(String name) {
        labelOnBothDevices(name);
    }

    @Given("the billable label {string} is on both devices")
    public void theBillableLabelIsOnBothDevices(String name) {
        labelOnBothDevices(name);
        bothDevicesHaveTheBillableLabel(name);
    }

    @Then("both devices have the label {string}")
    public void bothDevicesHaveTheLabel(String name) {
        for (var device : devices.all()) {
            theDeviceHasTheLabel(device, name);
        }
    }

    @Then("both devices have the billable label {string}")
    public void bothDevicesHaveTheBillableLabel(String name) {
        for (var device : devices.all()) {
            assertThat(device.label(name))
                    .as("label %s on the %s", name, device)
                    .hasValueSatisfying(
                            label -> assertThat(label.billable()).as("billable").isTrue());
        }
    }

    @Then("the {device} has no label {string} or {string}")
    public void theDeviceHasNoLabelOr(TestDevice device, String name, String otherName) {
        assertThat(device.label(name)).as("label %s on the %s", name, device).isEmpty();
        assertThat(device.label(otherName))
                .as("label %s on the %s", otherName, device)
                .isEmpty();
    }

    @Then("the label {string} is deleted on the {device}")
    public void theLabelIsDeletedOnThe(String name, TestDevice device) {
        assertThat(device.labelsNamed(name))
                .as("labels %s on the %s", name, device)
                .singleElement()
                .satisfies(label -> assertThat(label.deleted()).as("deleted").isTrue());
    }

    @Then("the {device} has the label {string}")
    public void theDeviceHasTheLabel(TestDevice device, String name) {
        assertThat(device.label(name)).as("label %s on the %s", name, device).isPresent();
    }

    @When("I add {aRecord} on the {device}")
    public void iAddARecordOnThe(RecordKind kind, TestDevice device) {
        added = switch (kind) {
            case LABEL -> label();
            case ENTRY -> entry(add(label(), device).id());
            case CONTRACT -> contract();
            case EXPECTED_HOURS -> expectedHours(add(contract(), device).id());
        };
        add(added, device);
    }

    @Then("the {device} has the same {record}")
    public void theDeviceHasTheSame(TestDevice device, RecordKind kind) {
        assertThat(added.kind()).isEqualTo(kind);
        assertThat(device.record(kind, added.id()))
                .as("%s %s on the %s", kind, added.id(), device)
                .contains(added);
    }

    private RecordJson add(RecordJson record, TestDevice device) {
        reached(device, device.add(record));
        return record;
    }

    /** The laptop adds a billable label, it reaches the backend and the phone fetches it. */
    private void labelOnBothDevices(String name) {
        var laptop = devices.named("laptop");
        assertThat(laptop.addLabel(name, true))
                .as("label %s from the laptop reached the backend", name)
                .isTrue();
        devices.changeReachedBackend(laptop);
        bothDevicesHaveTheLabel(name);
    }

    /** The stand-in for the "changed" event: when the device's change reached the backend, the others fetch. */
    private void reached(TestDevice device, boolean reachedBackend) {
        if (reachedBackend) {
            devices.changeReachedBackend(device);
        }
    }

    private static LabelJson label() {
        var now = now();
        return new LabelJson(id(), now, now, false, "Support", true);
    }

    /** Monday 30 November 2026, 09:00–12:30 in Amsterdam (UTC+1). */
    private static EntryJson entry(String labelId) {
        var now = now();
        return new EntryJson(
                id(),
                now,
                now,
                false,
                "2026-11-30T08:00:00.000Z",
                "2026-11-30T11:30:00.000Z",
                "Europe/Amsterdam",
                "Fixed the login page",
                labelId);
    }

    /** An ongoing contract of 36:00 billable a week, starting 1:30 behind. */
    private static ContractJson contract() {
        var now = now();
        return new ContractJson(id(), now, now, false, "2026-11-02", null, "week", 2160, -90);
    }

    /** 36:00 expected in the week of Monday 30 November 2026. */
    private static ExpectedHoursJson expectedHours(String contractId) {
        var now = now();
        return new ExpectedHoursJson(id(), now, now, false, contractId, "2026-11-30", 2160);
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }

    private static String now() {
        return TestDevice.INSTANT.format(Instant.now().truncatedTo(ChronoUnit.MILLIS));
    }
}
