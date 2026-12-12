use super::*;
use crate::sqlx_compat::PgPoolOptions;

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_borrowed_writers_reject_snapshot_isolation_without_coercion() {
    let url =
        std::env::var("CYANREX_TEST_DATABASE_URL").expect("explicit disposable database required");
    let admin = PgPoolOptions::new()
        .max_connections(1)
        .connect(&url)
        .await
        .unwrap();
    let namespace = format!("review_context_{}", Uuid::new_v4().simple());
    sqlx::query(&format!("CREATE SCHEMA {namespace}"))
        .execute(&admin)
        .await
        .unwrap();
    let selected = namespace.clone();
    let pool = PgPoolOptions::new()
        .max_connections(2)
        .after_connect(move |connection, _| {
            let selected = selected.clone();
            Box::pin(async move {
                sqlx::query("SELECT set_config('search_path',$1,false)")
                    .bind(selected)
                    .execute(connection)
                    .await?;
                Ok(())
            })
        })
        .connect(&url)
        .await
        .unwrap();
    let scope = WorkspaceRef {
        authority_id: Uuid::new_v4().try_into().unwrap(),
        workspace_id: Uuid::new_v4().try_into().unwrap(),
    };
    let participant = || {
        ReviewParticipantRef::new(
            PrincipalRef {
                authority_id: scope.authority_id,
                principal_id: Uuid::new_v4().try_into().unwrap(),
            },
            Uuid::new_v4().try_into().unwrap(),
        )
    };
    let owner = participant();
    let intent = TaskReviewDelegationIntent::new(
        TaskRef {
            workspace: scope,
            task_id: Uuid::new_v4().try_into().unwrap(),
        },
        1.try_into().unwrap(),
        owner,
        participant(),
        vec![],
        VersionedName {
            name: "test.review".parse().unwrap(),
            version: 1.try_into().unwrap(),
        },
        ReviewDelegationValidity::new(100, 200).unwrap(),
    )
    .unwrap();
    let original_id = Uuid::new_v4().try_into().unwrap();
    let proposed_id = Uuid::new_v4().try_into().unwrap();
    let store =
        ReviewDelegationStore::new(pool.clone(), scope, Uuid::new_v4(), &namespace, 8).unwrap();
    store.install_empty_namespace().await.unwrap();
    let original = store.issue(original_id, intent.clone()).await.unwrap();
    let mut outcomes = Vec::new();
    for level in ["repeatable read", "serializable"] {
        let mut tx = pool.begin().await.unwrap();
        sqlx::query(&format!("SET TRANSACTION ISOLATION LEVEL {level}"))
            .execute(&mut *tx)
            .await
            .unwrap();
        sqlx::query("SELECT count(*) FROM collaboration_review_delegations")
            .fetch_one(&mut *tx)
            .await
            .unwrap();
        let issue = matches!(
            store
                .issue_in_transaction(&mut tx, proposed_id, intent.clone())
                .await,
            Err(ReviewDelegationStoreError::InvalidInput)
        );
        let revoke = matches!(
            store
                .revoke_owned_in_transaction(&mut tx, original_id, owner, 1.try_into().unwrap())
                .await,
            Err(ReviewDelegationStoreError::InvalidInput)
        );
        let unchanged: String =
            sqlx::query("SELECT current_setting('transaction_isolation') AS value")
                .fetch_one(&mut *tx)
                .await
                .unwrap()
                .get("value");
        tx.rollback().await.unwrap();
        outcomes.push((issue, revoke, unchanged == level));
    }
    let original_after = store.get(original_id, owner).await.unwrap();
    let proposed_after = store.get(proposed_id, owner).await.unwrap();
    // A pending delta retained across a caller's ACK is still not valid in a stale snapshot.
    let mut tx = store.begin(false).await.unwrap();
    let pending = store
        .issue_in_transaction(&mut tx, proposed_id, intent)
        .await
        .unwrap();
    sqlx::query("SET CONSTRAINTS ALL IMMEDIATE")
        .execute(&mut *tx)
        .await
        .unwrap();
    store
        .verify_mutation_in_transaction(&mut tx, &pending)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    let mut verification = Vec::new();
    for level in ["repeatable read", "serializable"] {
        let mut tx = pool.begin().await.unwrap();
        sqlx::query(&format!("SET TRANSACTION ISOLATION LEVEL {level}"))
            .execute(&mut *tx)
            .await
            .unwrap();
        sqlx::query("SELECT count(*) FROM collaboration_review_delegations")
            .fetch_one(&mut *tx)
            .await
            .unwrap();
        verification.push(matches!(
            store
                .verify_mutation_in_transaction(&mut tx, &pending)
                .await,
            Err(ReviewDelegationStoreError::InvalidInput)
        ));
        tx.rollback().await.unwrap();
    }
    pool.close().await;
    sqlx::query(&format!("DROP SCHEMA {namespace} CASCADE"))
        .execute(&admin)
        .await
        .unwrap();
    admin.close().await;
    assert!(outcomes.iter().all(|&(issue, revoke, unchanged)| issue && revoke && unchanged),
        "borrowed mutation must reject stale snapshots without changing caller isolation: {outcomes:?}");
    assert_eq!(original_after, Some(original));
    assert_eq!(proposed_after, None);
    assert!(
        verification.iter().all(|&rejected| rejected),
        "final verification must reject stale snapshots"
    );
}
