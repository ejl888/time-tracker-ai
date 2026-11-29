package nl.codeable.timetracker.label.api;

import nl.codeable.timetracker.label.domain.Label;
import org.mapstruct.Mapper;
import org.mapstruct.Mapping;
import org.mapstruct.MappingTarget;
import org.mapstruct.ReportingPolicy;

@Mapper(componentModel = "spring", unmappedTargetPolicy = ReportingPolicy.ERROR)
public interface LabelMapper {

    LabelDto toDto(Label label);

    /** The id comes from the path (RecordWriter sets it) and the sequence from the server. */
    @Mapping(target = "id", ignore = true)
    @Mapping(target = "sequence", ignore = true)
    void update(LabelDto dto, @MappingTarget Label label);
}
