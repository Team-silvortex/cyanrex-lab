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
        "collaboration_access_schema",
        "collaboration_authorities",
        "collaboration_workspaces",
        "collaboration_legacy_workspaces",
        "collaboration_principals",
        "collaboration_legacy_identities",
        "collaboration_memberships",
        "collaboration_deployment_grants",
        "collaboration_identity_audit",
        "collaboration_policy_audit",
    ] {
        // Hash complete rows inside PostgreSQL; no corrupt timestamp is decoded just to snapshot it.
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

fn owned_time(entry: &LegacyIdentityAuditEntry) -> UtcTimestamp {
    entry.recorded_at
}

async fn retired_time(pool: &PgPool, identity: &StoredLegacyIdentity) -> Option<UtcTimestamp> {
    // Retirement now shares the owned type while keeping its existing SQL microsecond value.
    query("SELECT retired_at FROM collaboration_legacy_identities WHERE principal_id = $1")
        .bind(identity.binding.principal_id.as_uuid())
        .fetch_one(pool)
        .await
        .unwrap()
        .get("retired_at")
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_lifecycle_owned_time_keeps_database_default_trigger_return_and_current_manager() {
    let (f, manager, backup, _) = ready().await;
    let manager_id = manager.binding.principal_id;
    let backup_id = backup.binding.principal_id;
    let store = f.store.clone();
    let peer = f.reopen().await;
    let pool = f.pool.clone();
    let outcome = tokio::spawn(async move {
        query("CREATE TABLE identity_clock_observed (sequence BIGINT GENERATED ALWAYS AS IDENTITY,
               sample TIMESTAMPTZ NOT NULL, default_time TIMESTAMPTZ NOT NULL)")
            .execute(&pool).await.unwrap();
        query("CREATE FUNCTION observe_identity_clock() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            IF NEW.recorded_at IS DISTINCT FROM transaction_timestamp() THEN
                RAISE EXCEPTION 'synthetic identity receipt lost database default'; END IF;
            INSERT INTO identity_clock_observed(sample, default_time)
                VALUES (NEW.recorded_at, transaction_timestamp()); RETURN NEW; END $$")
            .execute(&pool).await.unwrap();
        query("CREATE TRIGGER observe_identity_clock BEFORE INSERT ON collaboration_identity_audit
               FOR EACH ROW EXECUTE FUNCTION observe_identity_clock()")
            .execute(&pool).await.unwrap();
        let original = bind(manager_id);
        let bound = store.apply_legacy_identity_command(&original).await.unwrap();
        assert!(!bound.replayed);
        assert_eq!(bound.entry.kind, LegacyIdentityAuditKind::Bound);
        assert!(bound.entry.before.is_none() && bound.entry.after.retired_at.is_none());
        let observed = query("SELECT sample, sample = default_time AS kept_default FROM identity_clock_observed WHERE sequence = 1")
            .fetch_one(&pool).await.unwrap();
        assert!(observed.get::<bool, _>("kept_default"));
        assert_eq!(owned_time(&bound.entry), observed.get::<UtcTimestamp, _>("sample"));
        query("CREATE OR REPLACE FUNCTION observe_identity_clock() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            IF NEW.recorded_at IS DISTINCT FROM transaction_timestamp() THEN
                RAISE EXCEPTION 'synthetic identity receipt lost database default'; END IF;
            NEW.recorded_at = '2000-01-01 00:00:00.123456789+00'::timestamptz;
            INSERT INTO identity_clock_observed(sample, default_time)
                VALUES (NEW.recorded_at, transaction_timestamp()); RETURN NEW; END $$")
            .execute(&pool).await.unwrap();
        let retirement = retire(manager_id, &bound.entry.after);
        let retired = store.apply_legacy_identity_command(&retirement).await.unwrap();
        assert_eq!(retired.entry.kind, LegacyIdentityAuditKind::Retired);
        assert_eq!(retired.entry.before, Some(bound.entry.after.clone()));
        assert_eq!(owned_time(&retired.entry).to_utc_string(), "2000-01-01T00:00:00.123457Z");
        assert_eq!(owned_time(&retired.entry).subsec_nanoseconds(), 123_457_000);
        let original_retirement: Option<UtcTimestamp> = retired.entry.after.retired_at;
        assert!(original_retirement.is_some());
        assert_eq!(retired_time(&pool, &retired.entry.after).await, original_retirement);
        let observed = query("SELECT sample FROM identity_clock_observed WHERE sequence = 2")
            .fetch_one(&pool).await.unwrap();
        assert_eq!(owned_time(&retired.entry), observed.get::<UtcTimestamp, _>("sample"));
        let repeated = retire(manager_id, &retired.entry.after);
        let unchanged = store.apply_legacy_identity_command(&repeated).await.unwrap();
        assert_eq!(unchanged.entry.kind, LegacyIdentityAuditKind::Unchanged);
        assert_eq!(unchanged.entry.before, Some(retired.entry.after.clone()));
        assert_eq!(unchanged.entry.after, retired.entry.after);
        assert_eq!(unchanged.entry.after.retired_at, original_retirement);
        let before = pool_state(&pool).await;
        for (cmd, expected) in [(&original, &bound.entry), (&retirement, &retired.entry), (&repeated, &unchanged.entry)] {
            let replay = peer.apply_legacy_identity_command(cmd).await.unwrap();
            assert!(replay.replayed);
            assert_eq!(&replay.entry, expected);
        }
        assert_eq!(peer.lookup_legacy_account(scope(), &retired.entry.after.binding.username,
                                            retired.entry.after.account_id).await.unwrap(), Some(retired.entry.after.clone()));
        assert_eq!(retired_time(&pool, &retired.entry.after).await, original_retirement);
        assert_eq!(pool_state(&pool).await, before);
        let manager_policy = peer.legacy_access(scope(), manager_id).await.unwrap().unwrap();
        let remove_manager = LegacyPolicyCommand { command_id: id(), actor: actor(backup_id),
            expected_revision: Some(manager_policy.revision), desired: policy(manager_id, false) };
        store.apply_legacy_policy_command(&remove_manager).await.unwrap();
        let before = pool_state(&pool).await;
        assert_eq!(peer.apply_legacy_identity_command(&original).await, Err(IdentityStoreError::AccessDenied));
        assert_eq!(peer.legacy_identity_audit(scope(), actor(manager_id), retired.entry.principal_id, None, 100).await,
                   Err(IdentityStoreError::AccessDenied));
        let history = peer.legacy_identity_audit(scope(), actor(backup_id), retired.entry.principal_id, None, 100).await.unwrap();
        assert_eq!(history.len(), 3);
        assert_eq!(history[0], bound.entry);
        assert_eq!(history[1], retired.entry);
        assert_eq!(history[2], unchanged.entry);
        assert_eq!(pool_state(&pool).await, before);
        assert_eq!(query("SELECT count(*) AS count FROM identity_clock_observed").fetch_one(&pool).await.unwrap().get::<i64, _>("count"), 3);
    }).await;
    f.drain().await;
    f.cleanup().await;
    outcome.expect("identity database-time acceptance failed; owned schema was cleaned up");
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_lifecycle_owned_time_preserves_sql_quantization_retired_values_and_sequence_history(
) {
    let (f, manager, _, target) = ready().await;
    let manager_id = manager.binding.principal_id;
    let store = f.store.clone();
    let peer = f.reopen().await;
    let pool = f.pool.clone();
    let outcome = tokio::spawn(async move {
        let initial_command = retire(manager_id, &target);
        let initial = store
            .apply_legacy_identity_command(&initial_command)
            .await
            .unwrap();
        let retired = initial.entry.after.clone();
        let original_retirement: Option<UtcTimestamp> = retired.retired_at;
        assert!(original_retirement.is_some());
        assert_eq!(retired_time(&pool, &retired).await, original_retirement);
        query("CREATE TABLE identity_time_value (value TIMESTAMPTZ NOT NULL)")
            .execute(&pool)
            .await
            .unwrap();
        query("CREATE SEQUENCE identity_finite_trigger_calls")
            .execute(&pool)
            .await
            .unwrap();
        query(
            "CREATE FUNCTION fixed_identity_time() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            PERFORM nextval('identity_finite_trigger_calls');
            NEW.recorded_at = (SELECT value FROM identity_time_value); RETURN NEW; END $$",
        )
        .execute(&pool)
        .await
        .unwrap();
        query(
            "CREATE TRIGGER fixed_identity_time BEFORE INSERT ON collaboration_identity_audit
               FOR EACH ROW EXECUTE FUNCTION fixed_identity_time()",
        )
        .execute(&pool)
        .await
        .unwrap();
        let mut receipts = Vec::new();
        for (input, expected) in [
            ("-4712-01-01T00:00:00Z", "-4712-01-01T00:00:00Z"),
            ("1999-12-31T23:59:59.999999999Z", "2000-01-01T00:00:00Z"),
            (
                "1999-12-31T23:59:59.999998999Z",
                "1999-12-31T23:59:59.999999Z",
            ),
            ("2000-01-01T00:00:00.000000999Z", "2000-01-01T00:00:00Z"),
            (
                "2000-01-01T00:00:00.000001001Z",
                "2000-01-01T00:00:00.000001Z",
            ),
            ("2016-12-31T23:59:60.500Z", "2017-01-01T00:00:00.500Z"),
            (
                "+262142-12-31T23:59:59.999999999Z",
                "+262142-12-31T23:59:59.999999Z",
            ),
            (
                "2026-12-03T01:02:03.123456789Z",
                "2026-12-03T01:02:03.123456Z",
            ),
        ] {
            query("DELETE FROM identity_time_value")
                .execute(&pool)
                .await
                .unwrap();
            query("INSERT INTO identity_time_value VALUES ($1)")
                .bind(UtcTimestamp::parse_wire(input).unwrap())
                .execute(&pool)
                .await
                .unwrap();
            let cmd = retire(manager_id, &retired);
            let receipt = store.apply_legacy_identity_command(&cmd).await.unwrap();
            assert!(!receipt.replayed);
            assert_eq!(receipt.entry.kind, LegacyIdentityAuditKind::Unchanged);
            assert_eq!(receipt.entry.before, Some(retired.clone()));
            assert_eq!(receipt.entry.after, retired);
            assert_eq!(receipt.entry.after.retired_at, original_retirement);
            assert_eq!(owned_time(&receipt.entry).to_utc_string(), expected);
            assert_eq!(owned_time(&receipt.entry).subsec_nanoseconds() % 1_000, 0);
            assert!(!owned_time(&receipt.entry).is_leap_second());
            assert_eq!(
                owned_time(&receipt.entry),
                query("SELECT value FROM identity_time_value")
                    .fetch_one(&pool)
                    .await
                    .unwrap()
                    .get::<UtcTimestamp, _>("value")
            );
            assert_eq!(retired_time(&pool, &retired).await, original_retirement);
            receipts.push((cmd, receipt.entry));
        }
        let before = pool_state(&pool).await;
        for (cmd, expected) in std::iter::once((&initial_command, &initial.entry))
            .chain(receipts.iter().map(|(cmd, entry)| (cmd, entry)))
        {
            let replay = peer.apply_legacy_identity_command(cmd).await.unwrap();
            assert!(replay.replayed);
            assert_eq!(&replay.entry, expected);
        }
        let history = peer
            .legacy_identity_audit(
                scope(),
                actor(manager_id),
                retired.binding.principal_id,
                None,
                100,
            )
            .await
            .unwrap();
        assert_eq!(history.len(), receipts.len() + 2);
        assert!(history
            .windows(2)
            .all(|pair| pair[0].sequence < pair[1].sequence));
        for (_, expected) in &receipts {
            assert_eq!(
                history
                    .iter()
                    .find(|entry| entry.sequence == expected.sequence),
                Some(expected)
            );
        }
        assert_eq!(
            peer.lookup_legacy_account(scope(), &retired.binding.username, retired.account_id)
                .await
                .unwrap(),
            Some(retired.clone())
        );
        assert_eq!(retired_time(&pool, &retired).await, original_retirement);
        assert_eq!(pool_state(&pool).await, before);
        assert_eq!(
            query("SELECT last_value FROM identity_finite_trigger_calls")
                .fetch_one(&pool)
                .await
                .unwrap()
                .get::<i64, _>("last_value"),
            receipts.len() as i64
        );
    })
    .await;
    f.drain().await;
    f.cleanup().await;
    outcome
        .expect("identity SQL timestamp precision acceptance failed; owned schema was cleaned up");
}

async fn poison_receipt(f: &Fixture, command: IdentityCommandId, timestamp: &str) {
    f.sql("ALTER TABLE collaboration_identity_audit DISABLE TRIGGER collaboration_identity_audit_immutable").await;
    query("UPDATE collaboration_identity_audit SET recorded_at=$1::text::timestamptz WHERE command_id=$2")
        .bind(timestamp).bind(command.as_uuid()).execute(&f.pool).await.unwrap();
    f.sql("ALTER TABLE collaboration_identity_audit ENABLE TRIGGER collaboration_identity_audit_immutable").await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_lifecycle_timestamp_reads_cover_nullable_retirement_head_history_and_old_replay()
{
    // The valid audit head still says active + NULL. A SQL CASE that maps a bad non-NULL retirement
    // to None without its validity flag could therefore incorrectly pass the head equality check.
    for timestamp in BAD_TIMES {
        let (f, _, _, target) = ready().await;
        let store = f.store.clone();
        let account = target.account_id;
        let good = tokio::spawn(async move {
            store
                .lookup_legacy_account(scope(), &username(), account)
                .await
        })
        .await;
        f.drain().await;
        query("UPDATE collaboration_legacy_identities SET retired_at=$1::text::timestamptz WHERE principal_id=$2")
            .bind(timestamp).bind(target.binding.principal_id.as_uuid()).execute(&f.pool).await.unwrap();
        let before = state(&f).await;
        let store = f.store.clone();
        let bad = tokio::spawn(async move {
            store
                .lookup_legacy_account(scope(), &username(), account)
                .await
        })
        .await;
        f.drain().await;
        let after = state(&f).await;
        f.cleanup().await;
        assert_eq!(good.unwrap(), Ok(Some(target)));
        assert!(
            bad.is_ok(),
            "{timestamp}: nullable retirement must not panic"
        );
        assert_eq!(
            bad.unwrap(),
            Err(IdentityStoreError::InvalidRecord),
            "{timestamp}"
        );
        assert_eq!(after, before);
    }
    for latest in [false, true] {
        for timestamp in BAD_TIMES {
            let (f, manager, _, _) = ready().await;
            let manager = manager.binding.principal_id;
            let old = bind(manager);
            let applied = f.store.apply_legacy_identity_command(&old).await.unwrap();
            let mut newer = old.clone();
            newer.command_id = id();
            let head = f.store.apply_legacy_identity_command(&newer).await.unwrap();
            let selected = if latest { newer } else { old };
            poison_receipt(&f, selected.command_id, timestamp).await;
            let before = state(&f).await;
            let subject = applied.entry.after.binding.principal_id;
            let name = applied.entry.after.binding.username.clone();
            let account = applied.entry.after.account_id;
            let store = f.store.clone();
            let lookup =
                tokio::spawn(
                    async move { store.lookup_legacy_account(scope(), &name, account).await },
                )
                .await;
            f.drain().await;
            let store = f.store.clone();
            let history = tokio::spawn(async move {
                store
                    .legacy_identity_audit(scope(), actor(manager), subject, None, 100)
                    .await
            })
            .await;
            f.drain().await;
            let store = f.store.clone();
            let replay =
                tokio::spawn(async move { store.apply_legacy_identity_command(&selected).await })
                    .await;
            f.drain().await;
            let after = state(&f).await;
            f.cleanup().await;
            assert!(
                lookup.is_ok() && history.is_ok() && replay.is_ok(),
                "latest={latest} {timestamp}: audit decoding must not panic"
            );
            if latest {
                assert_eq!(lookup.unwrap(), Err(IdentityStoreError::InvalidRecord));
            } else {
                assert_eq!(
                    lookup.unwrap(),
                    Ok(Some(head.entry.after)),
                    "healthy latest head must remain readable before the old-history failure"
                );
            }
            assert_eq!(history.unwrap(), Err(IdentityStoreError::InvalidRecord));
            assert_eq!(replay.unwrap(), Err(IdentityStoreError::InvalidRecord));
            assert_eq!(after, before, "latest={latest} {timestamp}");
        }
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_lifecycle_audit_append_invalid_time_rolls_back_binding_and_retirement() {
    for retirement in [false, true] {
        for timestamp in BAD_TIMES {
            let (f, manager, _, target) = ready().await;
            let command = if retirement {
                retire(manager.binding.principal_id, &target)
            } else {
                bind(manager.binding.principal_id)
            };
            f.sql("CREATE SEQUENCE identity_time_hits").await;
            f.sql(&format!("CREATE FUNCTION identity_time_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
                PERFORM nextval('{}.identity_time_hits'); NEW.recorded_at='{timestamp}'::timestamptz; RETURN NEW; END $$", f.schema)).await;
            f.sql(
                "CREATE TRIGGER identity_time_fault BEFORE INSERT ON collaboration_identity_audit
                FOR EACH ROW EXECUTE FUNCTION identity_time_fault()",
            )
            .await;
            let before = state(&f).await;
            let store = f.store.clone();
            let result =
                tokio::spawn(async move { store.apply_legacy_identity_command(&command).await })
                    .await;
            f.drain().await;
            let after = state(&f).await;
            let hits: i64 = query("SELECT CASE WHEN is_called THEN last_value ELSE 0 END AS n FROM identity_time_hits")
                .fetch_one(&f.pool).await.unwrap().get("n");
            f.cleanup().await;
            assert_eq!(
                hits, 1,
                "retirement={retirement} {timestamp}: append must be reached"
            );
            assert!(
                result.is_ok(),
                "retirement={retirement} {timestamp}: append readback must not panic"
            );
            assert_eq!(result.unwrap(), Err(IdentityStoreError::InvalidRecord));
            assert_eq!(
                after, before,
                "retirement={retirement} {timestamp}: state and receipt must roll back together"
            );
        }
    }
}
