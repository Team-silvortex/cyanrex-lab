//! Literal serialization of actual AuthorityReconciliation public values, frozen before cutover.
//! Pure Serialize/Eq only: not a report input parser, SQL snapshot, expiry or authority guarantee.
use cyanrex_engine::{
    models::collaboration::{WorkspaceRef, WorkspaceStatus},
    services::auth_service::durable_source::AuthorityReconciliation,
    timestamp::UtcTimestamp,
};
use serde_json::{json, Value};

fn scope() -> WorkspaceRef {
    WorkspaceRef {
        authority_id: "00000000-0000-4000-8000-000000000001".parse().unwrap(),
        workspace_id: "00000000-0000-4000-8000-000000000002".parse().unwrap(),
    }
}

fn report(timestamp: &str) -> AuthorityReconciliation {
    AuthorityReconciliation {
        workspace: scope(),
        workspace_status: WorkspaceStatus::Active,
        observed_at: UtcTimestamp::parse_wire(timestamp).unwrap(),
        accounts: 41,
        unbound_accounts: 7,
        retired_accounts_present: 2,
        sessions: 13,
        expired_sessions: 4,
        bound_identities: 34,
        retired_identities: 5,
        disabled_identities: 6,
        policy_records: 32,
        current_managers: 1,
        identity_audit_entries: 71,
        policy_audit_entries: 83,
    }
}

// Added after the same literal Serialize/Eq corpus passed with the old actual public field.
fn owned_observed_at(report: &AuthorityReconciliation) -> UtcTimestamp {
    report.observed_at
}

#[test]
fn reconciliation_public_observation_field_is_owned_without_precision_loss() {
    for (input, nanos) in [
        ("2000-01-01T00:00:00.000000001Z", 1),
        ("2016-12-31T23:59:60.250Z", 1_250_000_000),
        ("+262142-12-31T23:59:59.999999999Z", 999_999_999),
    ] {
        let value = report(input);
        let time = owned_observed_at(&value);
        assert_eq!(time, UtcTimestamp::parse_wire(input).unwrap());
        assert_eq!(time.subsec_nanoseconds(), nanos);
        assert_eq!(serde_json::to_value(value).unwrap(), expected(input));
    }
}

fn expected(timestamp: &str) -> Value {
    json!({
        "workspace": {
            "authority_id": "00000000-0000-4000-8000-000000000001",
            "workspace_id": "00000000-0000-4000-8000-000000000002"
        },
        "workspace_status": "active",
        "observed_at": timestamp,
        "accounts": 41,
        "unbound_accounts": 7,
        "retired_accounts_present": 2,
        "sessions": 13,
        "expired_sessions": 4,
        "bound_identities": 34,
        "retired_identities": 5,
        "disabled_identities": 6,
        "policy_records": 32,
        "current_managers": 1,
        "identity_audit_entries": 71,
        "policy_audit_entries": 83
    })
}

#[test]
fn reconciliation_report_serializes_literal_legacy_time_values_and_all_metadata() {
    for (input, canonical) in [
        ("1970-01-01T00:00:00Z", "1970-01-01T00:00:00Z"),
        ("1970-01-01T01:00:01+01:00", "1970-01-01T00:00:01Z"),
        (
            "1970-01-01T08:00:00.123400+08:00",
            "1970-01-01T00:00:00.123400Z",
        ),
        (
            "1970-01-01T00:59:59.999999999+01:00",
            "1969-12-31T23:59:59.999999999Z",
        ),
        (
            "\u{2003}2026-12-03T01:02:03 uTc\u{a0}",
            "2026-12-03T01:02:03Z",
        ),
        ("2026-1-2T1:2:3Z", "2026-01-02T01:02:03Z"),
        ("-0001-01-01T00:00:00Z", "-0001-01-01T00:00:00Z"),
        ("-4712-01-01T00:00:00Z", "-4712-01-01T00:00:00Z"),
        ("0000-01-01T00:00:00Z", "0000-01-01T00:00:00Z"),
        ("+10000-01-01T00:00:00Z", "+10000-01-01T00:00:00Z"),
        ("-262143-01-01T00:00:00Z", "-262143-01-01T00:00:00Z"),
        (
            "+262142-12-31T23:59:59.999999999Z",
            "+262142-12-31T23:59:59.999999999Z",
        ),
        ("2016-12-31T23:59:60.250Z", "2016-12-31T23:59:60.250Z"),
        (
            "+262142-12-31T23:59:60.999999999Z",
            "+262142-12-31T23:59:60.999999999Z",
        ),
    ] {
        assert_eq!(
            serde_json::to_value(report(input)).unwrap(),
            expected(canonical),
            "{input}"
        );
    }
}

#[test]
fn reconciliation_report_autosi_keeps_zero_three_six_and_nine_digits() {
    for (input, canonical) in [
        ("1970-01-01T00:00:01.000000000Z", "1970-01-01T00:00:01Z"),
        ("1970-01-01T00:00:01.001000000Z", "1970-01-01T00:00:01.001Z"),
        (
            "1970-01-01T00:00:01.123400000Z",
            "1970-01-01T00:00:01.123400Z",
        ),
        (
            "1970-01-01T00:00:01.000000001Z",
            "1970-01-01T00:00:01.000000001Z",
        ),
    ] {
        assert_eq!(
            serde_json::to_value(report(input)).unwrap(),
            expected(canonical)
        );
    }
}

#[test]
fn reconciliation_report_equality_keeps_equivalent_offsets_and_every_aggregate_pin() {
    let original = report("1970-01-01T00:00:01.123400Z");
    assert_eq!(original, report("1970-01-01T01:00:01.123400+01:00"));
    // Mutations are public-value Eq checks, not claims that these are valid live observations.
    let mutations: [fn(&mut AuthorityReconciliation); 14] = [
        |value| {
            value.workspace.workspace_id = "00000000-0000-4000-8000-000000000003".parse().unwrap()
        },
        |value| value.workspace_status = WorkspaceStatus::Archived,
        |value| value.accounts += 1,
        |value| value.unbound_accounts += 1,
        |value| value.retired_accounts_present += 1,
        |value| value.sessions += 1,
        |value| value.expired_sessions += 1,
        |value| value.bound_identities += 1,
        |value| value.retired_identities += 1,
        |value| value.disabled_identities += 1,
        |value| value.policy_records += 1,
        |value| value.current_managers += 1,
        |value| value.identity_audit_entries += 1,
        |value| value.policy_audit_entries += 1,
    ];
    for mutate in mutations {
        let mut changed = original.clone();
        mutate(&mut changed);
        assert_ne!(
            original, changed,
            "time equivalence cannot erase report metadata"
        );
    }
}

#[test]
fn reconciliation_report_does_not_flatten_raw_leaps_or_add_secret_fields() {
    let leap = report("2016-12-31T23:59:60.250Z");
    let next = report("2017-01-01T00:00:00.250Z");
    assert_ne!(leap, next);
    let value = serde_json::to_value(leap).unwrap();
    assert_eq!(value, expected("2016-12-31T23:59:60.250Z"));
    assert_eq!(value.as_object().unwrap().len(), 15);
    let encoded = serde_json::to_string(&value).unwrap();
    for secret_key in [
        "username",
        "password",
        "totp",
        "token",
        "credential",
        "secret",
    ] {
        assert!(
            !encoded.contains(secret_key),
            "aggregate report exposed {secret_key}"
        );
    }
}
