package nl.codeable.timetracker.sync;

import static org.assertj.core.api.Assertions.assertThat;

import io.cucumber.java.en.Given;
import io.cucumber.java.en.Then;
import io.cucumber.java.en.When;

/** Steps of specs/first-sync.feature; the {device} parameter type comes from {@link SyncSteps}. */
public class FirstSyncSteps {

    private final Devices devices;

    public FirstSyncSteps(Devices devices) {
        this.devices = devices;
    }

    @Given("the {device} is connected to the backend")
    public void theDeviceIsConnectedToTheBackend(TestDevice device) {
        connect(device);
    }

    @Given("the backend has the label {string} from the {device}")
    public void theBackendHasTheLabelFromThe(String name, TestDevice device) {
        assertThat(device.isConnected()).as("the %s is connected", device).isTrue();
        assertThat(device.addLabel(name, true))
                .as("label %s from the %s reached the backend", name, device)
                .isTrue();
        devices.changeReachedBackend(device);
    }

    /** A record the device made before it used the backend: local only, without a sequence number. */
    @Given("the {device} has the label {string} from before it used the backend")
    public void theDeviceHasTheLabelFromBeforeItUsedTheBackend(TestDevice device, String name) {
        assertThat(device.isConnected()).as("the %s is connected", device).isFalse();
        device.addLabel(name, true);
    }

    @When("the {device} connects to the backend for the first time")
    public void theDeviceConnectsToTheBackendForTheFirstTime(TestDevice device) {
        assertThat(device.isConnected()).as("the %s is connected", device).isFalse();
        connect(device);
    }

    @Then("both devices have the labels {string} and {string}")
    public void bothDevicesHaveTheLabelsAnd(String name, String otherName) {
        for (var device : devices.all()) {
            for (var labelName : new String[] {name, otherName}) {
                assertThat(device.label(labelName))
                        .as("label %s on the %s", labelName, device)
                        .isPresent();
            }
        }
    }

    private void connect(TestDevice device) {
        if (device.connect()) {
            devices.changeReachedBackend(device);
        }
    }
}
