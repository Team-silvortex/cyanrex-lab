-- Optional. Run once as the schema owner in the selected schema-3 review ledger.
-- Record this table's OID separately for the host. No startup installation or adoption.
CREATE TABLE collaboration_review_thread_reads (
    installation_id UUID NOT NULL,
    delegation_id UUID NOT NULL,
    actor_id UUID NOT NULL,
    actor_account_id UUID NOT NULL,
    PRIMARY KEY (installation_id, delegation_id, actor_id, actor_account_id)
);
