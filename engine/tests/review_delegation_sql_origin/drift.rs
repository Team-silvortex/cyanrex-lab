use super::{fixture::*, *};

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origins_reject_wrong_database_identity_before_installation() {
    for field in ["system", "database", "owner"] {
        let f = Fixture::new(3, true).await;
        let mut wrong = f.origins.clone();
        match field {
            "system" => wrong.system ^= 1,
            "database" => wrong.database += 1,
            "owner" => wrong.database_owner += 1,
            _ => unreachable!(),
        }
        let result = f
            .mapped(wrong.mapping(true))
            .install_empty_namespace()
            .await;
        let tables: i64 = query(
            "SELECT count(*) AS n FROM pg_catalog.pg_class WHERE relnamespace=to_regnamespace($1)",
        )
        .bind(&f.schema)
        .fetch_one(&f.admin)
        .await
        .unwrap()
        .get("n");
        f.cleanup().await;
        assert_eq!(
            result,
            Err(ReviewDelegationStoreError::SqlOriginMismatch),
            "{field}"
        );
        assert_eq!(tables, 0);
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origins_validate_resource_metadata_before_fresh_installation() {
    for artifact in [false, true] {
        let f = Fixture::new(3, true).await;
        let (namespace, marker) = if artifact {
            (&f.artifact_schema, ARTIFACT_TABLES[0])
        } else {
            (&f.task_schema, TASK_TABLES[0])
        };
        f.sql(&format!(
            "UPDATE {namespace}.{marker} SET workspace_id='{}'",
            Uuid::from_u128(999)
        ))
        .await;
        let result = f.store.install_empty_namespace().await;
        let tables: i64 = query(
            "SELECT count(*) AS n FROM pg_catalog.pg_class WHERE relnamespace=to_regnamespace($1)",
        )
        .bind(&f.schema)
        .fetch_one(&f.admin)
        .await
        .unwrap()
        .get("n");
        f.cleanup().await;
        assert_eq!(result, Err(ReviewDelegationStoreError::SqlOriginMismatch));
        assert_eq!(tables, 0);
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origins_reject_changed_namespace_and_relation_owners() {
    for (artifact, table) in [(false, None), (true, None)]
        .into_iter()
        .chain(TASK_TABLES.into_iter().map(|name| (false, Some(name))))
        .chain(ARTIFACT_TABLES.into_iter().map(|name| (true, Some(name))))
    {
        let f = Fixture::ready(3, true).await;
        let role = format!("review_owner_{}", Uuid::new_v4().simple());
        f.sql(&format!("CREATE ROLE {role} NOLOGIN")).await;
        let namespace = if artifact {
            &f.artifact_schema
        } else {
            &f.task_schema
        };
        let before = f.ledger_snapshot().await;
        let statement = match table {
            Some(table) => format!("ALTER TABLE {namespace}.{table} OWNER TO {role}"),
            None => format!("ALTER SCHEMA {namespace} OWNER TO {role}"),
        };
        f.sql(&statement).await;
        let result = f.store.issue(id(1), intent(1, 0)).await;
        let after = f.ledger_snapshot().await;
        // Only this freshly generated role owns these exclusively generated fixture objects.
        f.sql(&format!("DROP OWNED BY {role} CASCADE")).await;
        f.sql(&format!("DROP ROLE {role}")).await;
        f.cleanup().await;
        assert_eq!(
            result,
            Err(ReviewDelegationStoreError::SqlOriginMismatch),
            "{artifact} {table:?}"
        );
        assert_eq!(after, before);
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origins_reject_replaced_task_and_artifact_relations_with_identical_contents(
) {
    for (artifact, table) in TASK_TABLES
        .into_iter()
        .map(|name| (false, name))
        .chain(ARTIFACT_TABLES.into_iter().map(|name| (true, name)))
    {
        let f = Fixture::ready(3, true).await;
        let namespace = if artifact {
            &f.artifact_schema
        } else {
            &f.task_schema
        };
        let old = format!("{table}_original");
        let before = f.ledger_snapshot().await;
        f.sql(&format!("ALTER TABLE {namespace}.{table} RENAME TO {old}"))
            .await;
        f.sql(&format!(
            "CREATE TABLE {namespace}.{table} (LIKE {namespace}.{old} INCLUDING ALL)"
        ))
        .await;
        f.sql(&format!(
            "INSERT INTO {namespace}.{table} SELECT * FROM {namespace}.{old}"
        ))
        .await;
        let result = f.store.issue(id(1), intent(1, 0)).await;
        let after = f.ledger_snapshot().await;
        f.cleanup().await;
        assert_eq!(
            result,
            Err(ReviewDelegationStoreError::SqlOriginMismatch),
            "{table}"
        );
        assert_eq!(after, before);
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origins_reject_recreated_resource_namespaces_without_adoption() {
    for artifact in [false, true] {
        let f = Fixture::ready(3, true).await;
        let namespace = if artifact {
            &f.artifact_schema
        } else {
            &f.task_schema
        };
        let old = format!("{namespace}_original");
        let tables: &[&str] = if artifact {
            &ARTIFACT_TABLES
        } else {
            &TASK_TABLES
        };
        let before = f.ledger_snapshot().await;
        f.sql(&format!("ALTER SCHEMA {namespace} RENAME TO {old}"))
            .await;
        f.sql(&format!("CREATE SCHEMA {namespace}")).await;
        for table in tables {
            f.sql(&format!(
                "CREATE TABLE {namespace}.{table} (LIKE {old}.{table} INCLUDING ALL)"
            ))
            .await;
            f.sql(&format!(
                "INSERT INTO {namespace}.{table} SELECT * FROM {old}.{table}"
            ))
            .await;
        }
        let result = f.store.issue(id(1), intent(1, 0)).await;
        let after = f.ledger_snapshot().await;
        f.sql(&format!("DROP SCHEMA {old} CASCADE")).await;
        f.cleanup().await;
        assert_eq!(result, Err(ReviewDelegationStoreError::SqlOriginMismatch));
        assert_eq!(after, before);
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origins_reject_scope_version_shape_and_rls_drift_before_issue() {
    for artifact in [false, true] {
        for fault in ["scope", "version", "shape", "rls"] {
            let f = Fixture::ready(3, true).await;
            let (namespace, marker, table) = if artifact {
                (&f.artifact_schema, ARTIFACT_TABLES[0], ARTIFACT_TABLES[1])
            } else {
                (&f.task_schema, TASK_TABLES[0], TASK_TABLES[1])
            };
            let statement = match fault {
                "scope" => format!("UPDATE {namespace}.{marker} SET workspace_id='{}'", Uuid::from_u128(999)),
                "version" => format!("UPDATE {namespace}.{marker} SET version=99"),
                "shape" => format!("ALTER TABLE {namespace}.{marker} ALTER COLUMN version TYPE bigint USING version::bigint"),
                "rls" => format!("ALTER TABLE {namespace}.{table} ENABLE ROW LEVEL SECURITY"),
                _ => unreachable!(),
            };
            let before = f.ledger_snapshot().await;
            f.sql(&statement).await;
            let result = f.store.issue(id(1), intent(1, 0)).await;
            let after = f.ledger_snapshot().await;
            f.cleanup().await;
            assert_eq!(
                result,
                Err(ReviewDelegationStoreError::SqlOriginMismatch),
                "{artifact} {fault}"
            );
            assert_eq!(after, before);
        }
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origin_frozen_payload_rejects_semantically_equivalent_noncanonical_bytes(
) {
    let f = Fixture::ready(3, true).await;
    f.store.issue(id(1), intent(1, 0)).await.unwrap();
    // Appending whitespace preserves a JSON object's meaning but changes the frozen bytes.
    f.sql(&format!(
        "UPDATE {}.{} SET sql_origin_payload=sql_origin_payload || convert_to(' ','UTF8')",
        f.schema, LEDGER_TABLES[0]
    ))
    .await;
    let before = f.ledger_snapshot().await;
    let read = f.store.get(id(1), participant(1)).await;
    let issue = f.store.issue(id(2), intent(2, 0)).await;
    let revoke = f.store.revoke(id(1), participant(1), rev(1)).await;
    let after = f.ledger_snapshot().await;
    f.cleanup().await;
    assert_eq!(read, Err(ReviewDelegationStoreError::SqlOriginMismatch));
    assert_eq!(issue, Err(ReviewDelegationStoreError::SqlOriginMismatch));
    assert_eq!(revoke, Err(ReviewDelegationStoreError::SqlOriginMismatch));
    assert_eq!(after, before);
}
