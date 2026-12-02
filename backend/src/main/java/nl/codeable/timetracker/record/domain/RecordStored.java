package nl.codeable.timetracker.record.domain;

/** Published inside the write transaction when a change gets its sequence number. */
public record RecordStored(long sequence) {}
