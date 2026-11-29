package nl.codeable.timetracker;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.test.web.server.LocalManagementPort;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.client.RestClient;

@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT, properties = "management.server.port=0")
class TimetrackerApplicationTests {

    private final JdbcClient jdbc;
    private final int serverPort;
    private final int managementPort;

    TimetrackerApplicationTests(
            JdbcClient jdbc, @LocalServerPort int serverPort, @LocalManagementPort int managementPort) {
        this.jdbc = jdbc;
        this.serverPort = serverPort;
        this.managementPort = managementPort;
    }

    @Test
    void migratesTheDatabase() {
        var first =
                jdbc.sql("SELECT nextval('change_sequence')").query(Long.class).single();
        var second =
                jdbc.sql("SELECT nextval('change_sequence')").query(Long.class).single();

        assertThat(second).isGreaterThan(first);
    }

    @Test
    void reportsHealthOnTheManagementPort() {
        var health = RestClient.create("http://localhost:" + managementPort)
                .get()
                .uri("/actuator/health")
                .retrieve()
                .body(String.class);

        assertThat(health).contains("\"status\":\"UP\"");
    }

    @Test
    void keepsActuatorOffTheApiPort() {
        var response = RestClient.create("http://localhost:" + serverPort)
                .get()
                .uri("/actuator/health")
                .retrieve()
                .onStatus(status -> true, (request, resp) -> {})
                .toEntity(String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(response.getHeaders().getContentType()).hasToString("application/problem+json");
    }
}
