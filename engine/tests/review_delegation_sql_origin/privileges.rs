use super::{fixture::*, *};

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origins_issue_with_metadata_only_privileges_and_keep_original_search_path(
) {
    let f = Fixture::ready(3, true).await;
    let role = format!("review_origin_role_{}", Uuid::new_v4().simple());
    f.sql(&format!("CREATE ROLE {role} NOLOGIN")).await;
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
    f.sql(&format!(
        "GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO {role}"
    ))
    .await;
    // A trigger observes the caller's actual path during its original mutation.
    f.sql(&format!("CREATE FUNCTION {}.require_path() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF current_setting('search_path') <> '{}' THEN RAISE EXCEPTION 'synthetic unexpected path'; END IF; RETURN NEW; END $$", f.schema, f.schema)).await;
    f.sql(&format!("CREATE TRIGGER require_path BEFORE INSERT ON {}.{} FOR EACH ROW EXECUTE FUNCTION {}.require_path()", f.schema, LEDGER_TABLES[1], f.schema)).await;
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
    let no_task_read: bool =
        query("SELECT NOT has_table_privilege(current_user,$1,'SELECT') AS denied")
            .bind(format!("{}.{}", f.task_schema, TASK_TABLES[1]))
            .fetch_one(&pool)
            .await
            .unwrap()
            .get("denied");
    let no_artifact_read: bool =
        query("SELECT NOT has_table_privilege(current_user,$1,'SELECT') AS denied")
            .bind(format!("{}.{}", f.artifact_schema, ARTIFACT_TABLES[2]))
            .fetch_one(&pool)
            .await
            .unwrap()
            .get("denied");
    let store = ReviewDelegationStore::new_with_sql_origins(
        pool.clone(),
        scope(),
        f.installation,
        &f.schema,
        8,
        f.origins.mapping(true),
    )
    .unwrap();
    let result = store.issue(id(1), intent(1, 1)).await;
    let read = store.get(id(1), participant(1)).await;
    let path: String = query("SELECT current_setting('search_path') AS path")
        .fetch_one(&pool)
        .await
        .unwrap()
        .get("path");
    let expected_path = f.schema.clone();
    pool.close().await;
    f.sql(&format!("DROP OWNED BY {role}")).await;
    f.sql(&format!("DROP ROLE {role}")).await;
    f.cleanup().await;
    assert!(no_task_read && no_artifact_read);
    assert_eq!(read.unwrap(), Some(result.unwrap()));
    assert_eq!(path, expected_path);
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origins_preserve_read_only_pool_policy_for_bound_writes() {
    let f = Fixture::ready(3, true).await;
    let before = f.ledger_snapshot().await;
    let selected = f.schema.clone();
    let pool = PgPoolOptions::new().max_connections(1).after_connect(move |connection, _| {
        let schema = selected.clone();
        Box::pin(async move {
            query("SELECT set_config('search_path',$1,false),set_config('default_transaction_read_only','on',false)")
                .bind(schema).execute(connection).await?;
            Ok(())
        })
    }).connect(&f.url).await.unwrap();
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
    let after = f.ledger_snapshot().await;
    let read_only: String = query("SHOW default_transaction_read_only")
        .fetch_one(&pool)
        .await
        .unwrap()
        .get(0);
    pool.close().await;
    f.cleanup().await;
    assert_eq!(result, Err(ReviewDelegationStoreError::StorageUnavailable));
    assert_eq!(read_only, "on");
    assert_eq!(after, before);
}
