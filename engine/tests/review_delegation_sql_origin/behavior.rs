use super::{fixture::*, *};

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origins_install_reopen_and_preserve_immutable_mapping_for_both_task_versions(
) {
    for version in [2, 3] {
        let f = Fixture::ready(version, true).await;
        let marker = query(&format!(
            "SELECT version,sql_origin_payload FROM {}.{}",
            f.schema, LEDGER_TABLES[0]
        ))
        .fetch_one(&f.admin)
        .await
        .unwrap();
        let storage_version: i32 = marker.get("version");
        let original_mapping: Vec<u8> = marker.get("sql_origin_payload");
        // Neither source has any business row. This is metadata binding, not resource proof.
        let issued = f.store.issue(id(1), intent(1, 1)).await;
        let reopened_pool = pool_for(&f.url, &f.schema).await;
        let reopened = ReviewDelegationStore::new_with_sql_origins(
            reopened_pool.clone(),
            scope(),
            f.installation,
            &f.schema,
            8,
            f.origins.mapping(true),
        )
        .unwrap();
        let read = reopened.get(id(1), participant(1)).await;
        let revoked = reopened.revoke(id(1), participant(1), rev(1)).await;
        let final_mapping: Vec<u8> = query(&format!(
            "SELECT sql_origin_payload FROM {}.{}",
            f.schema, LEDGER_TABLES[0]
        ))
        .fetch_one(&f.admin)
        .await
        .unwrap()
        .get("sql_origin_payload");
        reopened_pool.close().await;
        f.cleanup().await;
        assert_eq!(storage_version, 2);
        assert!(!original_mapping.is_empty() && original_mapping.len() <= 4096);
        assert_eq!(read.unwrap(), Some(issued.unwrap()));
        assert_eq!(
            revoked.unwrap().unwrap().state(),
            ReviewDelegationState::Revoked
        );
        assert_eq!(final_mapping, original_mapping);
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origin_formats_refuse_mutual_adoption_without_rewriting_the_marker() {
    for bound_format in [false, true] {
        let f = Fixture::new(3, true).await;
        let old = ReviewDelegationStore::new(f.pool.clone(), scope(), f.installation, &f.schema, 8)
            .unwrap();
        if bound_format {
            f.store.install_empty_namespace().await.unwrap();
        } else {
            old.install_empty_namespace().await.unwrap();
        }
        let before = f.ledger_snapshot().await;
        let other = if bound_format { &old } else { &f.store };
        let install = other.install_empty_namespace().await;
        let read = other.get(id(1), participant(1)).await;
        let write = other.issue(id(1), intent(1, 0)).await;
        let after = f.ledger_snapshot().await;
        f.cleanup().await;
        assert_eq!(install, Err(ReviewDelegationStoreError::NamespaceNotEmpty));
        assert_eq!(read, Err(ReviewDelegationStoreError::UnsupportedSchema));
        assert_eq!(write, Err(ReviewDelegationStoreError::UnsupportedSchema));
        assert_eq!(after, before);
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origins_distinguish_equivalent_resource_installations_in_one_workspace(
) {
    let a = Fixture::ready(3, true).await;
    let b = Fixture::ready(3, true).await;
    a.store.issue(id(1), intent(1, 0)).await.unwrap();
    b.store.issue(id(1), intent(1, 0)).await.unwrap();
    let wrong = a.mapped(b.origins.mapping(true));
    let before = a.ledger_snapshot().await;
    let read = wrong.get(id(1), participant(1)).await;
    let issue = wrong.issue(id(2), intent(2, 0)).await;
    let revoke = wrong.revoke(id(1), participant(1), rev(1)).await;
    let after = a.ledger_snapshot().await;
    a.cleanup().await;
    b.cleanup().await;
    assert_eq!(read, Err(ReviewDelegationStoreError::SqlOriginMismatch));
    assert_eq!(issue, Err(ReviewDelegationStoreError::SqlOriginMismatch));
    assert_eq!(revoke, Err(ReviewDelegationStoreError::SqlOriginMismatch));
    assert_eq!(after, before);
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origin_absence_allows_only_empty_targets_and_revocation_survives_lost_resources(
) {
    for artifacts in [false, true] {
        let f = Fixture::ready(3, artifacts).await;
        let issued = f
            .store
            .issue(id(1), intent(1, usize::from(artifacts)))
            .await
            .unwrap();
        let before = f.ledger_snapshot().await;
        let refusal = if !artifacts {
            let refused = f.store.issue(id(2), intent(2, 1)).await;
            Some((refused, f.ledger_snapshot().await))
        } else {
            None
        };
        f.sql(&format!("DROP SCHEMA {} CASCADE", f.task_schema))
            .await;
        f.sql(&format!("DROP SCHEMA {} CASCADE", f.artifact_schema))
            .await;
        let read = f.store.get(id(1), participant(1)).await;
        let issue = f.store.issue(id(2), intent(2, 0)).await;
        let revoke = f.store.revoke(id(1), participant(1), rev(1)).await;
        f.cleanup().await;
        if let Some((refused, unchanged)) = refusal {
            assert_eq!(refused, Err(ReviewDelegationStoreError::SqlOriginMismatch));
            assert_eq!(unchanged, before);
        }
        assert_eq!(read.unwrap(), Some(issued));
        assert_eq!(issue, Err(ReviewDelegationStoreError::SqlOriginMismatch));
        assert_eq!(
            revoke.unwrap().unwrap().state(),
            ReviewDelegationState::Revoked
        );
    }
}
