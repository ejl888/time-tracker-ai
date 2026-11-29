package nl.codeable.timetracker.sync.api;

import java.util.List;
import nl.codeable.timetracker.contract.api.ContractDto;
import nl.codeable.timetracker.entry.api.EntryDto;
import nl.codeable.timetracker.expectedhours.api.ExpectedHoursDto;
import nl.codeable.timetracker.label.api.LabelDto;

/** One page of {@code GET /api/changes}. */
public record ChangesPage(
        List<LabelDto> labels,
        List<EntryDto> entries,
        List<ContractDto> contracts,
        List<ExpectedHoursDto> expectedHours,
        long sequence,
        boolean more) {}
