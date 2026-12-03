use super::*;
use cyanrex_engine::timestamp::UtcTimestamp;
use sqlx_postgres::PgPool;

const INVALID_TIMES: [&str; 3] = ["infinity", "-infinity", "262143-01-01 00:00:00+00"];

async fn snapshot(f: &Fixture) -> Vec<String> {
    pool_snapshot(&f.pool).await
}

async fn pool_snapshot(pool: &PgPool) -> Vec<String> {
    let mut state = Vec::new();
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
        "collaboration_policy_audit",
    ] {
        // Keep complete synthetic rows, including corrupt dates, inside PostgreSQL. The test
        // snapshot must not itself invoke the binary timestamp decoder under examination.
        state.push(
            query(&format!(
                "SELECT md5(COALESCE(string_agg(row::text, '' ORDER BY row::text), '')) AS digest
                FROM (SELECT to_jsonb(t) AS row FROM {table} t) s"
            ))
            .fetch_one(pool)
            .await
            .unwrap()
            .get("digest"),
        );
    }
    state
}

async fn set_recorded_at(f: &Fixture, sequence: u64, value: &str) {
    // Only fixture corruption bypasses immutability; restore it before calling any store API.
    f.sql("ALTER TABLE collaboration_policy_audit DISABLE TRIGGER collaboration_policy_audit_immutable").await;
    let changed = query(
        "UPDATE collaboration_policy_audit SET recorded_at = $2::text::timestamptz WHERE sequence = $1",
    )
    .bind(sequence as i64)
    .bind(value)
    .execute(&f.pool)
    .await;
    f.sql("ALTER TABLE collaboration_policy_audit ENABLE TRIGGER collaboration_policy_audit_immutable").await;
    assert_eq!(changed.unwrap().rows_affected(), 1);
}

fn rejected<T: std::fmt::Debug>(
    result: Result<Result<T, IdentityStoreError>, tokio::task::JoinError>,
    value: &str,
) {
    assert!(result.is_ok(), "{value}: a stored timestamp must not panic");
    assert_eq!(
        result.unwrap().unwrap_err(),
        IdentityStoreError::InvalidRecord
    );
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_policy_audit_head_rejects_invalid_times_and_preserves_finite_boundaries() {
    for (value, expected_time) in [
        (INVALID_TIMES[0], None),
        (INVALID_TIMES[1], None),
        (INVALID_TIMES[2], None),
        ("4713-01-01 00:00:00+00 BC", Some("-4712-01-01T00:00:00Z")),
        (
            "262142-12-31 23:59:59.999999+00",
            Some("+262142-12-31T23:59:59.999999Z"),
        ),
    ] {
        let (f, manager, _, target) = ready().await;
        let expected_policy = current(&f, target).await;
        let baseline = history(&f, manager, target).await.remove(0);
        set_recorded_at(&f, baseline.sequence, value).await;
        let before = snapshot(&f).await;
        let store = f.store.clone();
        let lookup = tokio::spawn(async move { store.legacy_access(scope(), target).await }).await;
        let store = f.store.clone();
        let entries = tokio::spawn(async move {
            store
                .legacy_policy_audit(scope(), actor(manager), target, None, 100)
                .await
        })
        .await;
        f.drain().await;
        let after = snapshot(&f).await;
        f.cleanup().await;
        assert_eq!(after, before, "{value}: reads must not mutate storage");
        if let Some(expected_time) = expected_time {
            assert_eq!(lookup.unwrap(), Ok(Some(expected_policy)));
            let entries = entries.unwrap().unwrap();
            assert_eq!(entries.len(), 1);
            assert_eq!(entries[0].sequence, baseline.sequence);
            assert_eq!(entries[0].recorded_at.to_utc_string(), expected_time);
        } else {
            rejected(lookup, value);
            // Here history may reject its subject's head first; the next test isolates the
            // historical-row and replay decoders behind a healthy current head and actor.
            rejected(entries, value);
        }
    }
}

fn owned_time(entry: &LegacyPolicyAuditEntry) -> UtcTimestamp {
    entry.recorded_at
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_policy_audit_owned_time_keeps_database_default_trigger_return_and_current_authority(
) {
    let (f, manager, backup, target) = ready().await;
    let store = f.store.clone();
    let peer = f.reopen().await;
    let pool = f.pool.clone();
    let outcome = tokio::spawn(async move {
        query("CREATE TABLE policy_clock_observed (sequence BIGINT GENERATED ALWAYS AS IDENTITY,
               sample TIMESTAMPTZ NOT NULL, default_time TIMESTAMPTZ NOT NULL)")
            .execute(&pool).await.unwrap();
        query("CREATE FUNCTION observe_policy_clock() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            IF NEW.recorded_at IS DISTINCT FROM transaction_timestamp() THEN
                RAISE EXCEPTION 'synthetic receipt did not retain database default'; END IF;
            INSERT INTO policy_clock_observed(sample, default_time)
                VALUES (NEW.recorded_at, transaction_timestamp()); RETURN NEW; END $$")
            .execute(&pool).await.unwrap();
        query("CREATE TRIGGER observe_policy_clock BEFORE INSERT ON collaboration_policy_audit
               FOR EACH ROW EXECUTE FUNCTION observe_policy_clock()")
            .execute(&pool).await.unwrap();
        let original = command(manager, target);
        let first = store.apply_legacy_policy_command(&original).await.unwrap();
        let observed = query("SELECT sample, sample = default_time AS kept_default FROM policy_clock_observed WHERE sequence = 1")
            .fetch_one(&pool).await.unwrap();
        assert!(observed.get::<bool, _>("kept_default"));
        assert_eq!(owned_time(&first.entry), observed.get::<UtcTimestamp, _>("sample"));
        assert!(!first.replayed);
        // PostgreSQL rounds this nine-digit input to microseconds. The API must return the
        // inserted/read-back database value, never replace it with a native wall-clock sample.
        query("CREATE OR REPLACE FUNCTION observe_policy_clock() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            IF NEW.recorded_at IS DISTINCT FROM transaction_timestamp() THEN
                RAISE EXCEPTION 'synthetic receipt did not retain database default'; END IF;
            NEW.recorded_at = '2000-01-01 00:00:00.123456789+00'::timestamptz;
            INSERT INTO policy_clock_observed(sample, default_time)
                VALUES (NEW.recorded_at, transaction_timestamp()); RETURN NEW; END $$")
            .execute(&pool).await.unwrap();
        let mut revoke = command(manager, target);
        revoke.expected_revision = Some(first.entry.after.revision);
        revoke.desired = policy(target, false);
        let second = store.apply_legacy_policy_command(&revoke).await.unwrap();
        assert_eq!(owned_time(&second.entry).to_utc_string(), "2000-01-01T00:00:00.123457Z");
        assert_eq!(owned_time(&second.entry).subsec_nanoseconds(), 123_457_000);
        let observed = query("SELECT sample, sample <> default_time AS replaced FROM policy_clock_observed WHERE sequence = 2")
            .fetch_one(&pool).await.unwrap();
        assert!(observed.get::<bool, _>("replaced"));
        assert_eq!(owned_time(&second.entry), observed.get::<UtcTimestamp, _>("sample"));
        let before = pool_snapshot(&pool).await;
        for (cmd, expected) in [(&original, &first.entry), (&revoke, &second.entry)] {
            let replay = peer.apply_legacy_policy_command(cmd).await.unwrap();
            assert!(replay.replayed);
            assert_eq!(&replay.entry, expected);
        }
        assert_eq!(peer.legacy_access(scope(), target).await.unwrap(), Some(second.entry.after.clone()));
        assert_eq!(pool_snapshot(&pool).await, before);
        let mut remove_manager = command(backup, manager);
        remove_manager.expected_revision = Some(peer.legacy_access(scope(), manager).await.unwrap().unwrap().revision);
        remove_manager.desired = policy(manager, false);
        store.apply_legacy_policy_command(&remove_manager).await.unwrap();
        let before = pool_snapshot(&pool).await;
        assert_eq!(peer.apply_legacy_policy_command(&original).await, Err(IdentityStoreError::AccessDenied));
        assert_eq!(peer.legacy_policy_audit(scope(), actor(manager), target, None, 100).await,
                   Err(IdentityStoreError::AccessDenied));
        assert_eq!(peer.legacy_policy_audit(scope(), actor(backup), target, None, 100).await.unwrap().len(), 3);
        assert_eq!(pool_snapshot(&pool).await, before);
        assert_eq!(query("SELECT count(*) AS count FROM policy_clock_observed").fetch_one(&pool).await.unwrap().get::<i64, _>("count"), 3);
    }).await;
    f.drain().await;
    f.cleanup().await;
    outcome
        .expect("database-sampled policy receipt acceptance failed; owned schema was cleaned up");
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_policy_audit_owned_time_preserves_sql_quantization_boundaries_and_replay() {
    let (f, manager, _, target) = ready().await;
    let store = f.store.clone();
    let peer = f.reopen().await;
    let pool = f.pool.clone();
    let outcome = tokio::spawn(async move {
        query("CREATE TABLE policy_time_value (value TIMESTAMPTZ NOT NULL)")
            .execute(&pool)
            .await
            .unwrap();
        query("CREATE SEQUENCE policy_finite_trigger_calls")
            .execute(&pool)
            .await
            .unwrap();
        query(
            "CREATE FUNCTION fixed_policy_time() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            PERFORM nextval('policy_finite_trigger_calls');
            NEW.recorded_at = (SELECT value FROM policy_time_value); RETURN NEW; END $$",
        )
        .execute(&pool)
        .await
        .unwrap();
        query(
            "CREATE TRIGGER fixed_policy_time BEFORE INSERT ON collaboration_policy_audit
               FOR EACH ROW EXECUTE FUNCTION fixed_policy_time()",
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
            query("DELETE FROM policy_time_value")
                .execute(&pool)
                .await
                .unwrap();
            query("INSERT INTO policy_time_value VALUES ($1)")
                .bind(UtcTimestamp::parse_wire(input).unwrap())
                .execute(&pool)
                .await
                .unwrap();
            let current = store.legacy_access(scope(), target).await.unwrap().unwrap();
            let mut cmd = command(manager, target);
            cmd.expected_revision = Some(current.revision);
            cmd.desired = policy(target, !current.policy.deployment_granted);
            let receipt = store.apply_legacy_policy_command(&cmd).await.unwrap();
            assert!(!receipt.replayed);
            assert_eq!(owned_time(&receipt.entry).to_utc_string(), expected);
            assert_eq!(owned_time(&receipt.entry).subsec_nanoseconds() % 1_000, 0);
            assert!(
                !owned_time(&receipt.entry).is_leap_second(),
                "SQL stores the existing folded representation"
            );
            assert_eq!(
                owned_time(&receipt.entry),
                query("SELECT value FROM policy_time_value")
                    .fetch_one(&pool)
                    .await
                    .unwrap()
                    .get::<UtcTimestamp, _>("value")
            );
            receipts.push((cmd, receipt.entry));
        }
        let before = pool_snapshot(&pool).await;
        for (cmd, expected) in &receipts {
            let replay = peer.apply_legacy_policy_command(cmd).await.unwrap();
            assert!(replay.replayed);
            assert_eq!(
                &replay.entry, expected,
                "replay retains the exact original database timestamp"
            );
        }
        let entries = peer
            .legacy_policy_audit(scope(), actor(manager), target, None, 100)
            .await
            .unwrap();
        assert_eq!(entries.len(), receipts.len() + 1);
        assert!(entries
            .windows(2)
            .all(|pair| pair[0].sequence < pair[1].sequence));
        for (_, expected) in &receipts {
            assert_eq!(
                entries
                    .iter()
                    .find(|entry| entry.sequence == expected.sequence),
                Some(expected)
            );
        }
        assert_eq!(pool_snapshot(&pool).await, before);
        assert_eq!(
            query("SELECT last_value FROM policy_finite_trigger_calls")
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
    outcome.expect("policy SQL timestamp precision acceptance failed; owned schema was cleaned up");
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_policy_audit_old_receipt_times_fail_history_and_replay_with_healthy_head() {
    for value in INVALID_TIMES {
        let (f, manager, _, target) = ready().await;
        let original = command(manager, target);
        let first = f
            .store
            .apply_legacy_policy_command(&original)
            .await
            .unwrap();
        let mut revoke = command(manager, target);
        revoke.expected_revision = Some(first.entry.after.revision);
        revoke.desired = policy(target, false);
        let latest = f.store.apply_legacy_policy_command(&revoke).await.unwrap();
        set_recorded_at(&f, first.entry.sequence, value).await;
        let before = snapshot(&f).await;
        let store = f.store.clone();
        let lookup = tokio::spawn(async move { store.legacy_access(scope(), target).await }).await;
        let store = f.store.clone();
        let actor_healthy = tokio::spawn(async move {
            store
                .preview_legacy_access(
                    scope(),
                    actor(manager),
                    LegacyAction::ManageDeployment,
                    &LegacyPolicyResource::Deployment {
                        authority_id: scope().authority_id,
                    },
                )
                .await
        })
        .await;
        let store = f.store.clone();
        let entries = tokio::spawn(async move {
            store
                .legacy_policy_audit(scope(), actor(manager), target, None, 100)
                .await
        })
        .await;
        let store = f.store.clone();
        let replay =
            tokio::spawn(async move { store.apply_legacy_policy_command(&original).await }).await;
        f.drain().await;
        let after = snapshot(&f).await;
        f.cleanup().await;
        assert!(first.entry.sequence < latest.entry.sequence);
        assert_eq!(lookup.unwrap(), Ok(Some(latest.entry.after)));
        assert_eq!(actor_healthy.unwrap(), Ok(true));
        rejected(entries, value);
        rejected(replay, value);
        assert_eq!(
            after, before,
            "{value}: rejection must not regrant or rewrite history"
        );
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_policy_audit_invalid_inserted_time_rolls_back_membership_grant_and_receipt() {
    for value in INVALID_TIMES {
        let (f, manager, _, target) = ready().await;
        f.sql("CREATE SEQUENCE policy_timestamp_calls").await;
        f.sql(&format!(
            "CREATE FUNCTION poison_policy_time() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            PERFORM nextval('{}.policy_timestamp_calls');
            NEW.recorded_at = '{value}'::timestamptz; RETURN NEW; END $$",
            f.schema
        ))
        .await;
        f.sql("CREATE TRIGGER poison_policy_time BEFORE INSERT ON collaboration_policy_audit FOR EACH ROW EXECUTE FUNCTION poison_policy_time()").await;
        let before = snapshot(&f).await;
        let store = f.store.clone();
        let pending = command(manager, target);
        let result =
            tokio::spawn(async move { store.apply_legacy_policy_command(&pending).await }).await;
        f.drain().await;
        let after = snapshot(&f).await;
        let hits: i64 = query("SELECT CASE WHEN is_called THEN last_value ELSE 0 END AS hits FROM policy_timestamp_calls")
            .fetch_one(&f.pool).await.unwrap().get("hits");
        f.cleanup().await;
        assert_eq!(
            hits, 1,
            "{value}: failure must reach receipt insertion after policy writes"
        );
        rejected(result, value);
        assert_eq!(
            after, before,
            "{value}: membership, grant and receipt must roll back together"
        );
    }
}
