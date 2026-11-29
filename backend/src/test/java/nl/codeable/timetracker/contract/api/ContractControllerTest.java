package nl.codeable.timetracker.contract.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import nl.codeable.timetracker.contract.domain.Contract;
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

/** The shape of a contract: a wrong one is a 400 problem and is not stored. */
@WebMvcTest(ContractController.class)
@Import(ContractMapperImpl.class)
@MockitoBean(types = RecordWriter.class)
class ContractControllerTest {

    private static final UUID ID = UUID.fromString("9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d");

    private final MockMvcTester mvc;
    private final JsonMapper json;
    private final RecordWriter recordWriter;

    ContractControllerTest(MockMvcTester mvc, JsonMapper json, RecordWriter recordWriter) {
        this.mvc = mvc;
        this.json = json;
        this.recordWriter = recordWriter;
    }

    @Test
    void storesAValidContract() {
        var result = put(ID, json.writeValueAsString(contract()));

        assertThat(result).hasStatus(HttpStatus.NO_CONTENT);
        verify(recordWriter).store(eq(ID), eq(Contract.class), any());
    }

    @Test
    void storesAnOngoingContractWithoutEndDate() {
        var contract = contract();
        contract.put("endDate", null);

        var result = put(ID, json.writeValueAsString(contract));

        assertThat(result).hasStatus(HttpStatus.NO_CONTENT);
        verify(recordWriter).store(eq(ID), eq(Contract.class), any());
    }

    @Test
    void storesAnOngoingContractWithEndDateLeftOut() {
        var contract = contract();
        contract.remove("endDate");

        var result = put(ID, json.writeValueAsString(contract));

        assertThat(result).hasStatus(HttpStatus.NO_CONTENT);
        verify(recordWriter).store(eq(ID), eq(Contract.class), any());
    }

    @Test
    void rejectsAContractWithoutBillingCycle() {
        var contract = contract();
        contract.remove("billingCycle");

        assertRejected(put(ID, json.writeValueAsString(contract)));
    }

    @Test
    void rejectsABillingCycleOtherThanWeekOrMonth() {
        var contract = contract();
        contract.put("billingCycle", "year");

        assertRejected(put(ID, json.writeValueAsString(contract)));
    }

    @Test
    void rejectsABillableLimitThatIsNotWholeMinutes() {
        var contract = contract();
        contract.put("billableLimit", "36:00");

        assertRejected(put(ID, json.writeValueAsString(contract)));
    }

    @Test
    void rejectsAFractionalBillableLimit() {
        var contract = contract();
        contract.put("billableLimit", 90.7);

        assertRejected(put(ID, json.writeValueAsString(contract)));
    }

    @Test
    void rejectsABillableLimitGivenAsAString() {
        var contract = contract();
        contract.put("billableLimit", "2160");

        assertRejected(put(ID, json.writeValueAsString(contract)));
    }

    @Test
    void rejectsAPathIdThatDiffersFromTheBodyId() {
        assertRejected(put(UUID.randomUUID(), json.writeValueAsString(contract())));
    }

    @Test
    void rejectsABodyThatIsNotJson() {
        assertRejected(put(ID, "not json"));
    }

    private MvcTestResult put(UUID pathId, String body) {
        return mvc.put()
                .uri("/api/contracts/{id}", pathId)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body)
                .exchange();
    }

    private void assertRejected(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST).hasContentType(MediaType.APPLICATION_PROBLEM_JSON);
        verify(recordWriter, never()).store(any(), any(), any());
    }

    private static Map<String, Object> contract() {
        var contract = new LinkedHashMap<String, Object>();
        contract.put("id", ID.toString());
        contract.put("createdAt", "2026-11-01T08:00:00.000Z");
        contract.put("updatedAt", "2026-11-01T08:00:00.000Z");
        contract.put("deleted", false);
        contract.put("startDate", "2026-11-01");
        contract.put("endDate", "2027-10-31");
        contract.put("billingCycle", "month");
        contract.put("billableLimit", 2160);
        contract.put("startingBalance", 0);
        return contract;
    }
}
