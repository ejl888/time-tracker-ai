package nl.codeable.timetracker.label.domain;

import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Limit;
import org.springframework.data.repository.Repository;

public interface LabelRepository extends Repository<Label, UUID> {

    List<Label> findBySequenceGreaterThanOrderBySequence(long since, Limit limit);
}
