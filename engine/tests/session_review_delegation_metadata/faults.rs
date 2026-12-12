use super::{fixture::*, *};

async fn deferred_fault(f: &Fixture, body: &str) {
    f.ledger
        .sql(&format!(
            "CREATE SEQUENCE {}.metadata_fault_hits",
            f.ledger.schema
        ))
        .await;
    f.ledger.sql(&format!("CREATE FUNCTION {}.metadata_fault() RETURNS trigger LANGUAGE plpgsql AS $b$ BEGIN PERFORM nextval('{}.metadata_fault_hits'); {body} RETURN NEW; END $b$", f.ledger.schema, f.ledger.schema)).await;
    f.ledger.sql(&format!("CREATE CONSTRAINT TRIGGER metadata_fault AFTER INSERT ON {}.{CHANGES} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION {}.metadata_fault()", f.ledger.schema, f.ledger.schema)).await;
}
async fn assert_rollback(f: Fixture, body: &str, expected: SessionReviewDelegationMetadataError) {
    let old = f.issue(1).await;
    // A distinct foreign owned entry detects unauthorized whole-ledger side effects.
    f.ledger
        .store
        .issue(delegation(2), f.intent(2, f.reviewer()))
        .await
        .unwrap();
    deferred_fault(&f, body).await;
    let before = f.snapshot().await;
    let result = f.revoke(1, 1).await;
    let after = f.snapshot().await;
    let reached: bool = query(&format!(
        "SELECT is_called AS hit FROM {}.metadata_fault_hits",
        f.ledger.schema
    ))
    .fetch_one(&f.ledger.admin)
    .await
    .unwrap()
    .get("hit");
    f.ledger
        .sql(&format!(
            "DROP TRIGGER metadata_fault ON {}.{CHANGES}",
            f.ledger.schema
        ))
        .await;
    let retained = f.get(1).await;
    let healthy = f.revoke(1, 1).await;
    f.cleanup().await;
    assert!(
        reached,
        "deferred trigger must run before final authorization/commit"
    );
    assert_eq!(result, Err(expected));
    assert_eq!(
        after, before,
        "source, actor and every ledger row must roll back atomically"
    );
    assert_eq!(retained.unwrap(), Some(old));
    assert!(healthy.is_ok());
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_review_metadata_deferred_source_fault_rolls_back() {
    let f = Fixture::ready().await;
    let body = format!(
        "DELETE FROM {}.sessions WHERE token='{}';",
        f.auth.base.schema,
        source_fixture::token_hash(&f.auth.learner_token)
    );
    assert_rollback(f, &body, session_error(SessionCommandError::InvalidSession)).await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_review_metadata_deferred_membership_fault_rolls_back() {
    let f = Fixture::ready().await;
    let body = format!("UPDATE {}.collaboration_memberships SET role_refs=ARRAY['cyanrex.workspace.owner']::text[] WHERE principal_id='{}';",
        f.auth.base.schema, f.owner().principal().principal_id);
    assert_rollback(
        f,
        &body,
        session_error(SessionCommandError::Identity(
            IdentityStoreError::InvalidRecord,
        )),
    )
    .await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_review_metadata_deferred_foreign_ledger_fault_rolls_back() {
    let f = Fixture::ready().await;
    let body = format!("DELETE FROM {}.{HEADS} WHERE delegation_id='{}'; DELETE FROM {}.{CHANGES} WHERE delegation_id='{}';",
        f.ledger.schema, delegation(2), f.ledger.schema, delegation(2));
    assert_rollback(
        f,
        &body,
        store_error(ReviewDelegationStoreError::InvalidRecord),
    )
    .await;
}
