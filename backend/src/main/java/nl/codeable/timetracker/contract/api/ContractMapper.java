package nl.codeable.timetracker.contract.api;

import nl.codeable.timetracker.contract.domain.Contract;
import org.mapstruct.Mapper;
import org.mapstruct.Mapping;
import org.mapstruct.MappingTarget;
import org.mapstruct.ReportingPolicy;

@Mapper(componentModel = "spring", unmappedTargetPolicy = ReportingPolicy.ERROR)
public interface ContractMapper {

    ContractDto toDto(Contract contract);

    /** The id comes from the path (RecordWriter sets it) and the sequence from the server. */
    @Mapping(target = "id", ignore = true)
    @Mapping(target = "sequence", ignore = true)
    void update(ContractDto dto, @MappingTarget Contract contract);
}
