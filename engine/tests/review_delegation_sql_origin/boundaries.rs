use super::{fixture::*, *};

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origins_denied_cluster_identity_permission_never_falls_back() {
    let raw =
        std::env::var("CYANREX_TEST_DATABASE_URL").expect("explicit disposable database required");
    let mut isolated = reqwest::Url::parse(&raw)
        .unwrap_or_else(|_| panic!("invalid explicit disposable database URL"));
    assert!(matches!(isolated.scheme(), "postgres" | "postgresql"));
    // A query-level database selector must not override the fresh owned database path.
    let retained: Vec<(String, String)> = isolated
        .query_pairs()
        .filter(|(key, _)| !matches!(key.to_ascii_lowercase().as_str(), "database" | "dbname"))
        .map(|(key, value)| (key.into_owned(), value.into_owned()))
        .collect();
    isolated.set_query(None);
    if !retained.is_empty() {
        isolated.query_pairs_mut().extend_pairs(retained);
    }
    let database = format!("review_denied_db_{}", Uuid::new_v4().simple());
    isolated.set_path(&format!("/{database}"));
    let base = PgPoolOptions::new()
        .max_connections(1)
        .connect(&raw)
        .await
        .unwrap_or_else(|_| panic!("explicit disposable administrator unavailable"));
    query(&format!("CREATE DATABASE {database}"))
        .execute(&base)
        .await
        .unwrap_or_else(|_| panic!("could not create isolated permission fixture database"));
    let f = Fixture::with_url(isolated.into(), 3, true).await;
    let selected: bool = query("SELECT pg_catalog.current_database()=$1 AS selected")
        .bind(&database)
        .fetch_one(&f.admin)
        .await
        .unwrap()
        .get("selected");
    if !selected {
        f.cleanup().await;
        query(&format!("DROP DATABASE {database}"))
            .execute(&base)
            .await
            .unwrap();
        base.close().await;
        panic!("permission fixture must select its own database");
    }
    if let Err(error) = f.store.install_empty_namespace().await {
        f.cleanup().await;
        query(&format!("DROP DATABASE {database}"))
            .execute(&base)
            .await
            .unwrap();
        base.close().await;
        panic!("isolated origin installer failed: {error:?}");
    }
    // Function ACLs are database-local. Never change PUBLIC grants in the supplied base database.
    f.sql("REVOKE EXECUTE ON FUNCTION pg_catalog.pg_control_system() FROM PUBLIC")
        .await;
    let before = f.ledger_snapshot().await;
    let role = format!("review_denied_{}", Uuid::new_v4().simple());
    f.sql(&format!("CREATE ROLE {role} NOLOGIN NOSUPERUSER NOINHERIT"))
        .await;
    for namespace in [&f.schema, &f.task_schema, &f.artifact_schema] {
        f.sql(&format!("GRANT USAGE ON SCHEMA {namespace} TO {role}"))
            .await;
    }
    f.sql(&format!(
        "GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA {} TO {role}",
        f.schema
    ))
    .await;
    f.sql(&format!(
        "GRANT SELECT ON {}.{},{}.{} TO {role}",
        f.task_schema, TASK_TABLES[0], f.artifact_schema, ARTIFACT_TABLES[0]
    ))
    .await;
    let selected_role = role.clone();
    let selected_schema = f.schema.clone();
    let pool = PgPoolOptions::new()
        .max_connections(1)
        .after_connect(move |connection, _| {
            let role = selected_role.clone();
            let schema = selected_schema.clone();
            Box::pin(async move {
                query(&format!("SET ROLE {role}"))
                    .execute(&mut *connection)
                    .await?;
                query("SELECT set_config('search_path',$1,false)")
                    .bind(schema)
                    .execute(connection)
                    .await?;
                Ok(())
            })
        })
        .connect(&f.url)
        .await
        .unwrap();
    let denied: bool = query("SELECT NOT has_function_privilege(current_user,'pg_catalog.pg_control_system()','EXECUTE') AS denied")
        .fetch_one(&pool).await.unwrap().get("denied");
    let store = ReviewDelegationStore::new_with_sql_origins(
        pool.clone(),
        scope(),
        f.installation,
        &f.schema,
        8,
        f.origins.mapping(true),
    )
    .unwrap();
    let issue = store.issue(id(1), intent(1, 0)).await;
    let read = store.get(id(1), participant(1)).await;
    let revoke = store.revoke(id(1), participant(1), rev(1)).await;
    let after = f.ledger_snapshot().await;
    pool.close().await;
    f.sql(&format!("DROP OWNED BY {role}")).await;
    f.sql(&format!("DROP ROLE {role}")).await;
    f.cleanup().await;
    query(&format!("DROP DATABASE {database}"))
        .execute(&base)
        .await
        .unwrap();
    base.close().await;
    assert!(
        denied,
        "synthetic role must have no cluster identity permission"
    );
    assert_eq!(issue, Err(ReviewDelegationStoreError::StorageUnavailable));
    assert_eq!(read, Err(ReviewDelegationStoreError::StorageUnavailable));
    assert_eq!(revoke, Err(ReviewDelegationStoreError::StorageUnavailable));
    assert_eq!(after, before);
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origins_reserved_plan_collision_preserves_the_original_plan_and_ledger(
) {
    const PLAN: &str = "cyanrex_review_delegation_sql_origins_v1";
    let f = Fixture::ready(3, true).await;
    let before = f.ledger_snapshot().await;
    let selected = f.schema.clone();
    let pool = PgPoolOptions::new()
        .max_connections(1)
        .after_connect(move |connection, _| {
            let schema = selected.clone();
            Box::pin(async move {
                query("SELECT set_config('search_path',$1,false)")
                    .bind(schema)
                    .execute(connection)
                    .await?;
                Ok(())
            })
        })
        .connect(&f.url)
        .await
        .unwrap();
    query(&format!("PREPARE {PLAN} AS SELECT 17"))
        .execute(&pool)
        .await
        .unwrap();
    let existed: bool = query(
        "SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_prepared_statements WHERE name=$1) AS present",
    )
    .bind(PLAN)
    .fetch_one(&pool)
    .await
    .unwrap()
    .get("present");
    let store = ReviewDelegationStore::new_with_sql_origins(
        pool.clone(),
        scope(),
        f.installation,
        &f.schema,
        8,
        f.origins.mapping(true),
    )
    .unwrap();
    let result = store.issue(id(1), intent(1, 0)).await;
    let retained: bool = query(
        "SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_prepared_statements WHERE name=$1) AS present",
    )
    .bind(PLAN)
    .fetch_one(&pool)
    .await
    .unwrap()
    .get("present");
    let after = f.ledger_snapshot().await;
    pool.close().await;
    f.cleanup().await;
    assert!(existed && retained);
    assert_eq!(result, Err(ReviewDelegationStoreError::StorageUnavailable));
    assert_eq!(after, before);
}
