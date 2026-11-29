package nl.codeable.timetracker.expectedhours.domain;

import java.time.LocalDate;
import java.util.UUID;
import lombok.Getter;
import lombok.Setter;
import lombok.experimental.Accessors;
import nl.codeable.timetracker.record.domain.SyncedRecord;

/** The billable minutes expected of a contract in one billing period (docs/data-model.md). */
@Getter
@Setter
@Accessors(chain = true)
public class ExpectedHours extends SyncedRecord {

    private UUID contractId;
    private LocalDate periodStart;
    private int expected;
}
