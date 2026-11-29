package nl.codeable.timetracker.entry.api;

import jakarta.validation.Valid;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import nl.codeable.timetracker.entry.domain.Entry;
import nl.codeable.timetracker.record.domain.RecordWriter;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/entries")
@RequiredArgsConstructor
class EntryController {

    private final RecordWriter recordWriter;
    private final EntryMapper mapper;

    /** Stores the entry as sent; it replaces whatever the backend has for this id. */
    @PutMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void store(@PathVariable UUID id, @Valid @RequestBody EntryDto dto) {
        dto.requireIdOf(id);
        recordWriter.store(id, Entry.class, entry -> mapper.update(dto, entry));
    }
}
