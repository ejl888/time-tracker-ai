package nl.codeable.timetracker.contract.api;

import jakarta.validation.constraints.NotNull;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;
import nl.codeable.timetracker.record.api.SyncedRecordDto;

/** A contract on the wire, as in docs/data-model.md; {@code endDate} is {@code null} while it is ongoing. */
public record ContractDto(
        @NotNull UUID id,
        @NotNull Instant createdAt,
        @NotNull Instant updatedAt,
        @NotNull Boolean deleted,
        @NotNull LocalDate startDate,
        LocalDate endDate,
        @NotNull BillingCycleDto billingCycle,
        @NotNull Integer billableLimit,
        @NotNull Integer startingBalance)
        implements SyncedRecordDto {}
