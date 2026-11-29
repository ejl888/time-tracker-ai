package nl.codeable.timetracker.sync.api;

import nl.codeable.timetracker.label.api.LabelMapper;
import nl.codeable.timetracker.sync.domain.Changes;
import org.mapstruct.Mapper;
import org.mapstruct.Mapping;
import org.mapstruct.ReportingPolicy;

/** Maps each record type with its feature's mapper. */
@Mapper(componentModel = "spring", unmappedTargetPolicy = ReportingPolicy.ERROR, uses = LabelMapper.class)
interface ChangesPageMapper {

    // Entries, contracts and expected hours are not synced yet; until then their lists stay empty.
    @Mapping(target = "entries", expression = "java(java.util.List.of())")
    @Mapping(target = "contracts", expression = "java(java.util.List.of())")
    @Mapping(target = "expectedHours", expression = "java(java.util.List.of())")
    ChangesPage toPage(Changes changes);
}
