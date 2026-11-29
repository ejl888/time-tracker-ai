package nl.codeable.timetracker.sync.api;

import nl.codeable.timetracker.contract.api.ContractMapper;
import nl.codeable.timetracker.entry.api.EntryMapper;
import nl.codeable.timetracker.expectedhours.api.ExpectedHoursMapper;
import nl.codeable.timetracker.label.api.LabelMapper;
import nl.codeable.timetracker.sync.domain.Changes;
import org.mapstruct.Mapper;
import org.mapstruct.ReportingPolicy;

/** Maps each record type with its feature's mapper. */
@Mapper(
        componentModel = "spring",
        unmappedTargetPolicy = ReportingPolicy.ERROR,
        uses = {LabelMapper.class, EntryMapper.class, ContractMapper.class, ExpectedHoursMapper.class})
interface ChangesPageMapper {

    ChangesPage toPage(Changes changes);
}
