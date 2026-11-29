package nl.codeable.timetracker.sync;

import static java.util.Objects.requireNonNull;

import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.web.client.RestClient;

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
    private final Map<RecordKind, Map<String, RecordJson>> records = new EnumMap<>(RecordKind.class);
    private long sequence;
    private boolean connected;

    TestDevice(String name, String backendUrl) {
        this.name = name;
        this.backend = RestClient.create(backendUrl);
        for (var kind : RecordKind.values()) {
            records.put(kind, new LinkedHashMap<>());
        }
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
        return add(new LabelJson(UUID.randomUUID().toString(), now, now, false, labelName, billable));
    }

    /** Adds a record locally and sends it; true when it reached the backend. */
    boolean add(RecordJson record) {
        records.get(record.kind()).put(record.id(), record);
        return send(record);
    }

    Optional<LabelJson> label(String labelName) {
        return records.get(RecordKind.LABEL).values().stream()
                .map(LabelJson.class::cast)
                .filter(label -> !label.deleted() && label.name().equals(labelName))
                .findFirst();
    }

    /** The device's copy of a record, deleted or not. */
    Optional<RecordJson> record(RecordKind kind, String id) {
        return Optional.ofNullable(records.get(kind).get(id));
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
            apply(requireNonNull(page.labels(), "GET /api/changes gave no labels"));
            apply(requireNonNull(page.entries(), "GET /api/changes gave no entries"));
            apply(requireNonNull(page.contracts(), "GET /api/changes gave no contracts"));
            apply(requireNonNull(page.expectedHours(), "GET /api/changes gave no expectedHours"));
            sequence = page.sequence();
        } while (page.more());
    }

    private void apply(List<? extends RecordJson> changed) {
        changed.forEach(record -> records.get(record.kind()).put(record.id(), record));
    }

    private boolean send(RecordJson record) {
        if (!connected) {
            return false;
        }
        var response = backend.put()
                .uri(record.kind().path(), record.id())
                .body(record)
                .retrieve()
                .toBodilessEntity();
        if (response.getStatusCode().value() != 204) {
            throw new IllegalStateException("PUT " + record.kind().path().replace("{id}", record.id()) + " answered "
                    + response.getStatusCode() + ", not 204");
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

    /**
     * A record as sent and fetched, with every field of docs/data-model.md. Instants and dates stay strings, so their
     * exact format is checked.
     */
    sealed interface RecordJson permits LabelJson, EntryJson, ContractJson, ExpectedHoursJson {
        String id();

        RecordKind kind();
    }

    record LabelJson(String id, String createdAt, String updatedAt, boolean deleted, String name, boolean billable)
            implements RecordJson {
        @Override
        public RecordKind kind() {
            return RecordKind.LABEL;
        }
    }

    record EntryJson(
            String id,
            String createdAt,
            String updatedAt,
            boolean deleted,
            String start,
            String end,
            String timeZone,
            String description,
            String labelId)
            implements RecordJson {
        @Override
        public RecordKind kind() {
            return RecordKind.ENTRY;
        }
    }

    record ContractJson(
            String id,
            String createdAt,
            String updatedAt,
            boolean deleted,
            String startDate,
            String endDate,
            String billingCycle,
            int billableLimit,
            int startingBalance)
            implements RecordJson {
        @Override
        public RecordKind kind() {
            return RecordKind.CONTRACT;
        }
    }

    record ExpectedHoursJson(
            String id,
            String createdAt,
            String updatedAt,
            boolean deleted,
            String contractId,
            String periodStart,
            int expected)
            implements RecordJson {
        @Override
        public RecordKind kind() {
            return RecordKind.EXPECTED_HOURS;
        }
    }

    /** One page of {@code GET /api/changes}. */
    record ChangesPage(
            List<LabelJson> labels,
            List<EntryJson> entries,
            List<ContractJson> contracts,
            List<ExpectedHoursJson> expectedHours,
            long sequence,
            boolean more) {}
}
