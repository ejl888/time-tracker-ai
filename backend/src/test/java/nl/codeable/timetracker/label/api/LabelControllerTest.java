package nl.codeable.timetracker.label.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import nl.codeable.timetracker.label.domain.Label;
import nl.codeable.timetracker.record.domain.RecordWriter;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import tools.jackson.databind.json.JsonMapper;

/** The shape of a label: a wrong one is a 400 problem and is not stored. */
@WebMvcTest(LabelController.class)
@Import(LabelMapperImpl.class)
@MockitoBean(types = RecordWriter.class)
class LabelControllerTest {

    private static final UUID ID = UUID.fromString("5f0c6a4e-7d1b-4c2a-9e3f-1a2b3c4d5e6f");

    private final MockMvcTester mvc;
    private final JsonMapper json;
    private final RecordWriter recordWriter;

    LabelControllerTest(MockMvcTester mvc, JsonMapper json, RecordWriter recordWriter) {
        this.mvc = mvc;
        this.json = json;
        this.recordWriter = recordWriter;
    }

    @Test
    void storesAValidLabel() {
        var result = put(ID, json.writeValueAsString(label()));

        assertThat(result).hasStatus(HttpStatus.NO_CONTENT);
        verify(recordWriter).store(eq(ID), eq(Label.class), any());
    }

    @Test
    void rejectsALabelWithoutName() {
        var label = label();
        label.remove("name");

        assertRejected(put(ID, json.writeValueAsString(label)));
    }

    @Test
    void rejectsALabelWithANullName() {
        var label = label();
        label.put("name", null);

        assertRejected(put(ID, json.writeValueAsString(label)));
    }

    @Test
    void rejectsABillableThatIsNotABoolean() {
        var label = label();
        label.put("billable", "yes");

        assertRejected(put(ID, json.writeValueAsString(label)));
    }

    @Test
    void acceptsAnInstantInUtcWithMilliseconds() {
        var label = label();
        label.put("createdAt", "2026-11-30T08:00:00.000Z");

        var result = put(ID, json.writeValueAsString(label));

        assertThat(result).hasStatus(HttpStatus.NO_CONTENT);
        verify(recordWriter).store(eq(ID), eq(Label.class), any());
    }

    @ParameterizedTest
    @ValueSource(strings = {"2026-11-30T08:00:00Z", "2026-11-30T08:00:00.000123Z", "2026-11-30T09:00:00.000+01:00"})
    void rejectsACreatedAtNotInTheDataModelFormat(String createdAt) {
        var label = label();
        label.put("createdAt", createdAt);

        assertRejected(put(ID, json.writeValueAsString(label)));
    }

    @Test
    void rejectsACreatedAtGivenAsANumber() {
        var label = label();
        label.put("createdAt", 1796025600000L);

        assertRejected(put(ID, json.writeValueAsString(label)));
    }

    @Test
    void rejectsABillableGivenAsAString() {
        var label = label();
        label.put("billable", "true");

        assertRejected(put(ID, json.writeValueAsString(label)));
    }

    @Test
    void rejectsANameGivenAsANumber() {
        var label = label();
        label.put("name", 123);

        assertRejected(put(ID, json.writeValueAsString(label)));
    }

    @Test
    void rejectsAnUnknownField() {
        var label = label();
        label.put("sequence", 7);

        assertRejected(put(ID, json.writeValueAsString(label)));
    }

    @Test
    void rejectsAPathIdThatDiffersFromTheBodyId() {
        assertRejected(put(UUID.randomUUID(), json.writeValueAsString(label())));
    }

    @Test
    void rejectsABodyThatIsNotJson() {
        assertRejected(put(ID, "name=Support"));
    }

    private MvcTestResult put(UUID pathId, String body) {
        return mvc.put()
                .uri("/api/labels/{id}", pathId)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body)
                .exchange();
    }

    private void assertRejected(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST).hasContentType(MediaType.APPLICATION_PROBLEM_JSON);
        verify(recordWriter, never()).store(any(), any(), any());
    }

    private static Map<String, Object> label() {
        var label = new LinkedHashMap<String, Object>();
        label.put("id", ID.toString());
        label.put("createdAt", "2026-11-29T09:00:00.000Z");
        label.put("updatedAt", "2026-11-29T09:30:00.000Z");
        label.put("deleted", false);
        label.put("name", "Support");
        label.put("billable", true);
        return label;
    }
}
