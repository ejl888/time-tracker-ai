package nl.codeable.timetracker.contract.api;

import jakarta.validation.Valid;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import nl.codeable.timetracker.contract.domain.Contract;
import nl.codeable.timetracker.record.domain.RecordWriter;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/contracts")
@RequiredArgsConstructor
class ContractController {

    private final RecordWriter recordWriter;
    private final ContractMapper mapper;

    /** Stores the contract as sent; it replaces whatever the backend has for this id. */
    @PutMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void store(@PathVariable UUID id, @Valid @RequestBody ContractDto dto) {
        dto.requireIdOf(id);
        recordWriter.store(id, Contract.class, contract -> mapper.update(dto, contract));
    }
}
