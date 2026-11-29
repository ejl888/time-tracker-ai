package nl.codeable.timetracker;

import org.springframework.boot.SpringApplication;

/** Runs the backend locally against a PostgreSQL container: {@code ./mvnw spring-boot:test-run}. */
public class TestTimetrackerApplication {

    public static void main(String[] args) {
        SpringApplication.from(TimetrackerApplication::main)
                .with(TestcontainersConfiguration.class)
                .run(args);
    }
}
