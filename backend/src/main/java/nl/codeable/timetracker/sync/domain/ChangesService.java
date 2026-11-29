package nl.codeable.timetracker.sync.domain;

import static java.util.Comparator.comparingLong;

import java.util.List;
import java.util.stream.Stream;
import lombok.RequiredArgsConstructor;
import nl.codeable.timetracker.contract.domain.Contract;
import nl.codeable.timetracker.contract.domain.ContractRepository;
import nl.codeable.timetracker.entry.domain.Entry;
import nl.codeable.timetracker.entry.domain.EntryRepository;
import nl.codeable.timetracker.expectedhours.domain.ExpectedHours;
import nl.codeable.timetracker.expectedhours.domain.ExpectedHoursRepository;
import nl.codeable.timetracker.label.domain.Label;
import nl.codeable.timetracker.label.domain.LabelRepository;
import nl.codeable.timetracker.record.domain.SyncedRecord;
import org.springframework.data.domain.Limit;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class ChangesService {

    private final LabelRepository labels;
    private final EntryRepository entries;
    private final ContractRepository contracts;
    private final ExpectedHoursRepository expectedHours;

    /**
     * The next {@code limit} changes after {@code since}, over all tables in sequence order. Each table gives at most
     * {@code limit + 1} records, enough to fill the page and tell whether more follow.
     *
     * <p>One snapshot for all tables: otherwise a change committed between two queries could be skipped while a higher
     * number from a later query moves the device past it.
     */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Changes since(long since, int limit) {
        var next = Stream.of(labels, entries, contracts, expectedHours)
                .<SyncedRecord>flatMap(records ->
                        records.findBySequenceGreaterThanOrderBySequence(since, Limit.of(limit + 1)).stream())
                .sorted(comparingLong(SyncedRecord::getSequence))
                .toList();
        var page = next.stream().limit(limit).toList();
        var sequence = page.isEmpty() ? since : page.getLast().getSequence();
        return new Changes(
                only(Label.class, page),
                only(Entry.class, page),
                only(Contract.class, page),
                only(ExpectedHours.class, page),
                sequence,
                next.size() > limit);
    }

    private static <T extends SyncedRecord> List<T> only(Class<T> type, List<SyncedRecord> records) {
        return records.stream().filter(type::isInstance).map(type::cast).toList();
    }
}
