package nl.codeable.timetracker.expectedhours.api;

import nl.codeable.timetracker.expectedhours.domain.ExpectedHours;
import org.mapstruct.Mapper;
import org.mapstruct.Mapping;
import org.mapstruct.MappingTarget;
import org.mapstruct.ReportingPolicy;

@Mapper(componentModel = "spring", unmappedTargetPolicy = ReportingPolicy.ERROR)
public interface ExpectedHoursMapper {

    ExpectedHoursDto toDto(ExpectedHours expectedHours);

    /** The id comes from the path (RecordWriter sets it) and the sequence from the server. */
    @Mapping(target = "id", ignore = true)
    @Mapping(target = "sequence", ignore = true)
    void update(ExpectedHoursDto dto, @MappingTarget ExpectedHours expectedHours);
}
