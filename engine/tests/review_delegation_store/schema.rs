use super::{fixture::*, *};

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_fresh_install_does_not_adopt_partial_schema() {
    let f = Fixture::new(8).await;
    f.sql("CREATE TABLE retained(value INTEGER NOT NULL)").await;
    f.sql("INSERT INTO retained VALUES(17)").await;
    let before = f.snapshot().await;
    let refused = f.store.install_empty_namespace().await;
    let after = f.snapshot().await;
    f.cleanup().await;
    assert_eq!(refused, Err(ReviewDelegationStoreError::NamespaceNotEmpty));
    assert_eq!(after, before);
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_schema_scope_incarnation_limits_and_oid_shape_are_pinned() {
    let f = Fixture::ready(8).await;
    let before = f.snapshot().await;
    let repeated = f.store.install_empty_namespace().await;
    let wrong_incarnation =
        ReviewDelegationStore::new(f.pool.clone(), scope(), Uuid::new_v4(), &f.schema, 8)
            .unwrap()
            .get(id(1), owner())
            .await;
    let wrong_limit =
        ReviewDelegationStore::new(f.pool.clone(), scope(), f.installation_id, &f.schema, 9)
            .unwrap()
            .get(id(1), owner())
            .await;
    let other = WorkspaceRef {
        workspace_id: Uuid::from_u128(9001).try_into().unwrap(),
        ..scope()
    };
    let wrong_scope =
        ReviewDelegationStore::new(f.pool.clone(), other, f.installation_id, &f.schema, 8)
            .unwrap()
            .get(id(1), owner())
            .await;
    let after = f.snapshot().await;
    f.cleanup().await;
    assert_eq!(repeated, Err(ReviewDelegationStoreError::NamespaceNotEmpty));
    assert_eq!(
        wrong_incarnation,
        Err(ReviewDelegationStoreError::IncarnationMismatch)
    );
    assert_eq!(
        wrong_limit,
        Err(ReviewDelegationStoreError::UnsupportedSchema)
    );
    assert_eq!(wrong_scope, Err(ReviewDelegationStoreError::ScopeMismatch));
    assert_eq!(after, before);
    for alteration in [
        format!("UPDATE {MARKER} SET namespace_oid=namespace_oid+1"),
        format!("UPDATE {MARKER} SET schema_oid=schema_oid+1"),
        format!("UPDATE {MARKER} SET delegations_oid=delegations_oid+1"),
        format!("UPDATE {MARKER} SET changes_oid=changes_oid+1"),
        format!("ALTER TABLE {HEADS} ALTER COLUMN owner_account_id DROP NOT NULL"),
        format!("ALTER TABLE {CHANGES} DROP COLUMN recorded_at"),
        format!("ALTER TABLE {HEADS} ADD unexpected INTEGER"),
        format!("ALTER TABLE {HEADS} ENABLE ROW LEVEL SECURITY"),
    ] {
        let f = Fixture::ready(8).await;
        f.sql(&alteration).await;
        let before = f.snapshot().await;
        let failed = f.store.get(id(1), owner()).await;
        let after = f.snapshot().await;
        f.cleanup().await;
        assert_eq!(
            failed,
            Err(ReviewDelegationStoreError::UnsupportedSchema),
            "{alteration}"
        );
        assert_eq!(after, before);
    }
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_raw_search_path_and_replaced_relations_fail_without_adoption() {
    for suffix in [",nonexistent_extra", ",public", ",pg_catalog"] {
        let f = Fixture::ready(8).await;
        let poisoned = pool_for(&f.url, &format!("{}{suffix}", f.schema)).await;
        let store =
            ReviewDelegationStore::new(poisoned.clone(), scope(), f.installation_id, &f.schema, 8)
                .unwrap();
        let before = f.snapshot().await;
        let failed = store.get(id(1), owner()).await;
        let after = f.snapshot().await;
        poisoned.close().await;
        f.cleanup().await;
        assert_eq!(
            failed,
            Err(ReviewDelegationStoreError::UnsupportedSchema),
            "{suffix}"
        );
        assert_eq!(after, before);
    }
    for table in [MARKER, HEADS, CHANGES] {
        let f = Fixture::ready(8).await;
        f.sql(&format!("ALTER TABLE {table} RENAME TO retained_original"))
            .await;
        f.sql(&format!(
            "CREATE TABLE {table} (LIKE retained_original INCLUDING ALL)"
        ))
        .await;
        f.sql(&format!(
            "INSERT INTO {table} SELECT * FROM retained_original"
        ))
        .await;
        let before = f.snapshot().await;
        let failed = f.store.get(id(1), owner()).await;
        let after = f.snapshot().await;
        f.cleanup().await;
        assert_eq!(
            failed,
            Err(ReviewDelegationStoreError::UnsupportedSchema),
            "{table}"
        );
        assert_eq!(after, before);
    }
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_configured_read_only_pool_is_not_upgraded_for_writes() {
    let f = Fixture::ready(8).await;
    let issued = f.store.issue(id(1), intent(1, 0)).await.unwrap();
    let schema = f.schema.clone();
    let pool = PgPoolOptions::new()
        .max_connections(2)
        .after_connect(move |connection, _| {
            let schema = schema.clone();
            Box::pin(async move {
                query("SELECT set_config('search_path',$1,false),set_config('default_transaction_read_only','on',false)")
                    .bind(schema).execute(connection).await?;
                Ok(())
            })
        })
        .connect(&f.url)
        .await
        .unwrap();
    let store =
        ReviewDelegationStore::new(pool.clone(), scope(), f.installation_id, &f.schema, 8).unwrap();
    let before = f.snapshot().await;
    let observed = store.get(id(1), owner()).await;
    let issue = store.issue(id(2), intent(2, 0)).await;
    let revoke = store.revoke(id(1), owner(), revision(1)).await;
    let after = f.snapshot().await;
    pool.close().await;
    f.cleanup().await;
    assert_eq!(observed.unwrap(), Some(issued));
    assert_eq!(issue, Err(ReviewDelegationStoreError::StorageUnavailable));
    assert_eq!(revoke, Err(ReviewDelegationStoreError::StorageUnavailable));
    assert_eq!(after, before);
}
