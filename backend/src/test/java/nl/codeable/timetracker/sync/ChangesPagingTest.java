package nl.codeable.timetracker.sync;

import static java.util.Comparator.comparingLong;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import nl.codeable.timetracker.TestcontainersConfiguration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;

/**
 * {@code GET /api/changes} in pages: records of all types in sequence order, each once in its latest state, with
 * {@code sequence} and {@code more} telling the device where to go on.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT)
class ChangesPagingTest {

    /** The JSON arrays of a page, per record kind. */
    private static final Map<RecordKind, String> ARRAYS = Map.of(
            RecordKind.LABEL, "labels",
            RecordKind.ENTRY, "entries",
            RecordKind.CONTRACT, "contracts",
            RecordKind.EXPECTED_HOURS, "expectedHours");

    /** The tables, to look up a record's sequence number; the API never shows it in a record. */
    private static final Map<RecordKind, String> TABLES = Map.of(
            RecordKind.LABEL, "label",
            RecordKind.ENTRY, "entry",
            RecordKind.CONTRACT, "contract",
            RecordKind.EXPECTED_HOURS, "expected_hours");

    private final RestClient backend;
    private final JdbcClient jdbc;

    ChangesPagingTest(@LocalServerPort int serverPort, JdbcClient jdbc) {
        this.backend = RestClient.create("http://localhost:" + serverPort);
        this.jdbc = jdbc;
    }

    @BeforeEach
    void emptyTheTables() {
        TABLES.values().forEach(table -> jdbc.sql("DELETE FROM " + table).update());
    }

    @Test
    void givesRecordsOfAllTypesInPagesInSequenceOrder() {
        var labelA = putLabel("Support", false);
        var entryA = putEntry(labelA, "Tickets", false);
        var contractA = putContract(false);
        var labelB = putLabel("Helpdesk", false);
        var hoursA = putExpectedHours(contractA, false);
        var entryB = putEntry(labelB, "Calls", false);
        var contractB = putContract(false);

        var pages = allPages(2);

        assertThat(pages)
                .extracting(Page::records)
                .containsExactly(
                        List.of(labelA, entryA),
                        List.of(contractA, labelB),
                        List.of(hoursA, entryB),
                        List.of(contractB));
        assertThat(pages).extracting(Page::more).containsExactly(true, true, true, false);
    }

    @Test
    void saysNoMoreWhenTheLastPageIsFull() {
        var label = putLabel("Support", false);
        var entry = putEntry(label, "Tickets", false);
        var contract = putContract(false);
        var hours = putExpectedHours(contract, false);

        var pages = allPages(2);

        assertThat(pages).extracting(Page::records).containsExactly(List.of(label, entry), List.of(contract, hours));
        assertThat(pages).extracting(Page::more).containsExactly(true, false);
    }

    @Test
    void givesTheHighestSequenceNumberInThePage() {
        var label = putLabel("Support", false);
        var entry = putEntry(label, "Tickets", false);
        var contract = putContract(false);

        var first = changes(0, 2);
        var second = changes(first.get("sequence").asLong(), 2);

        assertThat(first.get("sequence").asLong()).isEqualTo(Math.max(sequenceOf(label), sequenceOf(entry)));
        assertThat(second.get("sequence").asLong()).isEqualTo(sequenceOf(contract));
    }

    @Test
    void givesAnEmptyPageWithTheSameSequenceWhenNothingChanged() {
        var label = putLabel("Support", false);
        putEntry(label, "Tickets", false);
        var last = changes(0, 2).get("sequence").asLong();

        var page = changes(last, 2);

        assertThat(recordsOf(page)).isEmpty();
        assertThat(page.get("sequence").asLong()).isEqualTo(last);
        assertThat(page.get("more").asBoolean()).isFalse();
    }

    @Test
    void givesSinceAsSequenceWhenThereAreNoChangesAtAll() {
        var page = changes(0, 500);

        assertThat(recordsOf(page)).isEmpty();
        assertThat(page.get("sequence").asLong()).isZero();
        assertThat(page.get("more").asBoolean()).isFalse();
    }

    @Test
    void givesARecordChangedTwiceOnceInItsLatestStateAfterTheChangesInBetween() {
        var label = putLabel("Support", false);
        var entry = putEntry(label, "Tickets", false);
        putLabel(label.id(), "Helpdesk", false);

        var pages = allPages(1);

        assertThat(pages).extracting(Page::records).containsExactly(List.of(entry), List.of(label));
        var latest = pages.getLast();
        assertThat(latest.page().get("labels").get(0).get("name").asString()).isEqualTo("Helpdesk");
        assertThat(latest.page().get("sequence").asLong())
                .isEqualTo(sequenceOf(label))
                .isGreaterThan(sequenceOf(entry));
    }

    @Test
    void includesDeletedRecords() {
        var label = putLabel("Support", false);
        var entry = putEntry(label, "Tickets", true);
        var contract = putContract(true);
        var hours = putExpectedHours(contract, true);
        putLabel(label.id(), "Support", true);

        var page = changes(0, 500);

        assertThat(recordsOf(page)).containsExactlyInAnyOrder(label, entry, contract, hours);
        for (var array : ARRAYS.values()) {
            assertThat(page.get(array))
                    .allSatisfy(record -> assertThat(record.get("deleted").asBoolean())
                            .as("deleted of %s", record)
                            .isTrue());
        }
    }

    @Test
    void givesOnlyTheFieldsOfTheDataModelWithoutTheSequenceNumber() {
        var label = putLabel("Support", false);
        putEntry(label, "Tickets", false);
        var contract = putContract(false);
        putExpectedHours(contract, false);

        var page = changes(0, 500);

        assertThat(fieldsOf(page.get("labels").get(0)))
                .containsExactlyInAnyOrder("id", "createdAt", "updatedAt", "deleted", "name", "billable");
        assertThat(fieldsOf(page.get("entries").get(0)))
                .containsExactlyInAnyOrder(
                        "id",
                        "createdAt",
                        "updatedAt",
                        "deleted",
                        "start",
                        "end",
                        "timeZone",
                        "description",
                        "labelId");
        assertThat(fieldsOf(page.get("contracts").get(0)))
                .containsExactlyInAnyOrder(
                        "id",
                        "createdAt",
                        "updatedAt",
                        "deleted",
                        "startDate",
                        "endDate",
                        "billingCycle",
                        "billableLimit",
                        "startingBalance");
        assertThat(fieldsOf(page.get("expectedHours").get(0)))
                .containsExactlyInAnyOrder(
                        "id", "createdAt", "updatedAt", "deleted", "contractId", "periodStart", "expected");
        assertThat(fieldsOf(page))
                .containsExactlyInAnyOrder("labels", "entries", "contracts", "expectedHours", "sequence", "more");
    }

    @Test
    void limitsAPageTo500ByDefault() {
        var labels = new ArrayList<Ref>();
        for (var i = 0; i < 501; i++) {
            labels.add(putLabel("Label " + i, false));
        }

        var page = backend.get().uri("/api/changes").retrieve().body(JsonNode.class);

        assertThat(recordsOf(page)).containsExactlyElementsOf(labels.subList(0, 500));
        assertThat(page.get("more").asBoolean()).isTrue();
    }

    @Test
    void acceptsALimitOf1000() {
        putLabel("Support", false);

        var response = changesResponse("/api/changes?since=0&limit=1000");

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
    }

    @Test
    void rejectsALimitAbove1000() {
        assertBadRequest("/api/changes?since=0&limit=1001");
    }

    @Test
    void rejectsALimitOfZero() {
        assertBadRequest("/api/changes?since=0&limit=0");
    }

    @Test
    void rejectsANegativeLimit() {
        assertBadRequest("/api/changes?since=0&limit=-1");
    }

    @Test
    void rejectsANegativeSince() {
        assertBadRequest("/api/changes?since=-1&limit=2");
    }

    private void assertBadRequest(String uri) {
        var response = changesResponse(uri);

        assertThat(response.getStatusCode()).as("status of %s", uri).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(response.getHeaders().getContentType())
                .as("content type of %s", uri)
                .hasToString("application/problem+json");
    }

    // --- Pages ---

    /** A page and its records in the order they were put, as far as that order is in this test's records. */
    private record Page(JsonNode page, List<Ref> records, boolean more) {}

    /** Follows {@code since=sequence} from 0 while {@code more} is true; stops after 100 pages to never hang. */
    private List<Page> allPages(int limit) {
        var pages = new ArrayList<Page>();
        var since = 0L;
        var more = true;
        while (more && pages.size() < 100) {
            var page = changes(since, limit);
            more = page.get("more").asBoolean();
            pages.add(new Page(page, inSequenceOrder(recordsOf(page)), more));
            since = page.get("sequence").asLong();
        }
        return pages;
    }

    private JsonNode changes(long since, int limit) {
        return backend.get()
                .uri("/api/changes?since={since}&limit={limit}", since, limit)
                .retrieve()
                .body(JsonNode.class);
    }

    private ResponseEntity<String> changesResponse(String uri) {
        return backend.get()
                .uri(uri)
                .retrieve()
                .onStatus(status -> true, (request, response) -> {})
                .toEntity(String.class);
    }

    /** The records of a page by kind and id, labels first, then entries, contracts and expected hours. */
    private static List<Ref> recordsOf(JsonNode page) {
        var records = new ArrayList<Ref>();
        for (var kind : RecordKind.values()) {
            var array = page.get(ARRAYS.get(kind));
            assertThat(array).as("%s in %s", ARRAYS.get(kind), page).isNotNull();
            for (var record : array) {
                records.add(new Ref(kind, record.get("id").asString()));
            }
        }
        return records;
    }

    /** The records sorted by their sequence number in the database, so a page can be compared with the put order. */
    private List<Ref> inSequenceOrder(List<Ref> records) {
        return records.stream().sorted(comparingLong(this::sequenceOf)).toList();
    }

    private long sequenceOf(Ref ref) {
        return jdbc.sql("SELECT sequence FROM " + TABLES.get(ref.kind()) + " WHERE id = ?::uuid")
                .param(ref.id())
                .query(Long.class)
                .single();
    }

    private static List<String> fieldsOf(JsonNode node) {
        return List.copyOf(node.propertyNames());
    }

    // --- Putting records ---

    /** A record by kind and id. */
    private record Ref(RecordKind kind, String id) {}

    private Ref putLabel(String name, boolean deleted) {
        return putLabel(UUID.randomUUID().toString(), name, deleted);
    }

    private Ref putLabel(String id, String name, boolean deleted) {
        return put(RecordKind.LABEL, id, """
                {"id":"%s","createdAt":"2026-11-29T09:00:00.000Z","updatedAt":"%s","deleted":%s,
                 "name":"%s","billable":true}
                """.formatted(id, now(), deleted, name));
    }

    private Ref putEntry(Ref label, String description, boolean deleted) {
        var id = UUID.randomUUID().toString();
        return put(RecordKind.ENTRY, id, """
                {"id":"%s","createdAt":"2026-11-29T09:00:00.000Z","updatedAt":"%s","deleted":%s,
                 "start":"2026-11-29T08:00:00.000Z","end":"2026-11-29T09:00:00.000Z",
                 "timeZone":"Europe/Amsterdam","description":"%s","labelId":"%s"}
                """.formatted(id, now(), deleted, description, label.id()));
    }

    private Ref putContract(boolean deleted) {
        var id = UUID.randomUUID().toString();
        return put(RecordKind.CONTRACT, id, """
                {"id":"%s","createdAt":"2026-11-29T09:00:00.000Z","updatedAt":"%s","deleted":%s,
                 "startDate":"2026-01-01","endDate":null,"billingCycle":"week",
                 "billableLimit":2160,"startingBalance":0}
                """.formatted(id, now(), deleted));
    }

    private Ref putExpectedHours(Ref contract, boolean deleted) {
        var id = UUID.randomUUID().toString();
        return put(RecordKind.EXPECTED_HOURS, id, """
                {"id":"%s","createdAt":"2026-11-29T09:00:00.000Z","updatedAt":"%s","deleted":%s,
                 "contractId":"%s","periodStart":"2026-11-23","expected":2160}
                """.formatted(id, now(), deleted, contract.id()));
    }

    private Ref put(RecordKind kind, String id, String body) {
        var response = backend.put()
                .uri(kind.path(), id)
                .contentType(MediaType.APPLICATION_JSON)
                .body(body)
                .retrieve()
                .toBodilessEntity();
        assertThat(response.getStatusCode().value()).as("PUT %s %s", kind, id).isEqualTo(204);
        return new Ref(kind, id);
    }

    private static String now() {
        return TestDevice.INSTANT.format(Instant.now());
    }
}
