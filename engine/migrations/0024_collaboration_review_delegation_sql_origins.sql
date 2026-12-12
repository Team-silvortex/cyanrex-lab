CREATE TABLE collaboration_review_delegation_schema (
    singleton BOOLEAN PRIMARY KEY CHECK (singleton),
    version INTEGER NOT NULL CHECK (version = 2),
    authority_id UUID NOT NULL,
    workspace_id UUID NOT NULL,
    installation_id UUID NOT NULL,
    namespace_oid BIGINT NOT NULL CHECK (namespace_oid > 0),
    schema_oid BIGINT NOT NULL CHECK (schema_oid > 0),
    delegations_oid BIGINT NOT NULL CHECK (delegations_oid > 0),
    changes_oid BIGINT NOT NULL CHECK (changes_oid > 0),
    max_delegations INTEGER NOT NULL CHECK (max_delegations BETWEEN 1 AND 256),
    sql_origin_payload BYTEA NOT NULL CHECK (octet_length(sql_origin_payload) <= 4096)
);
CREATE TABLE collaboration_review_delegations (
    delegation_id UUID PRIMARY KEY,
    owner_id UUID NOT NULL,
    owner_account_id UUID NOT NULL,
    reviewer_id UUID NOT NULL,
    reviewer_account_id UUID NOT NULL,
    task_id UUID NOT NULL,
    task_revision BIGINT NOT NULL CHECK (task_revision > 0),
    revision BIGINT NOT NULL CHECK (revision BETWEEN 1 AND 2),
    not_before BIGINT NOT NULL CHECK (not_before >= 0),
    expires_at BIGINT NOT NULL CHECK (expires_at > not_before AND expires_at <= 253402300799),
    issued_at BIGINT NOT NULL CHECK (issued_at BETWEEN 0 AND 253402300799),
    revoked_at BIGINT CHECK (revoked_at BETWEEN 0 AND 253402300799),
    intent_payload BYTEA NOT NULL CHECK (octet_length(intent_payload) <= 32768),
    CHECK ((revision = 1 AND revoked_at IS NULL) OR (revision = 2 AND revoked_at IS NOT NULL))
);
CREATE TABLE collaboration_review_delegation_changes (
    delegation_id UUID NOT NULL,
    revision BIGINT NOT NULL CHECK (revision BETWEEN 1 AND 2),
    actor_id UUID NOT NULL,
    actor_account_id UUID NOT NULL,
    recorded_at BIGINT NOT NULL CHECK (recorded_at BETWEEN 0 AND 253402300799),
    intent_payload BYTEA NOT NULL CHECK (octet_length(intent_payload) <= 32768),
    PRIMARY KEY (delegation_id, revision)
);
