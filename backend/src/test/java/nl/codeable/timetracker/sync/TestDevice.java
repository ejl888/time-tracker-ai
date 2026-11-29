package nl.codeable.timetracker.sync;

import static java.util.Objects.requireNonNull;

import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;

/**
 * A device that syncs with the backend over HTTP, like the web app will (decisions 19–21). It works on the wire format
 * only, so the specs check the HTTP contract, not the backend's classes.
 */
class TestDevice {

    /** Instants on the wire: ISO 8601 in UTC, always with milliseconds (docs/data-model.md). */
    static final DateTimeFormatter INSTANT =
            DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC);

    private final String name;
    private final RestClient backend;
    private final Map<String, LabelJson> labels = new LinkedHashMap<>();
    private long sequence;
    private boolean connected;

    TestDevice(String name, String backendUrl) {
        this.name = name;
        this.backend = RestClient.create(backendUrl);
    }

    /** The first connection: the device has no records yet, so it only fetches everything from 0. */
    void connect() {
        connected = true;
        sequence = 0;
        fetchChanges();
    }

    boolean isConnected() {
        return connected;
    }

    /** Adds a label locally and sends it; true when it reached the backend. */
    boolean addLabel(String labelName, boolean billable) {
        var now = now();
        var label = new LabelJson(UUID.randomUUID().toString(), now, now, false, labelName, billable);
        labels.put(label.id(), label);
        return send(label);
    }

    Optional<LabelJson> label(String labelName) {
        return labels.values().stream()
                .filter(label -> !label.deleted() && label.name().equals(labelName))
                .findFirst();
    }

    /** Fetches every change since the last known sequence number, page by page, and applies it. */
    void fetchChanges() {
        ChangesPage page;
        do {
            page = requireNonNull(
                    backend.get()
                            .uri("/api/changes?since={since}", sequence)
                            .retrieve()
                            .body(ChangesPage.class),
                    "GET /api/changes gave no body");
            requireNonNull(page.labels(), "GET /api/changes gave no labels");
            page.labels().forEach(label -> labels.put(label.id(), label));
            sequence = page.sequence();
        } while (page.more());
    }

    private boolean send(LabelJson label) {
        if (!connected) {
            return false;
        }
        var response = backend.put()
                .uri("/api/labels/{id}", label.id())
                .body(label)
                .retrieve()
                .toBodilessEntity();
        if (response.getStatusCode().value() != 204) {
            throw new IllegalStateException(
                    "PUT /api/labels/" + label.id() + " answered " + response.getStatusCode() + ", not 204");
        }
        return true;
    }

    private static String now() {
        return INSTANT.format(Instant.now().truncatedTo(ChronoUnit.MILLIS));
    }

    @Override
    public String toString() {
        return name;
    }

    /** A label as sent and fetched; instants stay strings so their exact format is checked. */
    record LabelJson(String id, String createdAt, String updatedAt, boolean deleted, String name, boolean billable) {}

    /** One page of {@code GET /api/changes}; the other record types are not needed by the devices yet. */
    record ChangesPage(
            List<LabelJson> labels,
            List<JsonNode> entries,
            List<JsonNode> contracts,
            List<JsonNode> expectedHours,
            long sequence,
            boolean more) {}
}
