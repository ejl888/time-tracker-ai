package nl.codeable.timetracker.record.api;

import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** What every record on the wire has in common: the id the device gave it. */
public interface SyncedRecordDto {

    UUID id();

    /**
     * A PUT names the record twice, in the path and in the body; both must be the same record, or the request is a
     * 400 problem and nothing is stored.
     */
    default void requireIdOf(UUID pathId) {
        if (!id().equals(pathId)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The id in the path differs from the body's id");
        }
    }
}
