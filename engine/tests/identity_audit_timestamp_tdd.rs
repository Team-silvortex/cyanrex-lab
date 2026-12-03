//! Owned identity-audit recorded_at values, without inventing entry/receipt serde contracts.
//! Synthetic public carriers only: not SQL decoding, ledger validity, current-manager authority,
//! replay authorization, retirement SQL migration or timestamp SQL roundtrips. The nullable
//! retirement field is also type-pinned to owned time without adding an authorization claim.
use cyanrex_engine::{
    models::collaboration::{
        LegacyIdentityBinding, Principal, PrincipalKind, PrincipalRef, PrincipalStatus,
        WorkspaceRef,
    },
    services::collaboration_identity_store::{
        LegacyIdentityAction, LegacyIdentityAuditEntry, LegacyIdentityAuditKind,
        LegacyIdentityReceipt, StoredLegacyIdentity,
    },
    timestamp::UtcTimestamp,
};

fn scope() -> WorkspaceRef {
    WorkspaceRef {
        authority_id: "00000000-0000-4000-8000-000000000001".parse().unwrap(),
        workspace_id: "00000000-0000-4000-8000-000000000002".parse().unwrap(),
    }
}

fn entry(recorded_at: UtcTimestamp) -> LegacyIdentityAuditEntry {
    let principal_id = "00000000-0000-4000-8000-000000000003".parse().unwrap();
    LegacyIdentityAuditEntry {
        sequence: 1,
        workspace: scope(),
        principal_id,
        kind: LegacyIdentityAuditKind::Baseline,
        command_id: None,
        actor: None,
        action: None,
        request_digest: None,
        before: None,
        after: StoredLegacyIdentity {
            binding: LegacyIdentityBinding {
                authority_id: scope().authority_id,
                username: "synthetic-student".parse().unwrap(),
                principal_id,
            },
            account_id: "00000000-0000-4000-8000-000000000004".parse().unwrap(),
            principal: Principal {
                reference: PrincipalRef {
                    authority_id: scope().authority_id,
                    principal_id,
                },
                kind: PrincipalKind::Human,
                display_name: "synthetic-student".into(),
                status: PrincipalStatus::Active,
            },
            retired_at: None,
        },
        recorded_at,
    }
}

// Real public-field types, so textual source guards cannot conceal a missed model cutover.
fn owned_recorded_at(entry: &LegacyIdentityAuditEntry) -> UtcTimestamp {
    entry.recorded_at
}

fn owned_retirement(identity: &StoredLegacyIdentity) -> &Option<UtcTimestamp> {
    &identity.retired_at
}

#[test]
fn identity_audit_public_time_field_retains_literal_range_and_nanosecond_values() {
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
        assert_eq!(record.after.binding.principal_id, record.principal_id);
        assert_eq!(record.after.principal.status, PrincipalStatus::Active);
        assert!(owned_retirement(&record.after).is_none());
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
fn identity_receipt_keeps_before_after_and_replayed_independent_of_recorded_time() {
    let time = UtcTimestamp::parse_wire("2000-01-01T00:00:00.000000001Z").unwrap();
    let original = LegacyIdentityReceipt {
        entry: entry(time),
        replayed: false,
    };
    let mut replay = original.clone();
    replay.replayed = true;
    assert_eq!(original.entry, replay.entry);
    assert!(!original.replayed && replay.replayed);
    assert_ne!(original, replay);
    assert_eq!(owned_recorded_at(&replay.entry), time);
    assert_eq!(replay.entry.kind, LegacyIdentityAuditKind::Baseline);
    assert!(replay.entry.command_id.is_none() && replay.entry.actor.is_none());
    assert!(replay.entry.action.is_none() && replay.entry.request_digest.is_none());
    assert_eq!(replay.entry.before, original.entry.before);
    assert_eq!(replay.entry.after, original.entry.after);
    assert!(owned_retirement(&replay.entry.after).is_none());
}

#[test]
fn identity_audit_entry_equality_keeps_equivalent_offsets_and_identity_metadata() {
    let original = entry(UtcTimestamp::parse_wire("1970-01-01T00:00:01.123400Z").unwrap());
    assert_eq!(
        original,
        entry(UtcTimestamp::parse_wire("1970-01-01T01:00:01.123400+01:00").unwrap())
    );
    // Deliberate value changes only, not submissions claiming valid audit digests or authority.
    let mut changed = vec![original.clone(); 8];
    changed[0].sequence = 2;
    changed[1].kind = LegacyIdentityAuditKind::Bound;
    changed[2].command_id = Some("00000000-0000-4000-8000-000000000005".parse().unwrap());
    changed[3].actor = Some(PrincipalRef {
        authority_id: scope().authority_id,
        principal_id: "00000000-0000-4000-8000-000000000006".parse().unwrap(),
    });
    changed[4].action = Some(LegacyIdentityAction::Bind {
        username: original.after.binding.username.clone(),
        account_id: original.after.account_id,
    });
    changed[5].request_digest = Some("a".repeat(64).parse().unwrap());
    changed[6].before = Some(original.after.clone());
    changed[7].after.account_id = "00000000-0000-4000-8000-000000000007".parse().unwrap();
    for record in changed {
        assert_ne!(
            original, record,
            "time equivalence cannot erase identity audit pins"
        );
    }
}

#[test]
fn identity_audit_public_time_never_equates_raw_leap_with_flattened_midnight() {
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
