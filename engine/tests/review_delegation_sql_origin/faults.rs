use super::{fixture::*, *};

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origin_immediate_and_deferred_drift_roll_back_the_original_ledger() {
    for deferred in [false, true] {
        for replace_relation in [false, true] {
            let f = Fixture::ready(3, true).await;
            let before = f.ledger_snapshot().await;
            f.sql(&format!("CREATE SEQUENCE {}.origin_fault_calls", f.schema))
                .await;
            let body = if replace_relation {
                format!("ALTER TABLE {}.{} RENAME TO original_marker; CREATE TABLE {}.{} (LIKE {}.original_marker INCLUDING ALL); INSERT INTO {}.{} SELECT * FROM {}.original_marker;", f.task_schema, TASK_TABLES[0], f.task_schema, TASK_TABLES[0], f.task_schema, f.task_schema, TASK_TABLES[0], f.task_schema)
            } else {
                format!(
                    "UPDATE {}.{} SET workspace_id='{}';",
                    f.task_schema,
                    TASK_TABLES[0],
                    Uuid::from_u128(999)
                )
            };
            f.sql(&format!("CREATE FUNCTION {}.origin_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM nextval('{}.origin_fault_calls'); {body} RETURN NEW; END $$", f.schema, f.schema)).await;
            let trigger = if deferred {
                format!("CREATE CONSTRAINT TRIGGER origin_fault AFTER INSERT ON {}.{} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION {}.origin_fault()", f.schema, LEDGER_TABLES[2], f.schema)
            } else {
                format!("CREATE TRIGGER origin_fault BEFORE INSERT ON {}.{} FOR EACH ROW EXECUTE FUNCTION {}.origin_fault()", f.schema, LEDGER_TABLES[2], f.schema)
            };
            f.sql(&trigger).await;
            let result = f.store.issue(id(1), intent(1, 0)).await;
            let after = f.ledger_snapshot().await;
            let reached: bool = query(&format!(
                "SELECT is_called FROM {}.origin_fault_calls",
                f.schema
            ))
            .fetch_one(&f.admin)
            .await
            .unwrap()
            .get("is_called");
            let original = capture_origins(&f.admin, &f.task_schema, &f.artifact_schema, 3).await;
            let source_workspace: Uuid = query(&format!(
                "SELECT workspace_id FROM {}.{}",
                f.task_schema, TASK_TABLES[0]
            ))
            .fetch_one(&f.admin)
            .await
            .unwrap()
            .get("workspace_id");
            let expected_relations = f.origins.task_relations;
            f.cleanup().await;
            assert!(reached, "origin fault did not execute: deferred={deferred}");
            assert_eq!(result, Err(ReviewDelegationStoreError::SqlOriginMismatch));
            assert_eq!(after, before);
            assert_eq!(original.task_relations, expected_relations);
            assert_eq!(source_workspace, scope().workspace_id.as_uuid());
        }
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_sql_origin_mapping_cannot_be_rewritten_by_a_deferred_ledger_trigger() {
    let a = Fixture::ready(3, true).await;
    let b = Fixture::ready(3, true).await;
    let before = a.ledger_snapshot().await;
    a.sql(&format!("CREATE SEQUENCE {}.origin_fault_calls", a.schema))
        .await;
    a.sql(&format!("CREATE FUNCTION {}.replace_origin() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM nextval('{}.origin_fault_calls'); UPDATE {}.{} SET sql_origin_payload=(SELECT sql_origin_payload FROM {}.{}); RETURN NEW; END $$", a.schema, a.schema, a.schema, LEDGER_TABLES[0], b.schema, LEDGER_TABLES[0])).await;
    a.sql(&format!("CREATE CONSTRAINT TRIGGER replace_origin AFTER INSERT ON {}.{} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION {}.replace_origin()", a.schema, LEDGER_TABLES[2], a.schema)).await;
    let result = a.store.issue(id(1), intent(1, 0)).await;
    let after = a.ledger_snapshot().await;
    let reached: bool = query(&format!(
        "SELECT is_called FROM {}.origin_fault_calls",
        a.schema
    ))
    .fetch_one(&a.admin)
    .await
    .unwrap()
    .get("is_called");
    a.cleanup().await;
    b.cleanup().await;
    assert!(reached);
    assert_eq!(result, Err(ReviewDelegationStoreError::SqlOriginMismatch));
    assert_eq!(after, before);
}
