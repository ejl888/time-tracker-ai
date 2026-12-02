package nl.codeable.timetracker.record.domain;

import java.util.UUID;
import java.util.function.Consumer;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.BeanUtils;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.jdbc.core.JdbcAggregateOperations;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Stores a change to a record: the one place with the advisory lock, the sequence number and load-before-save. */
@Service
@RequiredArgsConstructor
public class RecordWriter {

    /** Any fixed key: all writes share one lock (decision 29). */
    private static final long WRITE_LOCK = 29;

    private final JdbcClient jdbc;
    private final JdbcAggregateOperations aggregates;
    private final ApplicationEventPublisher events;

    /**
     * Replaces the record with this id, or creates it, and gives it the next sequence number; the last change wins
     * (decision 21). Listeners hear of it through {@link RecordStored}.
     */
    @Transactional
    public <T extends SyncedRecord> void store(UUID id, Class<T> type, Consumer<T> change) {
        lockWrites();
        var sequence = nextSequence();
        var record = load(id, type);
        change.accept(record);
        record.setSequence(sequence);
        aggregates.save(record);
        events.publishEvent(new RecordStored(sequence));
    }

    /**
     * Sequence numbers are handed out before commit; one write at a time makes them commit in order, so a device
     * that saw number n never misses a lower one later.
     */
    private void lockWrites() {
        jdbc.sql("SELECT pg_advisory_xact_lock(?)").param(WRITE_LOCK).query().singleRow();
    }

    private long nextSequence() {
        return jdbc.sql("SELECT nextval('change_sequence')").query(Long.class).single();
    }

    private <T extends SyncedRecord> T load(UUID id, Class<T> type) {
        var existing = aggregates.findById(id, type);
        if (existing != null) {
            return existing;
        }
        var created = BeanUtils.instantiateClass(type);
        created.setId(id);
        return created;
    }
}
