package nl.codeable.timetracker.record.api;

import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.format.ResolverStyle;
import org.springframework.boot.jackson.JacksonComponent;
import tools.jackson.core.JsonGenerator;
import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.SerializationContext;
import tools.jackson.databind.deser.std.StdDeserializer;
import tools.jackson.databind.ser.std.StdSerializer;

/**
 * Instants on the wire in the one form of the data model, UTC with milliseconds ({@code 2026-11-18T08:00:00.000Z}), so
 * a record comes back exactly as sent. Jackson's default writes no {@code .000} and reads any ISO form or a number.
 */
@JacksonComponent
class InstantJson {

    private static final DateTimeFormatter MILLISECONDS = DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm:ss.SSS'Z'")
            .withZone(ZoneOffset.UTC)
            .withResolverStyle(ResolverStyle.STRICT);

    static class Serializer extends StdSerializer<Instant> {

        Serializer() {
            super(Instant.class);
        }

        @Override
        public void serialize(Instant instant, JsonGenerator generator, SerializationContext context) {
            generator.writeString(MILLISECONDS.format(instant));
        }
    }

    /** Anything else, such as no fraction, microseconds, an offset or a number, is a 400 problem. */
    static class Deserializer extends StdDeserializer<Instant> {

        Deserializer() {
            super(Instant.class);
        }

        @Override
        public Instant deserialize(JsonParser parser, DeserializationContext context) {
            if (!parser.hasToken(JsonToken.VALUE_STRING)) {
                return (Instant) context.handleUnexpectedToken(Instant.class, parser);
            }
            var text = parser.getString();
            try {
                return MILLISECONDS.parse(text, Instant::from);
            } catch (DateTimeParseException e) {
                throw context.weirdStringException(text, Instant.class, "expected uuuu-MM-ddTHH:mm:ss.SSSZ in UTC");
            }
        }
    }
}
