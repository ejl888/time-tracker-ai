package nl.codeable.timetracker.record.domain;

import org.springframework.data.relational.core.mapping.event.AfterConvertCallback;
import org.springframework.data.relational.core.mapping.event.AfterSaveCallback;
import org.springframework.stereotype.Component;

/** Marks a record as persisted once it was loaded or saved, so the next {@code save()} updates it. */
@Component
class PersistedCallback implements AfterConvertCallback<SyncedRecord>, AfterSaveCallback<SyncedRecord> {

    @Override
    public SyncedRecord onAfterConvert(SyncedRecord record) {
        record.markPersisted();
        return record;
    }

    @Override
    public SyncedRecord onAfterSave(SyncedRecord record) {
        record.markPersisted();
        return record;
    }
}
