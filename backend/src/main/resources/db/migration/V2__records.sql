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

-- start and end are reserved words in SQL, hence start_at and end_at.
CREATE TABLE entry (
    id          uuid PRIMARY KEY,
    created_at  timestamptz NOT NULL,
    updated_at  timestamptz NOT NULL,
    deleted     boolean     NOT NULL,
    sequence    bigint      NOT NULL UNIQUE,
    start_at    timestamptz NOT NULL,
    end_at      timestamptz NOT NULL,
    time_zone   text        NOT NULL,
    description text        NOT NULL,
    label_id    uuid        NOT NULL
);

-- No foreign keys: a device may send an entry before its label, and records are never hard-deleted.
CREATE INDEX entry_label_id ON entry (label_id);

CREATE TABLE contract (
    id               uuid PRIMARY KEY,
    created_at       timestamptz NOT NULL,
    updated_at       timestamptz NOT NULL,
    deleted          boolean     NOT NULL,
    sequence         bigint      NOT NULL UNIQUE,
    start_date       date        NOT NULL,
    end_date         date,
    billing_cycle    text        NOT NULL CHECK (billing_cycle IN ('WEEK', 'MONTH')),
    billable_limit   integer     NOT NULL,
    starting_balance integer     NOT NULL
);

CREATE TABLE expected_hours (
    id           uuid PRIMARY KEY,
    created_at   timestamptz NOT NULL,
    updated_at   timestamptz NOT NULL,
    deleted      boolean     NOT NULL,
    sequence     bigint      NOT NULL UNIQUE,
    contract_id  uuid        NOT NULL,
    period_start date        NOT NULL,
    expected     integer     NOT NULL
);

CREATE INDEX expected_hours_contract_id ON expected_hours (contract_id);
