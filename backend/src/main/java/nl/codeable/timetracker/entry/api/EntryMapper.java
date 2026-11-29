package nl.codeable.timetracker.entry.api;

import nl.codeable.timetracker.entry.domain.Entry;
import org.mapstruct.Mapper;
import org.mapstruct.Mapping;
import org.mapstruct.MappingTarget;
import org.mapstruct.ReportingPolicy;

@Mapper(componentModel = "spring", unmappedTargetPolicy = ReportingPolicy.ERROR)
public interface EntryMapper {

    EntryDto toDto(Entry entry);

    /** The id comes from the path (RecordWriter sets it) and the sequence from the server. */
    @Mapping(target = "id", ignore = true)
    @Mapping(target = "sequence", ignore = true)
    void update(EntryDto dto, @MappingTarget Entry entry);
}
