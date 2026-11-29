package nl.codeable.timetracker.entry.domain;

import java.time.Instant;
import java.util.UUID;
import lombok.Getter;
import lombok.Setter;
import lombok.experimental.Accessors;
import nl.codeable.timetracker.record.domain.SyncedRecord;
import org.springframework.data.relational.core.mapping.Column;

/** A time entry (docs/data-model.md). */
@Getter
@Setter
@Accessors(chain = true)
public class Entry extends SyncedRecord {

    @Column("start_at")
    private Instant start;

    @Column("end_at")
    private Instant end;

    private String timeZone;
    private String description;
    private UUID labelId;
}
