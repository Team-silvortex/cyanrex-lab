//! Public policy-audit value compatibility for the owned recorded_at field.
//! Entries/receipts have no serde contract. These synthetic carriers prove neither SQL decoding,
//! ledger validity, current-manager authority, replay authorization nor timestamp SQL roundtrips.
use cyanrex_engine::{
    models::collaboration::{Membership, MembershipStatus, WorkspaceRef},
    services::collaboration_identity_store::{
        LegacyAccessPolicy, LegacyPolicyAuditEntry, LegacyPolicyReceipt, PolicyAuditKind,
        StoredLegacyAccessPolicy,
    },
    timestamp::UtcTimestamp,
};

fn scope() -> WorkspaceRef {
    WorkspaceRef {
        authority_id: "00000000-0000-4000-8000-000000000001".parse().unwrap(),
        workspace_id: "00000000-0000-4000-8000-000000000002".parse().unwrap(),
    }
}

fn entry(recorded_at: UtcTimestamp) -> LegacyPolicyAuditEntry {
    let principal_id = "00000000-0000-4000-8000-000000000003".parse().unwrap();
    LegacyPolicyAuditEntry {
        sequence: 1,
        workspace: scope(),
        principal_id,
        kind: PolicyAuditKind::Baseline,
        command_id: None,
        actor: None,
        request_digest: None,
        before: None,
        after: StoredLegacyAccessPolicy {
            policy: LegacyAccessPolicy {
                membership: Membership {
                    workspace: scope(),
                    principal_id,
                    role_refs: vec!["cyanrex.teaching.learner".parse().unwrap()],
                    status: MembershipStatus::Active,
                },
                deployment_granted: false,
            },
            revision: 1.try_into().unwrap(),
        },
        recorded_at,
    }
}

// A real public-field type check; a source-only guard cannot replace this compile RED.
fn owned_recorded_at(entry: &LegacyPolicyAuditEntry) -> UtcTimestamp {
    entry.recorded_at
}

#[test]
fn policy_audit_public_time_field_retains_literal_range_and_nanosecond_values() {
    for (source, canonical, nanos) in [
        ("1970-01-01T00:00:00Z", "1970-01-01T00:00:00Z", 0),
        (
            "1969-12-31T23:59:59.999999999Z",
            "1969-12-31T23:59:59.999999999Z",
            999_999_999,
        ),
        (
            "2000-01-01T00:00:00.000000001Z",
            "2000-01-01T00:00:00.000000001Z",
            1,
        ),
        (
            "2026-12-03T09:02:03.123400+08:00",
            "2026-12-03T01:02:03.123400Z",
            123_400_000,
        ),
        ("4713-01-01T00:00:00Z", "4713-01-01T00:00:00Z", 0),
        ("-4712-01-01T00:00:00Z", "-4712-01-01T00:00:00Z", 0),
        ("-262143-01-01T00:00:00Z", "-262143-01-01T00:00:00Z", 0),
        (
            "+262142-12-31T23:59:59.999999999Z",
            "+262142-12-31T23:59:59.999999999Z",
            999_999_999,
        ),
        (
            "2016-12-31T23:59:60.250Z",
            "2016-12-31T23:59:60.250Z",
            1_250_000_000,
        ),
    ] {
        let value = UtcTimestamp::parse_wire(source).unwrap();
        let record = entry(value);
        assert_eq!(owned_recorded_at(&record), value);
        assert_eq!(owned_recorded_at(&record).to_utc_string(), canonical);
        assert_eq!(owned_recorded_at(&record).subsec_nanoseconds(), nanos);
        assert_eq!(record.sequence, 1);
        assert_eq!(record.workspace, scope());
        assert_eq!(record.after.policy.membership.workspace, scope());
        assert!(!record.after.policy.deployment_granted);
    }
    assert_eq!(
        owned_recorded_at(&entry(UtcTimestamp::MIN)),
        UtcTimestamp::MIN
    );
    assert_eq!(
        owned_recorded_at(&entry(UtcTimestamp::MAX)),
        UtcTimestamp::MAX
    );
}

#[test]
fn policy_receipt_keeps_entry_metadata_and_replayed_separate_from_recorded_time() {
    let time = UtcTimestamp::parse_wire("2000-01-01T00:00:00.000000001Z").unwrap();
    let original = LegacyPolicyReceipt {
        entry: entry(time),
        replayed: false,
    };
    let mut replay = original.clone();
    replay.replayed = true;
    assert_eq!(original.entry, replay.entry);
    assert!(!original.replayed && replay.replayed);
    assert_ne!(original, replay);
    assert_eq!(owned_recorded_at(&replay.entry), time);
    assert_eq!(replay.entry.kind, PolicyAuditKind::Baseline);
    assert!(replay.entry.command_id.is_none() && replay.entry.actor.is_none());
    assert!(replay.entry.request_digest.is_none() && replay.entry.before.is_none());
    assert_eq!(replay.entry.after, original.entry.after);
}

#[test]
fn policy_audit_entry_equality_keeps_equivalent_offsets_and_every_existing_pin() {
    let original = entry(UtcTimestamp::parse_wire("1970-01-01T00:00:01.123400Z").unwrap());
    assert_eq!(
        original,
        entry(UtcTimestamp::parse_wire("1970-01-01T01:00:01.123400+01:00").unwrap())
    );
    // These are public value carriers, not submitted commands or validated ledger fixtures.
    let mut changed = vec![original.clone(); 7];
    changed[0].sequence = 2;
    changed[1].kind = PolicyAuditKind::Changed;
    changed[2].command_id = Some("00000000-0000-4000-8000-000000000004".parse().unwrap());
    changed[3].actor = Some(cyanrex_engine::models::collaboration::PrincipalRef {
        authority_id: scope().authority_id,
        principal_id: "00000000-0000-4000-8000-000000000005".parse().unwrap(),
    });
    changed[4].request_digest = Some("a".repeat(64).parse().unwrap());
    changed[5].before = Some(original.after.clone());
    changed[6].after.policy.deployment_granted = true;
    for record in changed {
        assert_ne!(
            original, record,
            "time equivalence cannot erase audit metadata"
        );
    }
}

#[test]
fn policy_audit_public_value_never_equates_raw_leap_with_flattened_midnight() {
    let leap = entry(UtcTimestamp::parse_wire("2016-12-31T23:59:60.250Z").unwrap());
    let next = entry(UtcTimestamp::parse_wire("2017-01-01T00:00:00.250Z").unwrap());
    let left = owned_recorded_at(&leap);
    let right = owned_recorded_at(&next);
    let flattened = |value: UtcTimestamp| {
        i128::from(value.unix_seconds()) * 1_000_000_000 + i128::from(value.subsec_nanoseconds())
    };
    assert_eq!(flattened(left), flattened(right));
    assert_eq!(left.subsec_nanoseconds(), 1_250_000_000);
    assert_ne!(leap, next);
}
