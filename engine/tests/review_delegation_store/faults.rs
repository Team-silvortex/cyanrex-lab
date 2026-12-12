use super::{fixture::*, *};

async fn trigger(f: &Fixture, table: &str, event: &str, body: &str, deferred: bool) {
    f.sql("CREATE SEQUENCE synthetic_calls").await;
    f.sql(&format!("CREATE FUNCTION synthetic_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM nextval('{}.synthetic_calls'); {body} END $$", f.schema)).await;
    let create = if deferred {
        format!("CREATE CONSTRAINT TRIGGER synthetic_fault AFTER {event} ON {table} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION synthetic_fault()")
    } else {
        format!("CREATE TRIGGER synthetic_fault BEFORE {event} ON {table} FOR EACH ROW EXECUTE FUNCTION synthetic_fault()")
    };
    f.sql(&create).await;
}

async fn fired(f: &Fixture) -> bool {
    query("SELECT is_called FROM synthetic_calls")
        .fetch_one(&f.pool)
        .await
        .unwrap()
        .get("is_called")
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_suppression_and_tamper_roll_back_exact_ledger() {
    for (table, event, revoke_case, body) in [
        (HEADS, "INSERT", false, "RETURN NULL;".to_owned()),
        (CHANGES, "INSERT", false, "RETURN NULL;".to_owned()),
        (HEADS, "UPDATE", true, "RETURN NULL;".to_owned()),
        (CHANGES, "INSERT", true, "RETURN NULL;".to_owned()),
        (
            HEADS,
            "INSERT",
            false,
            "NEW.task_revision:=NEW.task_revision+1; RETURN NEW;".to_owned(),
        ),
        (
            CHANGES,
            "INSERT",
            false,
            format!(
                "NEW.actor_account_id:='{}'; RETURN NEW;",
                participant_for(scope(), 9).account_id()
            ),
        ),
        (
            CHANGES,
            "INSERT",
            false,
            "NEW.intent_payload:=convert_to('{}','UTF8'); RETURN NEW;".to_owned(),
        ),
    ] {
        let f = Fixture::ready(8).await;
        if revoke_case {
            f.store.issue(id(1), intent(1, 0)).await.unwrap();
        }
        trigger(&f, table, event, &body, false).await;
        let before = f.snapshot().await;
        let result = if revoke_case {
            f.store
                .revoke(id(1), owner(), revision(1))
                .await
                .map(|row| row.unwrap())
        } else {
            f.store.issue(id(1), intent(1, 0)).await
        };
        let after = f.snapshot().await;
        let reached = fired(&f).await;
        f.cleanup().await;
        assert!(reached, "synthetic target not reached: {table} {event}");
        assert_eq!(result, Err(ReviewDelegationStoreError::InvalidRecord));
        assert_eq!(after, before);
    }
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_deferred_failures_and_foreign_delta_roll_back_exactly() {
    for (deferred, foreign_delta) in [(false, true), (true, true), (false, false), (true, false)] {
        let f = Fixture::ready(8).await;
        f.store.issue(id(2), intent(2, 0)).await.unwrap();
        let body = if foreign_delta {
            format!("UPDATE {}.{HEADS} SET intent_payload=convert_to('{{}}','UTF8') WHERE delegation_id='{}'; RETURN NEW;", f.schema, id(2))
        } else {
            "RAISE EXCEPTION 'synthetic fixed failure';".to_owned()
        };
        trigger(&f, CHANGES, "INSERT", &body, deferred).await;
        let before = f.snapshot().await;
        let result = f.store.issue(id(1), intent(1, 0)).await;
        let after = f.snapshot().await;
        let reached = fired(&f).await;
        f.cleanup().await;
        assert!(reached);
        assert_eq!(
            result,
            Err(if foreign_delta {
                ReviewDelegationStoreError::InvalidRecord
            } else {
                ReviewDelegationStoreError::StorageUnavailable
            })
        );
        assert_eq!(after, before);
    }
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_physical_namespace_replacement_after_write_is_not_adopted() {
    let f = Fixture::ready(8).await;
    let replacement = format!("{}_original", f.schema);
    let mut body = format!(
        "ALTER SCHEMA {} RENAME TO {replacement}; CREATE SCHEMA {};",
        f.schema, f.schema
    );
    for table in [MARKER, HEADS, CHANGES] {
        body.push_str(&format!("CREATE TABLE {}.{table} (LIKE {replacement}.{table} INCLUDING ALL); INSERT INTO {}.{table} SELECT * FROM {replacement}.{table};", f.schema, f.schema));
    }
    body.push_str(&format!(
        "PERFORM set_config('search_path','{}',true); RETURN NEW;",
        f.schema
    ));
    trigger(&f, CHANGES, "INSERT", &body, false).await;
    let before = f.snapshot().await;
    let result = f.store.issue(id(1), intent(1, 0)).await;
    let after = f.snapshot().await;
    let stray: bool = query("SELECT to_regnamespace($1) IS NOT NULL AS present")
        .bind(&replacement)
        .fetch_one(&f.admin)
        .await
        .unwrap()
        .get("present");
    let sequence_schema = if stray { &replacement } else { &f.schema };
    let reached: bool = query(&format!(
        "SELECT is_called FROM {sequence_schema}.synthetic_calls"
    ))
    .fetch_one(&f.admin)
    .await
    .unwrap()
    .get("is_called");
    // Successful adoption would leave our renamed fixture schema; remove only this exact name.
    if stray {
        query(&format!("DROP SCHEMA {replacement} CASCADE"))
            .execute(&f.admin)
            .await
            .unwrap();
    }
    f.cleanup().await;
    assert!(reached);
    assert!(
        result.is_err(),
        "an equivalent replacement namespace is not the original installation"
    );
    assert_eq!(after, before);
    assert!(!stray);
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_write_restores_sync_commit_before_deferred_confirmation() {
    let f = Fixture::ready(8).await;
    trigger(
        &f,
        HEADS,
        "INSERT",
        "PERFORM set_config('synchronous_commit','off',true); RETURN NEW;",
        false,
    )
    .await;
    f.sql("CREATE FUNCTION require_sync() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF current_setting('synchronous_commit') <> 'on' THEN RAISE EXCEPTION 'synthetic async commit'; END IF; RETURN NEW; END $$").await;
    f.sql(&format!("CREATE CONSTRAINT TRIGGER require_sync AFTER INSERT ON {CHANGES} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION require_sync()")).await;
    let result = f.store.issue(id(1), intent(1, 0)).await;
    let observed = f.store.get(id(1), owner()).await;
    let reached = fired(&f).await;
    f.cleanup().await;
    assert!(reached);
    assert_eq!(observed.unwrap(), Some(result.unwrap()));
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_valid_foreign_policy_delta_is_rejected_before_commit() {
    for deferred in [false, true] {
        let f = Fixture::ready(8).await;
        let original = f.store.issue(id(2), intent(2, 0)).await.unwrap();
        let mut supplied = serde_json::to_value(intent(2, 0)).unwrap();
        supplied["policy"]["version"] = serde_json::json!(2);
        let changed =
            TaskReviewDelegationIntent::from_json(&serde_json::to_vec(&supplied).unwrap()).unwrap();
        let encode = |value: &TaskReviewDelegationIntent| -> String {
            serde_json::to_vec(value)
                .unwrap()
                .iter()
                .map(|byte| format!("{byte:02x}"))
                .collect()
        };
        let delta = format!("UPDATE {}.{HEADS} SET intent_payload=decode('{}','hex') WHERE delegation_id='{}'; UPDATE {}.{CHANGES} SET intent_payload=decode('{}','hex') WHERE delegation_id='{}';", f.schema, encode(&changed), id(2), f.schema, encode(&changed), id(2));
        // Positive control: matching complete valid records remain readable; only policy differs.
        for statement in delta.split(';').map(str::trim).filter(|s| !s.is_empty()) {
            f.sql(statement).await;
        }
        let valid_delta = f.store.get(id(2), owner()).await;
        for table in [HEADS, CHANGES] {
            f.sql(&format!(
                "UPDATE {table} SET intent_payload=decode('{}','hex') WHERE delegation_id='{}'",
                encode(original.intent()),
                id(2)
            ))
            .await;
        }
        let body = format!("{delta} RETURN NEW;");
        trigger(&f, CHANGES, "INSERT", &body, deferred).await;
        let before = f.snapshot().await;
        let result = f.store.issue(id(1), intent(1, 0)).await;
        let after = f.snapshot().await;
        let reached = fired(&f).await;
        let retained = f.store.get(id(2), owner()).await;
        f.cleanup().await;
        assert_eq!(valid_delta.unwrap().unwrap().intent(), &changed);
        assert_ne!(changed.policy(), original.intent().policy());
        assert!(reached);
        assert_eq!(result, Err(ReviewDelegationStoreError::InvalidRecord));
        assert_eq!(after, before);
        assert_eq!(retained.unwrap(), Some(original));
    }
}
