package nl.codeable.timetracker.record.domain;

import java.time.Instant;
import java.util.UUID;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.Setter;
import lombok.experimental.Accessors;
import org.springframework.data.annotation.Id;
import org.springframework.data.annotation.Transient;
import org.springframework.data.domain.Persistable;

/**
 * The fields every record has (docs/data-model.md). The id, {@code createdAt} and {@code updatedAt} come from the
 * device; the server only sets the sequence number (decision 29).
 */
@Getter
@Setter
@Accessors(chain = true)
public abstract class SyncedRecord implements Persistable<UUID> {

    @Id
    private UUID id;

    private Instant createdAt;
    private Instant updatedAt;
    private boolean deleted;
    private long sequence;

    /** The id is known before the first save, so Spring Data can't tell a new record by it; this flag can. */
    @Transient
    @Getter(AccessLevel.NONE)
    @Setter(AccessLevel.NONE)
    private boolean persisted;

    @Override
    public boolean isNew() {
        return !persisted;
    }

    void markPersisted() {
        persisted = true;
    }
}
