package nl.codeable.timetracker.sync;

import static org.assertj.core.api.Assertions.assertThat;

import io.cucumber.java.ParameterType;
import io.cucumber.java.en.Given;
import io.cucumber.java.en.Then;
import io.cucumber.java.en.When;

/** Steps of specs/sync.feature. */
public class SyncSteps {

    private final Devices devices;

    public SyncSteps(Devices devices) {
        this.devices = devices;
    }

    @ParameterType("laptop|phone")
    public TestDevice device(String name) {
        return devices.named(name);
    }

    @Given("the laptop and the phone are connected to the backend")
    public void theLaptopAndThePhoneAreConnectedToTheBackend() {
        devices.all().forEach(TestDevice::connect);
    }

    @When("I add the label {string} on the {device}")
    public void iAddTheLabelOnThe(String name, TestDevice device) {
        if (device.addLabel(name, true)) {
            devices.changeReachedBackend(device);
        }
    }

    @Then("the {device} has the label {string}")
    public void theDeviceHasTheLabel(TestDevice device, String name) {
        assertThat(device.label(name)).as("label %s on the %s", name, device).isPresent();
    }
}
