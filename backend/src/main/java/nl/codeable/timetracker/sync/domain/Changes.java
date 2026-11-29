package nl.codeable.timetracker.sync.domain;

import java.util.List;
import nl.codeable.timetracker.contract.domain.Contract;
import nl.codeable.timetracker.entry.domain.Entry;
import nl.codeable.timetracker.expectedhours.domain.ExpectedHours;
import nl.codeable.timetracker.label.domain.Label;

/**
 * The records changed after a sequence number, each in its latest state.
 *
 * @param sequence the highest sequence number in these changes, or the one asked for when there are none
 * @param more whether more changes follow after {@code sequence}
 */
public record Changes(
        List<Label> labels,
        List<Entry> entries,
        List<Contract> contracts,
        List<ExpectedHours> expectedHours,
        long sequence,
        boolean more) {}
