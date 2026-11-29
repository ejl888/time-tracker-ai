-- The records of docs/data-model.md. Id, created_at and updated_at come from the device and are stored as sent;
-- sequence is the server's number of the record's latest change, from change_sequence (decision 29).
CREATE TABLE label (
    id         uuid PRIMARY KEY,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    deleted    boolean     NOT NULL,
    sequence   bigint      NOT NULL UNIQUE,
    name       text        NOT NULL,
    billable   boolean     NOT NULL
);
