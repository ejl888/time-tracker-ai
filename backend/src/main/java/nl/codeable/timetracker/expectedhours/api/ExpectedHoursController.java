package nl.codeable.timetracker.expectedhours.api;

import jakarta.validation.Valid;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import nl.codeable.timetracker.expectedhours.domain.ExpectedHours;
import nl.codeable.timetracker.record.domain.RecordWriter;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/expected-hours")
@RequiredArgsConstructor
class ExpectedHoursController {

    private final RecordWriter recordWriter;
    private final ExpectedHoursMapper mapper;

    /** Stores the expected hours as sent; they replace whatever the backend has for this id. */
    @PutMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void store(@PathVariable UUID id, @Valid @RequestBody ExpectedHoursDto dto) {
        dto.requireIdOf(id);
        recordWriter.store(id, ExpectedHours.class, expectedHours -> mapper.update(dto, expectedHours));
    }
}
