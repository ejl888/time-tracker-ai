package nl.codeable.timetracker.entry.api;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import java.time.ZoneId;
import java.util.Set;

/** Only IANA region names: {@code ZoneId.of} would also take offsets such as {@code +01:00}. */
class TimeZoneIdValidator implements ConstraintValidator<TimeZoneId, String> {

    /** {@code getAvailableZoneIds()} builds a new set of some 600 names on every call. */
    private static final Set<String> IANA_ZONES = Set.copyOf(ZoneId.getAvailableZoneIds());

    @Override
    public boolean isValid(String timeZone, ConstraintValidatorContext context) {
        return timeZone == null || IANA_ZONES.contains(timeZone);
    }
}
