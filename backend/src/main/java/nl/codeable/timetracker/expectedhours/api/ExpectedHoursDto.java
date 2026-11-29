package nl.codeable.timetracker.expectedhours.api;

import jakarta.validation.constraints.NotNull;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

/** Expected hours on the wire, as in docs/data-model.md. */
public record ExpectedHoursDto(
        @NotNull UUID id,
        @NotNull Instant createdAt,
        @NotNull Instant updatedAt,
        @NotNull Boolean deleted,
        @NotNull UUID contractId,
        @NotNull LocalDate periodStart,
        @NotNull Integer expected) {}
