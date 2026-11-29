package nl.codeable.timetracker.record.domain;

import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Limit;
import org.springframework.data.repository.NoRepositoryBean;
import org.springframework.data.repository.Repository;

/** What every record's repository offers: the changes after a sequence number. */
@NoRepositoryBean
public interface SyncedRecordRepository<T extends SyncedRecord> extends Repository<T, UUID> {

    List<T> findBySequenceGreaterThanOrderBySequence(long since, Limit limit);
}
