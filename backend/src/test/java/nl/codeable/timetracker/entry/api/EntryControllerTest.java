package nl.codeable.timetracker.entry.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import nl.codeable.timetracker.entry.domain.Entry;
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

/** The shape of a time entry: a wrong one is a 400 problem and is not stored. */
@WebMvcTest(EntryController.class)
@Import(EntryMapperImpl.class)
@MockitoBean(types = RecordWriter.class)
class EntryControllerTest {

    private static final UUID ID = UUID.fromString("0b6f2c1e-3a4d-4e5f-8a9b-0c1d2e3f4a5b");

    private final MockMvcTester mvc;
    private final JsonMapper json;
    private final RecordWriter recordWriter;

    EntryControllerTest(MockMvcTester mvc, JsonMapper json, RecordWriter recordWriter) {
        this.mvc = mvc;
        this.json = json;
        this.recordWriter = recordWriter;
    }

    @Test
    void storesAValidEntry() {
        var result = put(ID, json.writeValueAsString(entry()));

        assertThat(result).hasStatus(HttpStatus.NO_CONTENT);
        verify(recordWriter).store(eq(ID), eq(Entry.class), any());
    }

    @Test
    void rejectsAnEntryWithoutTimeZone() {
        var entry = entry();
        entry.remove("timeZone");

        assertRejected(put(ID, json.writeValueAsString(entry)));
    }

    @Test
    void rejectsATimeZoneThatIsNotAnIanaZone() {
        var entry = entry();
        entry.put("timeZone", "Mars/Olympus");

        assertRejected(put(ID, json.writeValueAsString(entry)));
    }

    @Test
    void rejectsAnOffsetInsteadOfAnIanaZone() {
        var entry = entry();
        entry.put("timeZone", "+01:00");

        assertRejected(put(ID, json.writeValueAsString(entry)));
    }

    @Test
    void rejectsAStartThatIsNotAnInstant() {
        var entry = entry();
        entry.put("start", "30-11-2026 09:00");

        assertRejected(put(ID, json.writeValueAsString(entry)));
    }

    @Test
    void acceptsAStartInUtcWithMilliseconds() {
        var entry = entry();
        entry.put("start", "2026-11-30T08:00:00.000Z");

        var result = put(ID, json.writeValueAsString(entry));

        assertThat(result).hasStatus(HttpStatus.NO_CONTENT);
        verify(recordWriter).store(eq(ID), eq(Entry.class), any());
    }

    @ParameterizedTest
    @ValueSource(strings = {"2026-11-30T08:00:00Z", "2026-11-30T08:00:00.000123Z", "2026-11-30T09:00:00.000+01:00"})
    void rejectsAStartNotInTheDataModelFormat(String start) {
        var entry = entry();
        entry.put("start", start);

        assertRejected(put(ID, json.writeValueAsString(entry)));
    }

    @Test
    void rejectsAStartGivenAsANumber() {
        var entry = entry();
        entry.put("start", 1796025600000L);

        assertRejected(put(ID, json.writeValueAsString(entry)));
    }

    @Test
    void rejectsADescriptionGivenAsANumber() {
        var entry = entry();
        entry.put("description", 123);

        assertRejected(put(ID, json.writeValueAsString(entry)));
    }

    @Test
    void rejectsAMisspeltFieldNextToTheRightOne() {
        var entry = entry();
        entry.put("labelID", entry.get("labelId"));

        assertRejected(put(ID, json.writeValueAsString(entry)));
    }

    @Test
    void rejectsAPathIdThatDiffersFromTheBodyId() {
        assertRejected(put(UUID.randomUUID(), json.writeValueAsString(entry())));
    }

    @Test
    void rejectsABodyThatIsNotJson() {
        assertRejected(put(ID, "{\"id\":"));
    }

    private MvcTestResult put(UUID pathId, String body) {
        return mvc.put()
                .uri("/api/entries/{id}", pathId)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body)
                .exchange();
    }

    private void assertRejected(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST).hasContentType(MediaType.APPLICATION_PROBLEM_JSON);
        verify(recordWriter, never()).store(any(), any(), any());
    }

    private static Map<String, Object> entry() {
        var entry = new LinkedHashMap<String, Object>();
        entry.put("id", ID.toString());
        entry.put("createdAt", "2026-11-30T08:00:00.000Z");
        entry.put("updatedAt", "2026-11-30T08:00:00.000Z");
        entry.put("deleted", false);
        entry.put("start", "2026-11-30T08:00:00.000Z");
        entry.put("end", "2026-11-30T09:30:00.000Z");
        entry.put("timeZone", "Europe/Amsterdam");
        entry.put("description", "Stand-up");
        entry.put("labelId", "5f0c6a4e-7d1b-4c2a-9e3f-1a2b3c4d5e6f");
        return entry;
    }
}
