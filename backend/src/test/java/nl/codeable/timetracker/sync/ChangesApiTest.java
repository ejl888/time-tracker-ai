package nl.codeable.timetracker.sync;

import static org.assertj.core.api.Assertions.assertThat;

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
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;

@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT)
class ChangesApiTest {

    private final RestClient backend;
    private final JdbcClient jdbc;

    ChangesApiTest(@LocalServerPort int serverPort, JdbcClient jdbc) {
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

    @Test
    void returnsInstantsExactlyAsSentWithMilliseconds() {
        var id = UUID.randomUUID().toString();

        var status = putLabel(id, "2026-11-29T09:00:00.000Z", "2026-11-29T09:30:00.120Z", "Support");

        assertThat(status).isEqualTo(HttpStatus.NO_CONTENT);
        var label = labelFrom(changesSince(0), id);
        assertThat(label.get("createdAt").asString()).isEqualTo("2026-11-29T09:00:00.000Z");
        assertThat(label.get("updatedAt").asString()).isEqualTo("2026-11-29T09:30:00.120Z");
    }

    @Test
    void givesEveryChangeAHigherSequenceNumber() {
        var id = UUID.randomUUID().toString();

        putLabel(id, "2026-11-29T09:00:00.000Z", "2026-11-29T09:00:00.000Z", "Support");
        var first = changesSince(0).get("sequence").asLong();
        putLabel(id, "2026-11-29T09:00:00.000Z", "2026-11-29T10:00:00.000Z", "Helpdesk");
        var second = changesSince(first);

        assertThat(second.get("sequence").asLong()).isGreaterThan(first);
        assertThat(labelFrom(second, id).get("name").asString()).isEqualTo("Helpdesk");
    }

    private HttpStatus putLabel(String id, String createdAt, String updatedAt, String name) {
        var body = """
                {"id":"%s","createdAt":"%s","updatedAt":"%s","deleted":false,"name":"%s","billable":true}
                """.formatted(id, createdAt, updatedAt, name);
        var response = backend.put()
                .uri("/api/labels/{id}", id)
                .contentType(MediaType.APPLICATION_JSON)
                .body(body)
                .retrieve()
                .toBodilessEntity();
        return HttpStatus.valueOf(response.getStatusCode().value());
    }

    private JsonNode changesSince(long since) {
        return backend.get().uri("/api/changes?since={since}", since).retrieve().body(JsonNode.class);
    }

    private static JsonNode labelFrom(JsonNode page, String id) {
        assertThat(page.get("labels")).as("labels in %s", page).isNotNull();
        for (var label : page.get("labels")) {
            if (label.get("id").asString().equals(id)) {
                return label;
            }
        }
        throw new AssertionError("No label " + id + " in " + page);
    }
}
