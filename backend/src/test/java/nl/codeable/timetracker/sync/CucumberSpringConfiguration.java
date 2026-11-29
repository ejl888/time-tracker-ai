package nl.codeable.timetracker.sync;

import io.cucumber.spring.CucumberContextConfiguration;
import io.cucumber.spring.ScenarioScope;
import nl.codeable.timetracker.TestcontainersConfiguration;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;

/** The specs run against the real backend on a random port, with PostgreSQL in a container. */
@CucumberContextConfiguration
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT)
@Import({TestcontainersConfiguration.class, CucumberSpringConfiguration.Scenario.class})
public class CucumberSpringConfiguration {

    @TestConfiguration(proxyBeanMethods = false)
    static class Scenario {

        /** New devices for every scenario. */
        @Bean
        @ScenarioScope
        Devices devices(@LocalServerPort int serverPort) {
            return new Devices("http://localhost:" + serverPort);
        }
    }
}
