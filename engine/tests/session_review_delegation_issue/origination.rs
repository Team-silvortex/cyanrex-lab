use super::{fixture::*, *};
use std::os::unix::fs::DirBuilderExt;

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_issue_pins_task_acceptance_schema() {
    let f = Fixture::ready().await;
    let intent = f.intent(&f.create(vec![]).await.task);
    let key = id();
    let marker = query(
        "SELECT acceptances_oid = 'collaboration_task_acceptances'::regclass::oid::bigint
         FROM collaboration_review_delegation_schema",
    )
    .fetch_one(&f.ledger)
    .await
    .unwrap();
    assert!(marker.get::<bool, _>(0));
    f.sql("ALTER TABLE collaboration_task_acceptances RENAME TO original_acceptances")
        .await;
    f.sql(
        "CREATE TABLE collaboration_task_acceptances (LIKE original_acceptances INCLUDING ALL,
         FOREIGN KEY (delegation_id) REFERENCES collaboration_delegated_reviews(delegation_id),
         FOREIGN KEY (review_id) REFERENCES collaboration_delegated_reviews(review_id))",
    )
    .await;
    assert!(f.issue(key, intent.clone()).await.is_err());
    f.sql("DROP TABLE collaboration_task_acceptances").await;
    f.sql("ALTER TABLE original_acceptances RENAME TO collaboration_task_acceptances")
        .await;

    // Each individual key must match even if every column and relation OID still matches.
    for (name, wrong, correct) in [
        (
            "pkey",
            "PRIMARY KEY(task_revision,task_id)",
            "PRIMARY KEY(task_id,task_revision)",
        ),
        (
            "review_id_key",
            "UNIQUE(review_id,task_id)",
            "UNIQUE(review_id)",
        ),
        (
            "delegation_id_key",
            "UNIQUE(delegation_id,task_id)",
            "UNIQUE(delegation_id)",
        ),
        (
            "review_id_fkey",
            "FOREIGN KEY(review_id) REFERENCES collaboration_delegated_reviews(delegation_id)",
            "FOREIGN KEY(review_id) REFERENCES collaboration_delegated_reviews(review_id)",
        ),
        (
            "delegation_id_fkey",
            "FOREIGN KEY(delegation_id) REFERENCES collaboration_review_delegations(delegation_id)",
            "FOREIGN KEY(delegation_id) REFERENCES collaboration_delegated_reviews(delegation_id)",
        ),
    ] {
        let table = "collaboration_task_acceptances";
        let drop_key = format!("ALTER TABLE {table} DROP CONSTRAINT {table}_{name}");
        let add_key = format!("ALTER TABLE {table} ADD CONSTRAINT {table}_{name}");
        f.sql(&drop_key).await;
        f.sql(&format!("{add_key} {wrong}")).await;
        assert!(f.issue(key, intent.clone()).await.is_err(), "{name}");
        f.sql(&drop_key).await;
        f.sql(&format!("{add_key} {correct}")).await;
    }
    assert_eq!(f.counts().await, (0, 0));
    let issued = f.issue(key, intent).await.unwrap();
    assert_eq!(f.get(key).await, Some(issued));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_issue_pins_delegated_review_schema() {
    let f = Fixture::ready().await;
    let intent = f.intent(&f.create(vec![]).await.task);
    let key = id();
    let current = query(
        "SELECT reviews_oid = 'collaboration_delegated_reviews'::regclass::oid::bigint
         FROM collaboration_review_delegation_schema",
    )
    .fetch_one(&f.ledger)
    .await
    .unwrap();
    assert!(current.get::<bool, _>(0));

    // A replacement with matching columns and keys is still a different installation.
    f.sql("ALTER TABLE collaboration_delegated_reviews RENAME TO original_reviews")
        .await;
    f.sql(
        "CREATE TABLE collaboration_delegated_reviews (LIKE original_reviews INCLUDING ALL,
        FOREIGN KEY (delegation_id) REFERENCES collaboration_review_delegations)",
    )
    .await;
    assert!(f.issue(key, intent.clone()).await.is_err());
    f.sql("DROP TABLE collaboration_delegated_reviews").await;
    f.sql("ALTER TABLE original_reviews RENAME TO collaboration_delegated_reviews")
        .await;

    // The original OID alone does not establish review identity uniqueness.
    f.sql("ALTER TABLE collaboration_task_acceptances DROP CONSTRAINT collaboration_task_acceptances_review_id_fkey").await;
    f.sql("ALTER TABLE collaboration_delegated_reviews DROP CONSTRAINT collaboration_delegated_reviews_review_id_key").await;
    f.sql("ALTER TABLE collaboration_delegated_reviews ADD UNIQUE (review_id, delegation_id)")
        .await;
    // Keep the referencing key valid with just an index while testing the missing constraint.
    f.sql("CREATE UNIQUE INDEX review_id_index ON collaboration_delegated_reviews(review_id)")
        .await;
    f.sql("ALTER TABLE collaboration_task_acceptances ADD FOREIGN KEY(review_id) REFERENCES collaboration_delegated_reviews(review_id)").await;
    assert!(f.issue(key, intent.clone()).await.is_err());
    assert_eq!(f.counts().await, (0, 0));
    f.sql("ALTER TABLE collaboration_delegated_reviews ADD UNIQUE USING INDEX review_id_index")
        .await;
    let issued = f.issue(key, intent).await.unwrap();
    assert_eq!(f.get(key).await, Some(issued));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_issue_isolates_untrusted_ledger_and_copied_rows() {
    let f = Fixture::ready().await;
    let source = &f.auth.source;
    let task = f.create(vec![]).await;
    let intent = f.intent(&task.task);
    let old_namespace = format!("review_old_{}", Uuid::new_v4().simple());
    f.sql(&format!("CREATE SCHEMA {old_namespace}")).await;
    let old_pool = input_fixture::pool_for(&old_namespace).await;
    let mapping = f.origins(3).await.mapping(true);
    // Even installation ID, scope, participants, resources and validity all agree.
    let old = |pool, namespace: &str| {
        ReviewDelegationStore::new_with_sql_origins(
            pool,
            scope(),
            f.installation,
            namespace,
            8,
            mapping.clone(),
        )
        .unwrap()
    };
    let old_store = old(old_pool.clone(), &old_namespace);
    old_store.install_empty_namespace().await.unwrap();
    let key = id();
    let claim = old_store.issue(key, intent.clone()).await.unwrap();
    let misplaced = source
        .review_delegation_issue_workspace(
            f.installation,
            &old_namespace,
            8,
            f.workspace_for(3, None).await,
        )
        .await
        .unwrap();
    assert!(source
        .install_session_review_delegation_ledger(&misplaced)
        .await
        .is_err());
    let token = &f.auth.learner_token;
    let legacy = source
        .review_delegation_metadata_workspace(
            scope(),
            f.installation,
            &old_namespace,
            8,
            mapping.clone(),
        )
        .unwrap();
    assert!(matches!(
        source
            .read_session_review_delegation_outbox(token, &legacy, &[])
            .await,
        Err(MetadataError::Store(
            ReviewDelegationStoreError::UnsupportedSchema
        ))
    ));
    assert!(source
        .read_session_review_delegation_outbox(token, misplaced.metadata(), &[])
        .await
        .is_err());
    assert!(source
        .get_session_review_delegation_metadata(token, misplaced.metadata(), key)
        .await
        .is_err());
    assert!(source
        .issue_session_review_delegation(token, &misplaced, id(), intent.clone())
        .await
        .is_err());
    assert_eq!(old_store.get(key, f.owner).await.unwrap(), Some(claim));
    let unbound = old(f.ledger.clone(), &f.namespace);
    assert!(unbound.issue(key, intent.clone()).await.is_err());
    assert_eq!(f.counts().await, (0, 0));

    // Copy a complete and internally consistent old history without changing the new marker.
    for table in [HEADS, CHANGES] {
        f.sql(&format!(
            "INSERT INTO {table} SELECT * FROM {old_namespace}.{table}"
        ))
        .await;
    }
    assert_eq!(f.counts().await, (1, 1));
    let workspace = f.issue_workspace.metadata();
    assert!(source
        .read_session_review_delegation_outbox(token, workspace, &[])
        .await
        .is_err());
    assert!(source
        .get_session_review_delegation_metadata(token, workspace, key)
        .await
        .is_err());
    assert!(source
        .revoke_session_review_delegation_metadata(token, workspace, key, origins::rev(1))
        .await
        .is_err());
    assert!(f.issue(id(), intent.clone()).await.is_err());
    assert_eq!(f.counts().await, (1, 1));
    for table in [CHANGES, HEADS] {
        f.sql(&format!("DELETE FROM {table}")).await;
    }
    let issued = f.issue(key, intent).await.unwrap();
    assert!(unbound.get(key, f.owner).await.is_err());
    assert!(unbound
        .revoke(key, f.owner, issued.revision())
        .await
        .is_err());
    assert_eq!(f.get(key).await, Some(issued));
    old_pool.close().await;
    f.sql(&format!("DROP SCHEMA {old_namespace} CASCADE")).await;
    f.cleanup().await;
}

async fn check_replacement(f: &Fixture, preflight: Workspace, task: &TaskSnapshot) {
    // A standalone observation of the new installation is valid. Neither an original handle
    // nor a fresh observation may authorize against the old ledger while this change persists.
    let intent = f.intent(task);
    f.check(&preflight, &intent).await.unwrap();
    let source = &f.auth.source;
    let fresh = source
        .review_delegation_issue_workspace(f.installation, &f.namespace, 8, preflight)
        .await
        .unwrap();
    assert!(fresh.binding() != f.issue_workspace.binding());
    for workspace in [&f.issue_workspace, &fresh] {
        assert!(source
            .issue_session_review_delegation(&f.auth.learner_token, workspace, id(), intent.clone())
            .await
            .is_err());
    }
    assert_eq!(f.counts().await, (0, 0));
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_issue_rejects_replaced_source() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await.task;
    let auth = &f.auth.base;
    auth.sql("ALTER TABLE collaboration_auth_source_schema RENAME TO prior_marker")
        .await;
    auth.sql("CREATE TABLE collaboration_auth_source_schema (LIKE prior_marker INCLUDING ALL)")
        .await;
    auth.sql("INSERT INTO collaboration_auth_source_schema SELECT * FROM prior_marker")
        .await;
    check_replacement(&f, f.workspace_for(3, None).await, &task).await;
    auth.sql("DROP TABLE collaboration_auth_source_schema")
        .await;
    auth.sql("ALTER TABLE prior_marker RENAME TO collaboration_auth_source_schema")
        .await;
    let key = id();
    let issued = f.issue(key, f.intent(&task)).await.unwrap();
    assert_eq!(f.get(key).await, Some(issued));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_issue_rejects_reopened_replacement_root() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await.task;
    let saved = f.directory.with_extension("original");
    fs::rename(&f.directory, &saved).unwrap();
    fs::DirBuilder::new()
        .mode(0o700)
        .create(&f.directory)
        .unwrap();
    let source = &f.auth.source;
    let workspace = source
        .open_artifact_workspace(&f.artifact_schema, scope(), &f.directory)
        .unwrap();
    let preflight = source
        .review_delegation_preflight_workspace(
            scope(),
            f.origins(3).await.mapping(true),
            Some(workspace),
            policy(),
            None,
        )
        .unwrap();
    check_replacement(&f, preflight, &task).await;
    fs::remove_dir(&f.directory).unwrap();
    fs::rename(saved, &f.directory).unwrap();
    let key = id();
    let issued = f.issue(key, f.intent(&task)).await.unwrap();
    assert_eq!(f.get(key).await, Some(issued));
    f.cleanup().await;
}
