package nl.codeable.timetracker.sync;

import io.cucumber.java.Before;
import org.springframework.jdbc.core.simple.JdbcClient;

/** Every scenario starts with an empty backend. */
public class DatabaseHooks {

    private final JdbcClient jdbc;

    public DatabaseHooks(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Before
    public void emptyTheTables() {
        jdbc.sql("DELETE FROM label").update();
    }
}
