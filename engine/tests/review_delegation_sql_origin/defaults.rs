use super::{fixture::*, *};

fn synthetic_origins(artifacts: bool) -> ReviewDelegationSqlOrigins {
    ReviewDelegationSqlOrigins::new(
        ReviewSqlDatabaseOrigin::new(9, 10, 11).unwrap(),
        ReviewTaskSqlOrigin::new("task_origin", 12, 11, 3, [13, 14, 15], [11; 3]).unwrap(),
        artifacts.then(|| {
            ReviewArtifactSqlOrigin::new("artifact_origin", 16, 11, [17, 18, 19, 20], [11; 4])
                .unwrap()
        }),
    )
    .unwrap()
}

#[tokio::test]
async fn review_delegation_sql_origin_configuration_rejects_aliases_and_invalid_physical_ids_without_io(
) {
    let pool = PgPoolOptions::new()
        .connect_lazy("postgres://synthetic@127.0.0.1/unused")
        .unwrap();
    pool.close().await;
    for artifacts in [false, true] {
        assert!(ReviewDelegationStore::new_with_sql_origins(
            pool.clone(),
            scope(),
            Uuid::new_v4(),
            "review_origin",
            8,
            synthetic_origins(artifacts),
        )
        .is_ok());
    }
    for name in ["task_origin", "artifact_origin"] {
        assert!(matches!(
            ReviewDelegationStore::new_with_sql_origins(
                pool.clone(),
                scope(),
                Uuid::new_v4(),
                name,
                8,
                synthetic_origins(true),
            ),
            Err(ReviewDelegationStoreError::InvalidInput)
        ));
    }
    for (system, database, owner) in [(0, 10, 11), (9, 0, 11), (9, 10, 0)] {
        assert!(ReviewSqlDatabaseOrigin::new(system, database, owner).is_err());
    }
    for version in [0, 1, 4] {
        assert!(
            ReviewTaskSqlOrigin::new("task_origin", 12, 11, version, [13, 14, 15], [11; 3])
                .is_err()
        );
    }
    for name in ["", "public", "pg_catalog", "a.b", "a,b", "Upper", "1bad"] {
        assert!(ReviewTaskSqlOrigin::new(name, 12, 11, 3, [13, 14, 15], [11; 3]).is_err());
        assert!(ReviewArtifactSqlOrigin::new(name, 16, 11, [17, 18, 19, 20], [11; 4]).is_err());
    }
    for (namespace, owner, oids, owners) in [
        (0, 11, [13, 14, 15], [11; 3]),
        (12, 0, [13, 14, 15], [11; 3]),
        (12, 11, [0, 14, 15], [11; 3]),
        (12, 11, [13, 13, 15], [11; 3]),
        (12, 11, [13, 14, 15], [0, 11, 11]),
    ] {
        assert!(
            ReviewTaskSqlOrigin::new("task_origin", namespace, owner, 3, oids, owners).is_err()
        );
    }
    for (namespace, owner, oids, owners) in [
        (0, 11, [17, 18, 19, 20], [11; 4]),
        (16, 0, [17, 18, 19, 20], [11; 4]),
        (16, 11, [17, 18, 0, 20], [11; 4]),
        (16, 11, [17, 18, 18, 20], [11; 4]),
        (16, 11, [17, 18, 19, 20], [11, 0, 11, 11]),
    ] {
        assert!(
            ReviewArtifactSqlOrigin::new("artifact_origin", namespace, owner, oids, owners)
                .is_err()
        );
    }
    let database = ReviewSqlDatabaseOrigin::new(9, 10, 11).unwrap();
    let task = ReviewTaskSqlOrigin::new("task_origin", 12, 11, 3, [13, 14, 15], [11; 3]).unwrap();
    let alias =
        ReviewArtifactSqlOrigin::new("task_origin", 16, 11, [17, 18, 19, 20], [11; 4]).unwrap();
    assert!(ReviewDelegationSqlOrigins::new(database, task, Some(alias)).is_err());
}

#[tokio::test]
async fn review_delegation_sql_origins_are_inert_and_missing_artifact_binding_refuses_before_io() {
    let pool = PgPoolOptions::new()
        .connect_lazy("postgres://synthetic@127.0.0.1/unused")
        .unwrap();
    pool.close().await;
    let store = ReviewDelegationStore::new_with_sql_origins(
        pool,
        scope(),
        Uuid::new_v4(),
        "review_origin",
        8,
        synthetic_origins(false),
    )
    .unwrap();
    assert_eq!(
        store.issue(id(1), intent(1, 1)).await,
        Err(ReviewDelegationStoreError::SqlOriginMismatch)
    );
    assert_eq!(
        store.issue(id(1), intent(1, 0)).await,
        Err(ReviewDelegationStoreError::StorageUnavailable)
    );
    assert_eq!(
        store.install_empty_namespace().await,
        Err(ReviewDelegationStoreError::StorageUnavailable)
    );
    assert_eq!(
        store.get(id(1), participant(1)).await,
        Err(ReviewDelegationStoreError::StorageUnavailable)
    );
    assert_eq!(
        store.revoke(id(1), participant(1), rev(1)).await,
        Err(ReviewDelegationStoreError::StorageUnavailable)
    );
}
