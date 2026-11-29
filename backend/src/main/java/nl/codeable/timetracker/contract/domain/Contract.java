package nl.codeable.timetracker.contract.domain;

import java.time.LocalDate;
import lombok.Getter;
import lombok.Setter;
import lombok.experimental.Accessors;
import nl.codeable.timetracker.record.domain.SyncedRecord;

/** A contract (docs/data-model.md); minutes are whole minutes. */
@Getter
@Setter
@Accessors(chain = true)
public class Contract extends SyncedRecord {

    private LocalDate startDate;

    /** The last day of the contract; {@code null} while it is ongoing. */
    private LocalDate endDate;

    private BillingCycle billingCycle;
    private int billableLimit;
    private int startingBalance;
}
