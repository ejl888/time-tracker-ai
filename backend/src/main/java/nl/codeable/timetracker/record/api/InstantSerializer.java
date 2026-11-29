package nl.codeable.timetracker.record.api;

import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import org.springframework.boot.jackson.JacksonComponent;
import tools.jackson.core.JsonGenerator;
import tools.jackson.databind.SerializationContext;
import tools.jackson.databind.ser.std.StdSerializer;

/**
 * Writes instants as the data model says, always with milliseconds ({@code 2026-11-18T08:00:00.000Z}); Jackson's
 * default drops {@code .000}, so a record would not come back exactly as sent.
 */
@JacksonComponent
class InstantSerializer extends StdSerializer<Instant> {

    private static final DateTimeFormatter MILLISECONDS =
            DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC);

    InstantSerializer() {
        super(Instant.class);
    }

    @Override
    public void serialize(Instant instant, JsonGenerator generator, SerializationContext context) {
        generator.writeString(MILLISECONDS.format(instant));
    }
}
