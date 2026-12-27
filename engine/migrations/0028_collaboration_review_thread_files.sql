-- Optional, provision once under the schema-3 ledger owner. Pin the OID.
-- Session commands only SELECT and INSERT. No bytes or grant decisions here.
CREATE TABLE collaboration_review_thread_files (
    installation_id UUID NOT NULL,
    delegation_id UUID NOT NULL,
    sequence INTEGER NOT NULL,
    snapshot_id UUID NOT NULL,
    upload_id UUID NOT NULL,
    file_id UUID NOT NULL,
    version_id UUID NOT NULL,
    document BYTEA NOT NULL,
    binding BYTEA NOT NULL,
    PRIMARY KEY (installation_id, delegation_id, sequence),
    UNIQUE (installation_id, delegation_id, snapshot_id)
);
