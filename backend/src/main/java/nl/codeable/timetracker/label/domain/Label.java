package nl.codeable.timetracker.label.domain;

import lombok.Getter;
import lombok.Setter;
import lombok.experimental.Accessors;
import nl.codeable.timetracker.record.domain.SyncedRecord;

/** A label of time entries (docs/data-model.md). */
@Getter
@Setter
@Accessors(chain = true)
public class Label extends SyncedRecord {

    private String name;
    private boolean billable;
}
