package nl.codeable.timetracker.record.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;
import nl.codeable.timetracker.TestcontainersConfiguration;
import nl.codeable.timetracker.label.domain.Label;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;

/**
 * Every write first takes the advisory lock of decision 29, so writes run one at a time and sequence numbers commit in
 * order: while another transaction holds the lock, a write waits for it.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class RecordWriterLockTest {

    /** The key {@link RecordWriter} locks on. */
    private static final long WRITE_LOCK = 29;

    /** How long a write must keep waiting while the lock is held. */
    private static final Duration STILL_WAITING = Duration.ofMillis(500);

    /** Generous, so a slow CI machine never fails the test; a passing run never waits this long. */
    private static final Duration TIMEOUT = Duration.ofSeconds(30);

    private final RecordWriter writer;
    private final DataSource dataSource;
    private final JdbcClient jdbc;

    private ExecutorService executor;

    RecordWriterLockTest(RecordWriter writer, DataSource dataSource, JdbcClient jdbc) {
        this.writer = writer;
        this.dataSource = dataSource;
        this.jdbc = jdbc;
    }

    @BeforeEach
    void emptyTheLabels() {
        jdbc.sql("DELETE FROM label").update();
        executor = Executors.newSingleThreadExecutor();
    }

    @AfterEach
    void stopTheWriter() throws InterruptedException {
        executor.shutdownNow();
        executor.awaitTermination(TIMEOUT.toMillis(), TimeUnit.MILLISECONDS);
    }

    @Test
    void waitsForTheWriteLockBeforeWriting() throws Exception {
        var id = UUID.randomUUID();
        Future<?> write;

        try (var holder = dataSource.getConnection()) {
            try {
                holder.setAutoCommit(false);
                lock(holder);

                write = executor.submit(() -> writer.store(
                        id,
                        Label.class,
                        label -> label.setName("Support")
                                .setBillable(true)
                                .setCreatedAt(Instant.parse("2026-11-29T09:00:00Z"))
                                .setUpdatedAt(Instant.parse("2026-11-29T09:00:00Z"))));

                awaitWaitingForTheLockOrDone(write);
                assertThat(write)
                        .as("write while another transaction holds the lock")
                        .isNotDone();
                assertThat(waitingForTheLock())
                        .as("transactions waiting for lock %d", WRITE_LOCK)
                        .isEqualTo(1);

                Thread.sleep(STILL_WAITING.toMillis());
                assertThat(write)
                        .as("write %d ms later, the lock still held", STILL_WAITING.toMillis())
                        .isNotDone();
                assertThat(labelCount(id))
                        .as("labels stored while the lock is held")
                        .isZero();
            } finally {
                holder.rollback();
            }
        }

        write.get(TIMEOUT.toMillis(), TimeUnit.MILLISECONDS);
        assertThat(jdbc.sql("SELECT name FROM label WHERE id = ?")
                        .param(id)
                        .query(String.class)
                        .single())
                .isEqualTo("Support");
    }

    private static void lock(Connection connection) throws Exception {
        try (var statement = connection.prepareStatement("SELECT pg_advisory_xact_lock(?)")) {
            statement.setLong(1, WRITE_LOCK);
            statement.execute();
        }
    }

    /**
     * Polls until the write waits for the advisory lock or has finished (which it should not), so the test neither
     * depends on how fast the write starts nor hangs.
     */
    private void awaitWaitingForTheLockOrDone(Future<?> write) throws InterruptedException {
        var deadline = Instant.now().plus(TIMEOUT);
        while (!write.isDone() && waitingForTheLock() == 0 && Instant.now().isBefore(deadline)) {
            Thread.sleep(20);
        }
    }

    /** A bigint advisory key shows in pg_locks as classid (high 32 bits) and objid (low 32 bits), objsubid 1. */
    private int waitingForTheLock() {
        return jdbc.sql("""
                        SELECT count(*) FROM pg_locks
                        WHERE locktype = 'advisory' AND classid::bigint = 0 AND objid::bigint = ? AND objsubid = 1 AND NOT granted
                        """).param(WRITE_LOCK).query(Integer.class).single();
    }

    private int labelCount(UUID id) {
        return jdbc.sql("SELECT count(*) FROM label WHERE id = ?")
                .param(id)
                .query(Integer.class)
                .single();
    }
}
