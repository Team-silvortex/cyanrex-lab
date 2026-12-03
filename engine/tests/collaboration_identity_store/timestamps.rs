use super::*;
use cyanrex_engine::timestamp::UtcTimestamp;
use sqlx_postgres::PgPool;

const BAD_TIMES: [&str; 3] = ["infinity", "-infinity", "262143-01-01 00:00:00+00"];

async fn state(f: &Fixture) -> Vec<String> {
    pool_state(&f.pool).await
}

async fn pool_state(pool: &PgPool) -> Vec<String> {
    let mut result = Vec::new();
    for table in [
        "collaboration_identity_schema",
        "collaboration_authorities",
        "collaboration_workspaces",
        "collaboration_legacy_workspaces",
        "collaboration_principals",
        "collaboration_legacy_identities",
    ] {
        result.push(
            query(&format!(
                "SELECT COALESCE(string_agg(md5(row_to_json(t)::text), ','
            ORDER BY md5(row_to_json(t)::text)), '') AS state FROM {table} t"
            ))
            .fetch_one(pool)
            .await
            .unwrap()
            .get("state"),
        );
    }
    result
}

async fn hits(pool: &PgPool, sequence: &str) -> i64 {
    assert!(matches!(
        sequence,
        "retirement_sample_hits" | "retirement_update_hits"
    ));
    query(&format!(
        "SELECT CASE WHEN is_called THEN last_value ELSE 0 END AS n FROM {sequence}"
    ))
    .fetch_one(pool)
    .await
    .unwrap()
    .get("n")
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_identity_owned_retirement_samples_statement_once_and_rejects_finite_rewrites() {
    let f = Fixture::ready().await;
    let original = f.bind().await;
    let other_name: LegacyUsername = "finite-retirement".parse().unwrap();
    let other_account = id();
    let other = f
        .store
        .bind_legacy_account(scope(), &other_name, other_account)
        .await
        .unwrap();
    // Test-only instrumentation, not a public clock override: interpose only this owned pool's
    // unqualified SQL function. Its value still comes from PostgreSQL's real statement clock;
    // no HOME, role, global setting, production SQL or shared fixture is changed.
    let path = format!("{},pg_catalog", f.schema);
    let pool = PgPoolOptions::new()
        .max_connections(4)
        .after_connect(move |connection, _| {
            let path = path.clone();
            Box::pin(async move {
                query("SELECT set_config('search_path', $1, false)")
                    .bind(path)
                    .execute(connection)
                    .await?;
                Ok(())
            })
        })
        .connect(&std::env::var("CYANREX_TEST_DATABASE_URL").unwrap())
        .await
        .unwrap();
    let owned_pool = pool.clone();
    let outcome = tokio::spawn(async move {
        query("CREATE SEQUENCE retirement_sample_hits").execute(&pool).await.unwrap();
        query("CREATE SEQUENCE retirement_update_hits").execute(&pool).await.unwrap();
        query("CREATE TABLE retirement_samples (value TIMESTAMPTZ NOT NULL)").execute(&pool).await.unwrap();
        query("CREATE TABLE retirement_override (value TIMESTAMPTZ NOT NULL)").execute(&pool).await.unwrap();
        query("CREATE FUNCTION statement_timestamp() RETURNS timestamptz LANGUAGE plpgsql AS $$
            DECLARE at timestamptz := pg_catalog.statement_timestamp(); BEGIN
            PERFORM nextval('retirement_sample_hits'); INSERT INTO retirement_samples VALUES (at);
            RETURN at; END $$").execute(&pool).await.unwrap();
        query("CREATE FUNCTION observe_retirement_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            PERFORM nextval('retirement_update_hits');
            IF EXISTS (SELECT 1 FROM retirement_override) THEN
                NEW.retired_at = (SELECT value FROM retirement_override); END IF; RETURN NEW; END $$")
            .execute(&pool).await.unwrap();
        query("CREATE TRIGGER observe_retirement_update BEFORE UPDATE ON collaboration_legacy_identities
               FOR EACH ROW EXECUTE FUNCTION observe_retirement_update()")
            .execute(&pool).await.unwrap();
        let store = CollaborationIdentityStore::new(pool.clone());
        assert_eq!(store.retire_legacy_account(scope(), &username(), account(), id()).await,
                   Err(IdentityStoreError::StaleIdentity));
        assert_eq!(hits(&pool, "retirement_sample_hits").await, 0);
        assert_eq!(hits(&pool, "retirement_update_hits").await, 0);
        let retired = store.retire_legacy_account(scope(), &username(), account(), original.binding.principal_id).await.unwrap();
        let at: Option<UtcTimestamp> = retired.retired_at;
        assert!(at.is_some());
        assert_eq!(retired.principal.status, PrincipalStatus::Disabled);
        assert_eq!(at, Some(query("SELECT value FROM retirement_samples").fetch_one(&pool).await.unwrap().get::<UtcTimestamp, _>("value")));
        assert_eq!(at, query("SELECT retired_at FROM collaboration_legacy_identities WHERE principal_id=$1")
            .bind(original.binding.principal_id.as_uuid()).fetch_one(&pool).await.unwrap().get::<Option<UtcTimestamp>, _>("retired_at"));
        assert_eq!(hits(&pool, "retirement_sample_hits").await, 1);
        assert_eq!(hits(&pool, "retirement_update_hits").await, 1);
        let before = pool_state(&pool).await;
        assert_eq!(store.retire_legacy_account(scope(), &username(), account(), original.binding.principal_id).await.unwrap(), retired);
        assert_eq!(hits(&pool, "retirement_sample_hits").await, 1, "already retired returns before sampling");
        assert_eq!(hits(&pool, "retirement_update_hits").await, 1, "already retired never UPDATEs");
        assert_eq!(pool_state(&pool).await, before);
        for (index, value) in ["2000-01-01 00:00:00+00", "4713-01-01 00:00:00+00 BC",
                               "262142-12-31 23:59:59.999999+00"].into_iter().enumerate() {
            query("DELETE FROM retirement_override").execute(&pool).await.unwrap();
            query("INSERT INTO retirement_override VALUES ($1::text::timestamptz)").bind(value).execute(&pool).await.unwrap();
            let before = pool_state(&pool).await;
            assert_eq!(store.retire_legacy_account(scope(), &other_name, other_account, other.binding.principal_id).await,
                       Err(IdentityStoreError::StorageUnavailable), "finite trigger time must not replace the sampled expectation");
            assert_eq!(hits(&pool, "retirement_sample_hits").await, index as i64 + 2);
            assert_eq!(hits(&pool, "retirement_update_hits").await, index as i64 + 2, "finite fault reached UPDATE");
            assert_eq!(pool_state(&pool).await, before, "finite mismatch rolls back both identity and Principal");
            assert_eq!(store.lookup_legacy_account(scope(), &other_name, other_account).await.unwrap(), Some(other.clone()));
        }
        query("DELETE FROM retirement_override").execute(&pool).await.unwrap();
        let restored = store.retire_legacy_account(scope(), &other_name, other_account, other.binding.principal_id).await.unwrap();
        assert!(restored.retired_at.is_some());
        assert_eq!(restored.principal.status, PrincipalStatus::Disabled);
        assert_eq!(query("SELECT count(*) AS n FROM retirement_samples").fetch_one(&pool).await.unwrap().get::<i64, _>("n"), 2,
                   "failed samples rolled back; only two successful retirements remain");
    }).await;
    owned_pool.close().await;
    f.drain().await;
    f.cleanup().await;
    outcome.expect("retirement statement-time acceptance failed; owned schema was cleaned up");
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_identity_nullable_retirement_rejects_invalid_nonnull_times_without_reviving_accounts(
) {
    for timestamp in [
        None,
        Some("infinity"),
        Some("-infinity"),
        Some("262143-01-01 00:00:00+00"),
        Some("4713-01-01 00:00:00+00 BC"),
        Some("262142-12-31 23:59:59.999999+00"),
    ] {
        let f = Fixture::ready().await;
        let original = f.bind().await;
        let invalid = timestamp.is_some_and(|value| BAD_TIMES.contains(&value));
        if let Some(value) = timestamp {
            query("UPDATE collaboration_legacy_identities SET retired_at=$1::text::timestamptz")
                .bind(value)
                .execute(&f.pool)
                .await
                .unwrap();
            if !invalid {
                f.sql("UPDATE collaboration_principals SET status='disabled'")
                    .await;
            }
        }
        let before = state(&f).await;
        let store = f.store.clone();
        let lookup = tokio::spawn(async move {
            store
                .lookup_legacy_account(scope(), &username(), account())
                .await
        })
        .await;
        f.drain().await;
        let store = f.store.clone();
        let rebind = tokio::spawn(async move {
            store
                .bind_legacy_account(scope(), &username(), account())
                .await
        })
        .await;
        f.drain().await;
        let after = state(&f).await;
        f.cleanup().await;
        assert!(
            lookup.is_ok() && rebind.is_ok(),
            "{timestamp:?}: timestamp corruption must not panic"
        );
        let (lookup, rebind) = (lookup.unwrap(), rebind.unwrap());
        if invalid {
            assert_eq!(
                lookup,
                Err(IdentityStoreError::InvalidRecord),
                "{timestamp:?}"
            );
            assert_eq!(
                rebind,
                Err(IdentityStoreError::InvalidRecord),
                "{timestamp:?}"
            );
        } else if timestamp.is_none() {
            assert_eq!(lookup, Ok(Some(original.clone())));
            assert_eq!(rebind, Ok(original));
        } else {
            let observed = lookup.unwrap().unwrap();
            assert!(observed.retired_at.is_some());
            assert_eq!(observed.principal.status, PrincipalStatus::Disabled);
            assert_eq!(rebind, Err(IdentityStoreError::IdentityRetired));
        }
        assert_eq!(
            after, before,
            "{timestamp:?}: reads/rejections must not repair or revive state"
        );
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_identity_retirement_trigger_invalid_time_rolls_back_binding_and_principal() {
    for timestamp in BAD_TIMES {
        let f = Fixture::ready().await;
        let original = f.bind().await;
        f.sql("CREATE SEQUENCE retirement_time_hits").await;
        f.sql(&format!("CREATE FUNCTION retirement_time_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            PERFORM nextval('{}.retirement_time_hits'); NEW.retired_at='{timestamp}'::timestamptz; RETURN NEW; END $$", f.schema)).await;
        f.sql(
            "CREATE TRIGGER retirement_time_fault BEFORE UPDATE ON collaboration_legacy_identities
            FOR EACH ROW EXECUTE FUNCTION retirement_time_fault()",
        )
        .await;
        let before = state(&f).await;
        let store = f.store.clone();
        let principal = original.binding.principal_id;
        let result = tokio::spawn(async move {
            store
                .retire_legacy_account(scope(), &username(), account(), principal)
                .await
        })
        .await;
        f.drain().await;
        let after = state(&f).await;
        let hits: i64 = query(
            "SELECT CASE WHEN is_called THEN last_value ELSE 0 END AS n FROM retirement_time_hits",
        )
        .fetch_one(&f.pool)
        .await
        .unwrap()
        .get("n");
        f.cleanup().await;
        assert_eq!(hits, 1, "{timestamp}: must reach the retirement UPDATE");
        assert!(result.is_ok(), "{timestamp}: write readback must not panic");
        assert_eq!(
            result.unwrap(),
            Err(IdentityStoreError::InvalidRecord),
            "{timestamp}"
        );
        assert_eq!(
            after, before,
            "{timestamp}: binding retirement and principal disable roll back together"
        );
    }
}
