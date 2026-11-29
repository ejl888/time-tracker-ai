package nl.codeable.timetracker.expectedhours.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import nl.codeable.timetracker.expectedhours.domain.ExpectedHours;
import nl.codeable.timetracker.record.domain.RecordWriter;
import org.junit.jupiter.api.Test;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import tools.jackson.databind.json.JsonMapper;

/** The shape of expected hours: a wrong one is a 400 problem and is not stored. */
@WebMvcTest(ExpectedHoursController.class)
@Import(ExpectedHoursMapperImpl.class)
@MockitoBean(types = RecordWriter.class)
class ExpectedHoursControllerTest {

    private static final UUID ID = UUID.fromString("3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f");

    private final MockMvcTester mvc;
    private final JsonMapper json;
    private final RecordWriter recordWriter;

    ExpectedHoursControllerTest(MockMvcTester mvc, JsonMapper json, RecordWriter recordWriter) {
        this.mvc = mvc;
        this.json = json;
        this.recordWriter = recordWriter;
    }

    @Test
    void storesValidExpectedHours() {
        var result = put(ID, json.writeValueAsString(expectedHours()));

        assertThat(result).hasStatus(HttpStatus.NO_CONTENT);
        verify(recordWriter).store(eq(ID), eq(ExpectedHours.class), any());
    }

    @Test
    void rejectsExpectedHoursWithoutExpected() {
        var expectedHours = expectedHours();
        expectedHours.remove("expected");

        assertRejected(put(ID, json.writeValueAsString(expectedHours)));
    }

    @Test
    void rejectsAPeriodStartThatIsNotAnIsoDate() {
        var expectedHours = expectedHours();
        expectedHours.put("periodStart", "30-11-2026");

        assertRejected(put(ID, json.writeValueAsString(expectedHours)));
    }

    @Test
    void rejectsAFractionalExpected() {
        var expectedHours = expectedHours();
        expectedHours.put("expected", 90.5);

        assertRejected(put(ID, json.writeValueAsString(expectedHours)));
    }

    @Test
    void rejectsAPathIdThatDiffersFromTheBodyId() {
        assertRejected(put(UUID.randomUUID(), json.writeValueAsString(expectedHours())));
    }

    @Test
    void rejectsABodyThatIsNotJson() {
        assertRejected(put(ID, "expected: 2400"));
    }

    private MvcTestResult put(UUID pathId, String body) {
        return mvc.put()
                .uri("/api/expected-hours/{id}", pathId)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body)
                .exchange();
    }

    private void assertRejected(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST).hasContentType(MediaType.APPLICATION_PROBLEM_JSON);
        verify(recordWriter, never()).store(any(), any(), any());
    }

    private static Map<String, Object> expectedHours() {
        var expectedHours = new LinkedHashMap<String, Object>();
        expectedHours.put("id", ID.toString());
        expectedHours.put("createdAt", "2026-11-01T08:00:00.000Z");
        expectedHours.put("updatedAt", "2026-11-01T08:00:00.000Z");
        expectedHours.put("deleted", false);
        expectedHours.put("contractId", "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d");
        expectedHours.put("periodStart", "2026-11-01");
        expectedHours.put("expected", 2400);
        return expectedHours;
    }
}
