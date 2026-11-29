package nl.codeable.timetracker.label.api;

import jakarta.validation.constraints.NotNull;
import java.time.Instant;
import java.util.UUID;

/** A label on the wire, as in docs/data-model.md. */
public record LabelDto(
        @NotNull UUID id,
        @NotNull Instant createdAt,
        @NotNull Instant updatedAt,
        @NotNull Boolean deleted,
        @NotNull String name,
        @NotNull Boolean billable) {}
