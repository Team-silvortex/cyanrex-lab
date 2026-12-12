use super::*;

fn database() -> ReviewSqlDatabaseOrigin {
    ReviewSqlDatabaseOrigin::new(37, 40, 50).unwrap()
}
fn task(version: i32) -> ReviewTaskSqlOrigin {
    ReviewTaskSqlOrigin::new("private_tasks", 60, 70, version, [80, 81, 82], [90; 3]).unwrap()
}
fn artifacts() -> ReviewArtifactSqlOrigin {
    ReviewArtifactSqlOrigin::new("private_artifacts", 61, 70, [83, 84, 85, 86], [90; 4]).unwrap()
}

#[test]
fn trusted_sql_origin_constructors_reject_zero_coordinates_without_io() {
    for (system, database, owner) in [(0, 40, 50), (37, 0, 50), (37, 40, 0)] {
        assert!(ReviewSqlDatabaseOrigin::new(system, database, owner).is_err());
    }
    for (namespace, owner) in [(0, 70), (60, 0)] {
        assert!(ReviewTaskSqlOrigin::new(
            "private_tasks",
            namespace,
            owner,
            3,
            [80, 81, 82],
            [90; 3]
        )
        .is_err());
        assert!(ReviewArtifactSqlOrigin::new(
            "private_artifacts",
            namespace,
            owner,
            [83, 84, 85, 86],
            [90; 4]
        )
        .is_err());
    }
    for index in 0..3 {
        let mut relations = [80, 81, 82];
        relations[index] = 0;
        assert!(ReviewTaskSqlOrigin::new("private_tasks", 60, 70, 3, relations, [90; 3]).is_err());
        let mut owners = [90; 3];
        owners[index] = 0;
        assert!(
            ReviewTaskSqlOrigin::new("private_tasks", 60, 70, 3, [80, 81, 82], owners).is_err()
        );
    }
    for index in 0..4 {
        let mut relations = [83, 84, 85, 86];
        relations[index] = 0;
        assert!(
            ReviewArtifactSqlOrigin::new("private_artifacts", 61, 70, relations, [90; 4]).is_err()
        );
        let mut owners = [90; 4];
        owners[index] = 0;
        assert!(ReviewArtifactSqlOrigin::new(
            "private_artifacts",
            61,
            70,
            [83, 84, 85, 86],
            owners
        )
        .is_err());
    }
}

#[test]
fn trusted_sql_origin_versions_names_and_relation_identities_are_explicit() {
    for version in [2, 3] {
        let _ = task(version);
    }
    for version in [i32::MIN, -1, 0, 1, 4, i32::MAX] {
        assert!(
            ReviewTaskSqlOrigin::new("private_tasks", 60, 70, version, [80, 81, 82], [90; 3])
                .is_err()
        );
    }
    for name in [
        "",
        "public",
        "information_schema",
        "pg_catalog",
        "Upper",
        "1bad",
        "has space",
        "a.b",
        "quote\"",
        &"a".repeat(64),
    ] {
        assert!(ReviewTaskSqlOrigin::new(name, 60, 70, 3, [80, 81, 82], [90; 3]).is_err());
        assert!(ReviewArtifactSqlOrigin::new(name, 61, 70, [83, 84, 85, 86], [90; 4]).is_err());
    }
    assert!(ReviewTaskSqlOrigin::new("private_tasks", 60, 70, 3, [80, 80, 82], [90; 3]).is_err());
    assert!(
        ReviewArtifactSqlOrigin::new("private_artifacts", 61, 70, [83, 84, 85, 85], [90; 4])
            .is_err()
    );
}

#[test]
fn trusted_sql_origin_pairs_reject_namespace_and_relation_aliases() {
    for artifact in [
        ReviewArtifactSqlOrigin::new("private_tasks", 61, 70, [83, 84, 85, 86], [90; 4]).unwrap(),
        ReviewArtifactSqlOrigin::new("private_artifacts", 60, 70, [83, 84, 85, 86], [90; 4])
            .unwrap(),
        ReviewArtifactSqlOrigin::new("private_artifacts", 61, 70, [83, 84, 85, 80], [90; 4])
            .unwrap(),
    ] {
        assert!(ReviewDelegationSqlOrigins::new(database(), task(3), Some(artifact)).is_err());
    }
}

#[test]
fn trusted_sql_origin_optional_artifacts_never_imply_payload_or_ledger_authority() {
    let bodyless = ReviewDelegationSqlOrigins::new(database(), task(2), None).unwrap();
    assert!(bodyless.supports_targets(false).is_ok());
    assert!(matches!(
        bodyless.supports_targets(true),
        Err(ReviewDelegationStoreError::SqlOriginMismatch)
    ));
    let complete = ReviewDelegationSqlOrigins::new(database(), task(3), Some(artifacts())).unwrap();
    assert!(complete.supports_targets(false).is_ok());
    assert!(complete.supports_targets(true).is_ok());
    for name in [
        "private_tasks",
        "private_artifacts",
        "public",
        "pg_private",
        "",
    ] {
        assert!(complete.check_ledger_namespace(name).is_err());
    }
    assert!(complete
        .check_ledger_namespace("private_review_delegations")
        .is_ok());
}

#[test]
fn trusted_sql_origin_canonical_bytes_are_bounded_exact_and_distinguish_every_pin() {
    let original = ReviewDelegationSqlOrigins::new(database(), task(3), Some(artifacts())).unwrap();
    let bytes = original.canonical();
    assert_eq!(bytes, original.clone().canonical());
    assert!(bytes.len() < 4096);
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&bytes).unwrap()["task"]["version"],
        3
    );
    let alternatives = [
        ReviewDelegationSqlOrigins::new(
            ReviewSqlDatabaseOrigin::new(38, 40, 50).unwrap(),
            task(3),
            Some(artifacts()),
        )
        .unwrap(),
        ReviewDelegationSqlOrigins::new(database(), task(2), Some(artifacts())).unwrap(),
        ReviewDelegationSqlOrigins::new(database(), task(3), None).unwrap(),
        ReviewDelegationSqlOrigins::new(
            database(),
            ReviewTaskSqlOrigin::new("private_tasks", 60, 71, 3, [80, 81, 82], [90; 3]).unwrap(),
            Some(artifacts()),
        )
        .unwrap(),
        ReviewDelegationSqlOrigins::new(
            database(),
            task(3),
            Some(
                ReviewArtifactSqlOrigin::new(
                    "private_artifacts",
                    61,
                    70,
                    [83, 84, 85, 87],
                    [90; 4],
                )
                .unwrap(),
            ),
        )
        .unwrap(),
    ];
    for changed in alternatives {
        assert_ne!(bytes, changed.canonical());
    }
}
