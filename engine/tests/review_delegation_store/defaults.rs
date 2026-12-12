use super::{fixture::*, *};

async fn closed() -> PgPool {
    let pool = PgPoolOptions::new()
        .connect_lazy("postgres://synthetic@127.0.0.1/unused")
        .unwrap();
    pool.close().await;
    pool
}

#[tokio::test]
async fn review_delegation_configuration_is_bounded_and_inert() {
    assert_eq!(MAX_REVIEW_DELEGATIONS, 256);
    let pool = closed().await;
    for name in ["review_delegations", &"a".repeat(63)] {
        for limit in [1, 256] {
            assert!(
                ReviewDelegationStore::new(pool.clone(), scope(), Uuid::new_v4(), name, limit)
                    .is_ok()
            );
        }
    }
    for name in [
        "",
        "public",
        "information_schema",
        "pg_catalog",
        "Upper",
        "1bad",
        "a.b",
        "a b",
        &"a".repeat(64),
    ] {
        assert!(matches!(
            ReviewDelegationStore::new(pool.clone(), scope(), Uuid::new_v4(), name, 16),
            Err(ReviewDelegationStoreError::InvalidInput)
        ));
    }
    for limit in [0, 257, u32::MAX] {
        assert!(matches!(
            ReviewDelegationStore::new(
                pool.clone(),
                scope(),
                Uuid::new_v4(),
                "review_delegations",
                limit
            ),
            Err(ReviewDelegationStoreError::InvalidInput)
        ));
    }
    for id in [Uuid::nil(), Uuid::from_u128(1)] {
        assert!(matches!(
            ReviewDelegationStore::new(pool.clone(), scope(), id, "review_delegations", 16),
            Err(ReviewDelegationStoreError::InvalidInput)
        ));
    }
}

#[tokio::test]
async fn review_delegation_valid_commands_need_explicit_storage_and_foreign_scope_fails_before_io()
{
    let store = ReviewDelegationStore::new(
        closed().await,
        scope(),
        Uuid::new_v4(),
        "review_delegations",
        16,
    )
    .unwrap();
    assert_eq!(
        store.install_empty_namespace().await,
        Err(ReviewDelegationStoreError::StorageUnavailable)
    );
    assert_eq!(
        store.issue(id(1), intent(1, 0)).await,
        Err(ReviewDelegationStoreError::StorageUnavailable)
    );
    assert_eq!(
        store.get(id(1), owner()).await,
        Err(ReviewDelegationStoreError::StorageUnavailable)
    );
    assert_eq!(
        store.revoke(id(1), owner(), revision(1)).await,
        Err(ReviewDelegationStoreError::StorageUnavailable)
    );
    let foreign = WorkspaceRef {
        authority_id: Uuid::from_u128(9001).try_into().unwrap(),
        ..scope()
    };
    assert_eq!(
        store.issue(id(1), intent_for(foreign, 1, 0)).await,
        Err(ReviewDelegationStoreError::ScopeMismatch)
    );
    assert_eq!(
        store.get(id(1), participant_for(foreign, 1)).await,
        Err(ReviewDelegationStoreError::ScopeMismatch)
    );
    assert_eq!(
        store
            .revoke(id(1), participant_for(foreign, 1), revision(1))
            .await,
        Err(ReviewDelegationStoreError::ScopeMismatch)
    );
    let other_workspace = WorkspaceRef {
        workspace_id: Uuid::from_u128(9002).try_into().unwrap(),
        ..scope()
    };
    assert_eq!(
        store.issue(id(1), intent_for(other_workspace, 1, 0)).await,
        Err(ReviewDelegationStoreError::ScopeMismatch)
    );
}
