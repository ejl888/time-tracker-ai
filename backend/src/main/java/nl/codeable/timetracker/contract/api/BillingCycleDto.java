package nl.codeable.timetracker.contract.api;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * A billing cycle on the wire, with the values of docs/data-model.md. The constants match {@code BillingCycle} by name,
 * so MapStruct maps them; a constant on either side without a counterpart fails the build.
 */
public enum BillingCycleDto {
    @JsonProperty("week")
    WEEK,
    @JsonProperty("month")
    MONTH
}
