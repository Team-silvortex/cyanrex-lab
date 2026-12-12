CREATE TABLE collaboration_review_delegation_schema (
    singleton BOOLEAN PRIMARY KEY CHECK (singleton),
    version INTEGER NOT NULL CHECK (version = 3),
    authority_id UUID NOT NULL,
    workspace_id UUID NOT NULL,
    installation_id UUID NOT NULL,
    namespace_oid BIGINT NOT NULL CHECK (namespace_oid > 0),
    schema_oid BIGINT NOT NULL CHECK (schema_oid > 0),
    delegations_oid BIGINT NOT NULL CHECK (delegations_oid > 0),
    changes_oid BIGINT NOT NULL CHECK (changes_oid > 0),
    reviews_oid BIGINT NOT NULL CHECK (reviews_oid > 0),
    acceptances_oid BIGINT NOT NULL CHECK (acceptances_oid > 0),
    max_delegations INTEGER NOT NULL CHECK (max_delegations BETWEEN 1 AND 256),
    sql_origin_payload BYTEA NOT NULL CHECK (octet_length(sql_origin_payload) <= 4096),
    session_binding BYTEA NOT NULL CHECK (octet_length(session_binding) = 64)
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
    intent_payload BYTEA NOT NULL CHECK (octet_length(intent_payload) <= 32801),
    CHECK (issued_at >= not_before AND issued_at < expires_at),
    CHECK ((revision = 1 AND revoked_at IS NULL) OR (revision = 2 AND revoked_at IS NOT NULL))
);
CREATE TABLE collaboration_review_delegation_changes (
    delegation_id UUID NOT NULL,
    revision BIGINT NOT NULL CHECK (revision BETWEEN 1 AND 2),
    actor_id UUID NOT NULL,
    actor_account_id UUID NOT NULL,
    recorded_at BIGINT NOT NULL CHECK (recorded_at BETWEEN 0 AND 253402300799),
    intent_payload BYTEA NOT NULL CHECK (octet_length(intent_payload) <= 32801),
    PRIMARY KEY (delegation_id, revision)
);
CREATE TABLE collaboration_delegated_reviews (
    delegation_id UUID PRIMARY KEY REFERENCES collaboration_review_delegations(delegation_id),
    binding BYTEA NOT NULL CHECK (octet_length(binding) = 32),
    review_id UUID UNIQUE,
    recorded_at BIGINT CHECK (recorded_at BETWEEN 0 AND 253402300799),
    verdict INTEGER CHECK (verdict BETWEEN 1 AND 3),
    comment BYTEA CHECK (octet_length(comment) <= 8192),
    CHECK (num_nonnulls(review_id, recorded_at, verdict, comment) IN (0, 4))
);
CREATE TABLE collaboration_task_acceptances (
    task_id UUID NOT NULL,
    task_revision BIGINT NOT NULL CHECK (task_revision > 0),
    delegation_id UUID NOT NULL UNIQUE REFERENCES collaboration_delegated_reviews(delegation_id),
    review_id UUID NOT NULL UNIQUE REFERENCES collaboration_delegated_reviews(review_id),
    accepted_at BIGINT NOT NULL CHECK (accepted_at BETWEEN 0 AND 253402300799),
    binding BYTEA NOT NULL CHECK (octet_length(binding) = 32),
    PRIMARY KEY (task_id, task_revision)
);
