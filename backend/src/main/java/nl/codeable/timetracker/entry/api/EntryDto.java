package nl.codeable.timetracker.entry.api;

import jakarta.validation.constraints.NotNull;
import java.time.Instant;
import java.util.UUID;
import nl.codeable.timetracker.record.api.SyncedRecordDto;

/** A time entry on the wire, as in docs/data-model.md. */
public record EntryDto(
        @NotNull UUID id,
        @NotNull Instant createdAt,
        @NotNull Instant updatedAt,
        @NotNull Boolean deleted,
        @NotNull Instant start,
        @NotNull Instant end,
        @NotNull @TimeZoneId String timeZone,
        @NotNull String description,
        @NotNull UUID labelId)
        implements SyncedRecordDto {}
