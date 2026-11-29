package nl.codeable.timetracker.sync.api;

import java.util.List;
import nl.codeable.timetracker.label.api.LabelDto;

/** One page of {@code GET /api/changes}. */
public record ChangesPage(
        List<LabelDto> labels,
        List<Object> entries,
        List<Object> contracts,
        List<Object> expectedHours,
        long sequence,
        boolean more) {}
