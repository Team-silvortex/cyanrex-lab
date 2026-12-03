use super::*;
use cyanrex_engine::timestamp::UtcTimestamp;
use sqlx_postgres::PgPool;

async fn state(pool: &PgPool) -> Vec<Vec<String>> {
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
        result.push(
            query(&format!(
                "SELECT row_to_json(t)::TEXT AS raw FROM {table} t ORDER BY row_to_json(t)::TEXT"
            ))
            .fetch_all(pool)
            .await
            .unwrap()
            .into_iter()
            .map(|row| row.get("raw"))
            .collect(),
        );
    }
    result
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_lifecycle_owned_retirement_keeps_old_json_precision_and_rejects_sql_head_mismatch(
) {
    let (f, manager, _, target) = ready().await;
    let manager = manager.binding.principal_id;
    let store = f.store.clone();
    let peer = f.reopen().await;
    let pool = f.pool.clone();
    let outcome = tokio::spawn(async move {
        let initial_command = retire(manager, &target);
        let initial = store.apply_legacy_identity_command(&initial_command).await.unwrap();
        let repeated_command = retire(manager, &initial.entry.after);
        let repeated = store.apply_legacy_identity_command(&repeated_command).await.unwrap();
        assert_eq!(initial.entry.kind, LegacyIdentityAuditKind::Retired);
        assert_eq!(repeated.entry.kind, LegacyIdentityAuditKind::Unchanged);
        for (wire, sql, equal) in [
            ("2000-01-01T01:00:00.123456+01:00", "2000-01-01 00:00:00.123456+00", true),
            ("-4712-01-01T00:00:00Z", "4713-01-01 00:00:00+00 BC", true),
            ("+262142-12-31T23:59:59.999999Z", "262142-12-31 23:59:59.999999+00", true),
            ("2000-01-01T00:00:00.000000999Z", "2000-01-01 00:00:00+00", false),
            ("1999-12-31T23:59:59.999999999Z", "2000-01-01 00:00:00+00", false),
            ("2016-12-31T23:59:60.500Z", "2017-01-01 00:00:00.500+00", false),
        ] {
            let raw = UtcTimestamp::parse_wire(wire).unwrap();
            let mut retired = initial.entry.after.clone();
            retired.retired_at = Some(raw);
            let mut json = serde_json::to_value(&retired).unwrap();
            json["retired_at"] = wire.into();
            query("UPDATE collaboration_legacy_identities SET retired_at=$1::text::timestamptz WHERE principal_id=$2")
                .bind(sql).bind(retired.binding.principal_id.as_uuid()).execute(&pool).await.unwrap();
            let mut sql_retired = retired.clone();
            sql_retired.retired_at = query("SELECT retired_at FROM collaboration_legacy_identities WHERE principal_id=$1")
                .bind(retired.binding.principal_id.as_uuid()).fetch_one(&pool).await.unwrap().get::<Option<UtcTimestamp>, _>("retired_at");
            query("ALTER TABLE collaboration_identity_audit DISABLE TRIGGER collaboration_identity_audit_immutable")
                .execute(&pool).await.unwrap();
            query("UPDATE collaboration_identity_audit SET after_state=$1::text::jsonb WHERE command_id=$2")
                .bind(json.to_string()).bind(initial_command.command_id.as_uuid()).execute(&pool).await.unwrap();
            query("UPDATE collaboration_identity_audit SET before_state=$1::text::jsonb, after_state=$1::text::jsonb WHERE command_id=$2")
                .bind(serde_json::to_string(&sql_retired).unwrap()).bind(repeated_command.command_id.as_uuid()).execute(&pool).await.unwrap();
            query("ALTER TABLE collaboration_identity_audit ENABLE TRIGGER collaboration_identity_audit_immutable")
                .execute(&pool).await.unwrap();
            let before = state(&pool).await;
            let mut expected_initial = initial.entry.clone();
            expected_initial.after = retired.clone();
            let mut expected_repeated = repeated.entry.clone();
            expected_repeated.before = Some(sql_retired.clone());
            expected_repeated.after = sql_retired.clone();
            // Keep a healthy latest head while proving a legal historical raw value is retained.
            // History itself checks the current subject through bound_principal before decoding.
            let history = peer.legacy_identity_audit(scope(), actor(manager), retired.binding.principal_id, None, 100).await.unwrap();
            assert_eq!(history.len(), 3);
            assert_eq!(history[1], expected_initial);
            assert_eq!(history[2], expected_repeated);
            for (cmd, expected) in [(&initial_command, &expected_initial), (&repeated_command, &expected_repeated)] {
                let replay = peer.apply_legacy_identity_command(cmd).await.unwrap();
                assert!(replay.replayed);
                assert_eq!(&replay.entry, expected, "old JSON time is not SQL-quantized on replay");
            }
            let lookup = peer.lookup_legacy_account(scope(), &retired.binding.username, retired.account_id).await;
            assert_eq!(lookup.unwrap(), Some(sql_retired.clone()));
            assert_eq!(state(&pool).await, before, "healthy-head history/replay never rewrites old precision");
            if equal {
                assert_eq!(sql_retired, retired);
            } else {
                assert_ne!(sql_retired.retired_at, retired.retired_at);
                query("ALTER TABLE collaboration_identity_audit DISABLE TRIGGER collaboration_identity_audit_immutable")
                    .execute(&pool).await.unwrap();
                query("UPDATE collaboration_identity_audit SET before_state=$1::text::jsonb, after_state=$1::text::jsonb WHERE command_id=$2")
                    .bind(json.to_string()).bind(repeated_command.command_id.as_uuid()).execute(&pool).await.unwrap();
                query("ALTER TABLE collaboration_identity_audit ENABLE TRIGGER collaboration_identity_audit_immutable")
                    .execute(&pool).await.unwrap();
                let before = state(&pool).await;
                assert_eq!(peer.lookup_legacy_account(scope(), &retired.binding.username, retired.account_id).await,
                           Err(IdentityStoreError::InvalidRecord));
                assert_eq!(peer.legacy_identity_audit(scope(), actor(manager), retired.binding.principal_id, None, 100).await,
                           Err(IdentityStoreError::InvalidRecord));
                assert_eq!(peer.apply_legacy_identity_command(&retire(manager, &retired)).await,
                           Err(IdentityStoreError::InvalidRecord));
                assert_eq!(state(&pool).await, before, "rejected writes cannot quantize/repair JSON");
            }
            let text: String = query("SELECT after_state->>'retired_at' AS at FROM collaboration_identity_audit WHERE command_id=$1")
                .bind(initial_command.command_id.as_uuid()).fetch_one(&pool).await.unwrap().get("at");
            assert_eq!(text, wire, "JSONB preserves the original timestamp string");
        }
        // Repair only explicit synthetic data, then show the same store has no error latch or cache.
        let fixed: Option<UtcTimestamp> = initial.entry.after.retired_at;
        query("UPDATE collaboration_legacy_identities SET retired_at=$1 WHERE principal_id=$2")
            .bind(fixed).bind(target.binding.principal_id.as_uuid()).execute(&pool).await.unwrap();
        query("ALTER TABLE collaboration_identity_audit DISABLE TRIGGER collaboration_identity_audit_immutable")
            .execute(&pool).await.unwrap();
        query("UPDATE collaboration_identity_audit SET after_state=$1::text::jsonb WHERE command_id=$2")
            .bind(serde_json::to_string(&initial.entry.after).unwrap()).bind(initial_command.command_id.as_uuid()).execute(&pool).await.unwrap();
        query("UPDATE collaboration_identity_audit SET before_state=$1::text::jsonb, after_state=$1::text::jsonb WHERE command_id=$2")
            .bind(serde_json::to_string(&repeated.entry.after).unwrap()).bind(repeated_command.command_id.as_uuid()).execute(&pool).await.unwrap();
        query("ALTER TABLE collaboration_identity_audit ENABLE TRIGGER collaboration_identity_audit_immutable")
            .execute(&pool).await.unwrap();
        let before = state(&pool).await;
        assert_eq!(peer.lookup_legacy_account(scope(), &target.binding.username, target.account_id).await.unwrap(), Some(initial.entry.after.clone()));
        assert_eq!(peer.apply_legacy_identity_command(&initial_command).await.unwrap().entry, initial.entry);
        assert_eq!(state(&pool).await, before);
    }).await;
    f.drain().await;
    f.cleanup().await;
    outcome.expect("retirement JSON precision acceptance failed; owned schema was cleaned up");
}
