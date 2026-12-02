package nl.codeable.timetracker.sync;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import nl.codeable.timetracker.TestcontainersConfiguration;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;

/** Live updates (decision 20): every stored change is announced on {@code GET /api/events} by its sequence number. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT, properties = "timetracker.events.heartbeat=200ms")
class EventsApiTest {

    private static final Duration WAIT = Duration.ofSeconds(5);

    /** Long enough for a few heartbeats, short enough to keep the test quick. */
    private static final Duration QUIET = Duration.ofSeconds(1);

    private final int serverPort;
    private final RestClient backend;
    private final JdbcClient jdbc;
    private final HttpClient client = EventStream.newClient();
    private final List<EventStream> streams = new ArrayList<>();

    EventsApiTest(@LocalServerPort int serverPort, JdbcClient jdbc) {
        this.serverPort = serverPort;
        this.backend = RestClient.create("http://localhost:" + serverPort);
        this.jdbc = jdbc;
    }

    /** The tests share one database with the other Spring Boot tests; a full page of their records would hide ours. */
    @BeforeEach
    void emptyTables() {
        for (var table : new String[] {"label", "entry", "contract", "expected_hours"}) {
            jdbc.sql("DELETE FROM " + table).update();
        }
    }

    @AfterEach
    void closeStreams() {
        streams.forEach(EventStream::close);
        client.shutdownNow();
    }

    @Test
    void opensAnEventStream() throws Exception {
        var stream = open();

        assertThat(stream.contentType())
                .hasValueSatisfying(
                        type -> assertThat(MediaType.parseMediaType(type).isCompatibleWith(MediaType.TEXT_EVENT_STREAM))
                                .as("content type %s", type)
                                .isTrue());
    }

    @Test
    void announcesAStoredChangeByItsSequenceNumber() throws Exception {
        var stream = open();
        var id = UUID.randomUUID().toString();

        assertThat(putLabel(id, id)).isEqualTo(HttpStatus.NO_CONTENT);

        var sequence = changesSince(0).get("sequence").asLong();
        assertThat(stream.nextEvent(WAIT)).hasValue(new EventStream.Event("changed", Long.toString(sequence)));
    }

    @Test
    void announcesNothingForARefusedChange() throws Exception {
        var stream = open();
        var id = UUID.randomUUID().toString();

        var status = putLabel(id, UUID.randomUUID().toString());

        assertThat(status).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(stream.nextEvent(QUIET)).isEmpty();
    }

    @Test
    void announcesAChangeOnEveryOpenStream() throws Exception {
        var first = open();
        var second = open();
        var id = UUID.randomUUID().toString();

        putLabel(id, id);

        var expected = new EventStream.Event(
                "changed", Long.toString(changesSince(0).get("sequence").asLong()));
        assertThat(first.nextEvent(WAIT)).hasValue(expected);
        assertThat(second.nextEvent(WAIT)).hasValue(expected);
    }

    @Test
    void sendsAHeartbeatCommentToAQuietStream() throws Exception {
        var stream = open();

        assertThat(stream.awaitComment("heartbeat", QUIET))
                .as("a heartbeat comment within %s", QUIET)
                .isTrue();
    }

    /** Opens a stream; a stream the backend does not serve would make every quiet check pass, so it fails here. */
    private EventStream open() throws Exception {
        var stream = EventStream.open(client, serverPort);
        streams.add(stream);
        assertThat(stream.status()).as("status of GET /api/events").isEqualTo(HttpStatus.OK.value());
        return stream;
    }

    /** Stores a label; a body id other than the path id makes the backend refuse it with a 400. */
    private HttpStatus putLabel(String pathId, String bodyId) {
        var body = """
                {"id":"%s","createdAt":"2026-12-02T09:00:00.000Z","updatedAt":"2026-12-02T09:00:00.000Z",\
                "deleted":false,"name":"Support","billable":true}
                """.formatted(bodyId);
        var response = backend.put()
                .uri("/api/labels/{id}", pathId)
                .contentType(MediaType.APPLICATION_JSON)
                .body(body)
                .retrieve()
                .onStatus(status -> true, (request, resp) -> {})
                .toBodilessEntity();
        return HttpStatus.valueOf(response.getStatusCode().value());
    }

    private JsonNode changesSince(long since) {
        return backend.get().uri("/api/changes?since={since}", since).retrieve().body(JsonNode.class);
    }
}
