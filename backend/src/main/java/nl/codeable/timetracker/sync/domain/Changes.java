package nl.codeable.timetracker.sync.domain;

import java.util.List;
import nl.codeable.timetracker.label.domain.Label;

/**
 * The records changed after a sequence number, each in its latest state.
 *
 * @param sequence the highest sequence number in these changes, or the one asked for when there are none
 * @param more whether more changes follow after {@code sequence}
 */
public record Changes(List<Label> labels, long sequence, boolean more) {}
