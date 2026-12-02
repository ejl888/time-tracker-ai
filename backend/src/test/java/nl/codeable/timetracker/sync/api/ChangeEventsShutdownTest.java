package nl.codeable.timetracker.sync.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpClient;
import java.time.Duration;
import nl.codeable.timetracker.TestcontainersConfiguration;
import nl.codeable.timetracker.sync.EventStream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.test.annotation.DirtiesContext;

/**
 * A graceful shutdown waits for open requests; an event stream never ends by itself, so stopping the application must
 * end it.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT)
@DirtiesContext
class ChangeEventsShutdownTest {

    private final int serverPort;
    private final ChangeEvents changeEvents;
    private final HttpClient client = EventStream.newClient();

    ChangeEventsShutdownTest(@LocalServerPort int serverPort, ChangeEvents changeEvents) {
        this.serverPort = serverPort;
        this.changeEvents = changeEvents;
    }

    @AfterEach
    void closeClient() {
        client.shutdownNow();
    }

    @Test
    void endsOpenStreamsWhenStopped() throws Exception {
        try (var stream = EventStream.open(client, serverPort)) {
            assertThat(stream.status()).as("status of GET /api/events").isEqualTo(HttpStatus.OK.value());

            changeEvents.stop();

            assertThat(stream.awaitEnd(Duration.ofSeconds(5)))
                    .as("end of the stream")
                    .isTrue();
        }
    }

    /** A stream opened while shutting down would keep the graceful shutdown waiting, so it ends right away too. */
    @Test
    void endsAStreamOpenedAfterStopping() throws Exception {
        changeEvents.stop();

        try (var stream = EventStream.open(client, serverPort)) {
            assertThat(stream.status())
                    .as("status of GET /api/events")
                    .isIn(HttpStatus.OK.value(), HttpStatus.SERVICE_UNAVAILABLE.value());
            assertThat(stream.awaitEnd(Duration.ofSeconds(5)))
                    .as("end of the stream")
                    .isTrue();
        }
    }
}
