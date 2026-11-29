package nl.codeable.timetracker.record.api;

import org.springframework.boot.jackson.JacksonComponent;
import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.deser.std.StdDeserializer;

/**
 * Reads text only from a JSON string, so {@code 123} is not a name; Jackson's default turns numbers and booleans into
 * text. The other direction, text into numbers or booleans, is refused by
 * {@code spring.jackson.mapper.allow-coercion-of-scalars: false} in application.yaml.
 */
@JacksonComponent
class StrictStringDeserializer extends StdDeserializer<String> {

    StrictStringDeserializer() {
        super(String.class);
    }

    @Override
    public String deserialize(JsonParser parser, DeserializationContext context) {
        if (!parser.hasToken(JsonToken.VALUE_STRING)) {
            return (String) context.handleUnexpectedToken(String.class, parser);
        }
        return parser.getString();
    }
}
