-- Optional. Provision both tables once as the schema owner in the same private
-- schema-3 ledger as 0026. Retain both OIDs. The Session role needs SELECT and
-- INSERT only. Neither table is installed or adopted by a request.
CREATE TABLE collaboration_review_thread_messages (
    installation_id UUID NOT NULL,
    delegation_id UUID NOT NULL,
    sequence INTEGER NOT NULL,
    message_id UUID NOT NULL,
    sender_id UUID NOT NULL,
    sender_account_id UUID NOT NULL,
    sent_at BIGINT NOT NULL,
    body BYTEA NOT NULL,
    binding BYTEA NOT NULL,
    PRIMARY KEY (installation_id, delegation_id, sequence),
    UNIQUE (installation_id, delegation_id, message_id)
);

-- A private receipt names the exact incoming message through which this actor
-- has read. Later receipts append to the history without editing previous ones.
CREATE TABLE collaboration_review_thread_receipts (
    installation_id UUID NOT NULL,
    delegation_id UUID NOT NULL,
    actor_id UUID NOT NULL,
    actor_account_id UUID NOT NULL,
    through_sequence INTEGER NOT NULL,
    PRIMARY KEY (installation_id, delegation_id, actor_id, actor_account_id, through_sequence)
);
