package nl.codeable.timetracker.sync;

import java.util.List;

/** The laptop and the phone of one scenario. */
class Devices {

    private final TestDevice laptop;
    private final TestDevice phone;

    Devices(String backendUrl) {
        this.laptop = new TestDevice("laptop", backendUrl);
        this.phone = new TestDevice("phone", backendUrl);
    }

    TestDevice named(String name) {
        return switch (name) {
            case "laptop" -> laptop;
            case "phone" -> phone;
            default -> throw new IllegalArgumentException("No device named " + name);
        };
    }

    List<TestDevice> all() {
        return List.of(laptop, phone);
    }

    /**
     * Stands in for the "changed" event until the backend sends it (PR 5): after a device's change reached the
     * backend, every other device that is connected, online and has the app open fetches the changes.
     */
    void changeReachedBackend(TestDevice from) {
        all().stream()
                .filter(device -> device != from && device.receivesChangedEvents())
                .forEach(TestDevice::fetchChanges);
    }
}
