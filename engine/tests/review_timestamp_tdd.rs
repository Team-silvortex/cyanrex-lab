//! ReviewRecord's owned-time cutover with literal old human-review JSON contracts.
//! Pure serde/value checks only; no SQL, current reviewer authority or data rewriting is tested.
use cyanrex_engine::{
    models::collaboration::{ReviewJudgment, ReviewRecord},
    timestamp::UtcTimestamp,
};
use serde_json::{json, Value};

fn workspace() -> Value {
    json!({
        "authority_id": "00000000-0000-4000-8000-000000000001",
        "workspace_id": "00000000-0000-4000-8000-000000000002"
    })
}

fn artifact(artifact_id: &str, revision_id: &str, digest: &str) -> Value {
    json!({
        "workspace": workspace(), "artifact_id": artifact_id,
        "revision_id": revision_id, "sha256": digest
    })
}

fn snapshot(created_at: Value) -> Value {
    json!({
        "schema_version": 1,
        "reference": {
            "workspace": workspace(),
            "review_id": "00000000-0000-4000-8000-000000000003", "revision": 2
        },
        "reviewer": {
            "authority_id": "00000000-0000-4000-8000-000000000001",
            "principal_id": "00000000-0000-4000-8000-000000000004"
        },
        "targets": [
            artifact("00000000-0000-4000-8000-000000000005",
                "00000000-0000-4000-8000-000000000006", &"a".repeat(64)),
            artifact("00000000-0000-4000-8000-000000000007",
                "00000000-0000-4000-8000-000000000008", &"b".repeat(64))
        ],
        "evidence": [artifact("00000000-0000-4000-8000-000000000009",
            "00000000-0000-4000-8000-00000000000a", &"c".repeat(64))],
        "judgment": {
            "source": "human", "policy": {"name": "sample.document.editorial", "version": 1},
            "verdict": "changes_requested", "comment": "请补充讨论依据。\nEvidence is not approval."
        },
        "supersedes": {
            "workspace": workspace(),
            "review_id": "00000000-0000-4000-8000-000000000003", "revision": 1
        },
        "created_at": created_at
    })
}

// Deliberate compile RED until the actual public field has the owned UTC type.
fn owned_created_at(record: &ReviewRecord) -> UtcTimestamp {
    record.created_at
}

fn decode(created_at: &str) -> ReviewRecord {
    serde_json::from_value(snapshot(json!(created_at))).unwrap()
}

#[test]
fn review_timestamp_serde_preserves_legacy_human_metadata_and_calendar_values() {
    for (input, canonical) in [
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
        (
            "2016-12-31T23:59:60.123456789999Z",
            "2016-12-31T23:59:60.123456789Z",
        ),
    ] {
        let mut source = serde_json::to_string_pretty(&snapshot(json!(input))).unwrap();
        source.push_str("\n\n");
        let original = source.as_bytes().to_vec();
        let record: ReviewRecord = serde_json::from_str(&source).unwrap();
        assert_eq!(
            owned_created_at(&record).to_utc_string(),
            canonical,
            "{input}"
        );
        assert_eq!(
            serde_json::to_value(&record).unwrap(),
            snapshot(json!(canonical)),
            "judgment/targets/evidence/supersedes must remain unchanged: {input}"
        );
        // Only this borrowed input buffer is checked; persisted SQL text is a separate boundary.
        assert_eq!(source.as_bytes(), original);
    }
}

#[test]
fn review_timestamp_autosi_keeps_zero_three_six_and_nine_digits() {
    for (input, canonical, nanos) in [
        ("1970-01-01T00:00:01.000Z", "1970-01-01T00:00:01Z", 0),
        (
            "1970-01-01T00:00:01.001000000Z",
            "1970-01-01T00:00:01.001Z",
            1_000_000,
        ),
        (
            "1970-01-01T00:00:01.123400000Z",
            "1970-01-01T00:00:01.123400Z",
            123_400_000,
        ),
        (
            "1970-01-01T00:00:01.000000001Z",
            "1970-01-01T00:00:01.000000001Z",
            1,
        ),
    ] {
        let record = decode(input);
        let time = owned_created_at(&record);
        assert_eq!(time.unix_seconds(), 1);
        assert_eq!(time.subsec_nanoseconds(), nanos);
        assert_eq!(time.to_utc_string(), canonical);
        assert_eq!(
            serde_json::to_value(&record).unwrap()["created_at"],
            canonical
        );
    }
}

#[test]
fn review_snapshot_and_outbox_equality_preserves_equivalent_offsets_and_exact_subjects() {
    let stored = decode("1970-01-01T00:00:01.123400Z");
    for equivalent in [
        "1970-01-01T01:00:01.123400+01:00",
        "1969-12-31T23:00:01.123400-01:00",
        "1970-1-1T0:0:1.1234UTC",
    ] {
        assert_eq!(stored, decode(equivalent));
    }
    let mut different = vec![stored.clone(); 4];
    let ReviewJudgment::Human { comment, .. } = &mut different[0].judgment else {
        panic!("the fixture must remain a human judgment");
    };
    comment.push('!');
    different[1].targets.reverse();
    different[2].evidence.clear();
    different[3].supersedes = None;
    for changed in different {
        assert_ne!(
            stored, changed,
            "time equivalence must not erase other record pins"
        );
    }
}

#[test]
fn review_snapshot_and_outbox_equality_never_flattens_a_raw_leap_claim() {
    let leap = decode("2016-12-31T23:59:60.250Z");
    let next = decode("2017-01-01T00:00:00.250Z");
    let left = owned_created_at(&leap);
    let right = owned_created_at(&next);
    assert_eq!(
        (left.unix_seconds(), left.subsec_nanoseconds()),
        (1_483_228_799, 1_250_000_000)
    );
    assert_eq!(
        (right.unix_seconds(), right.subsec_nanoseconds()),
        (1_483_228_800, 250_000_000)
    );
    let flattened = |value: UtcTimestamp| {
        i128::from(value.unix_seconds()) * 1_000_000_000 + i128::from(value.subsec_nanoseconds())
    };
    assert_eq!(flattened(left), flattened(right));
    assert_ne!(
        leap, next,
        "the reader must still detect unequal review metadata"
    );
    assert!(left < right);
    assert_eq!(
        serde_json::to_value(&leap).unwrap()["created_at"],
        "2016-12-31T23:59:60.250Z"
    );
}

#[test]
fn review_timestamp_first_revision_keeps_null_supersedes_and_the_human_judgment() {
    let mut first = snapshot(json!("1969-12-31T23:59:59.999999999Z"));
    first["reference"]["revision"] = json!(1);
    first["supersedes"] = Value::Null;
    let record: ReviewRecord = serde_json::from_value(first.clone()).unwrap();
    assert_eq!(owned_created_at(&record).unix_seconds(), -1);
    assert_eq!(owned_created_at(&record).subsec_nanoseconds(), 999_999_999);
    assert_eq!(serde_json::to_value(record).unwrap(), first);
}

#[test]
fn review_timestamp_rejects_old_invalid_time_values_and_wrong_json_types() {
    for invalid in [
        Value::Null,
        json!(0),
        json!(true),
        json!([]),
        json!({"time": "1970-01-01T00:00:00Z"}),
        json!(""),
        json!("2026-02-30T00:00:00Z"),
        json!("2026-12-03T01:02:03"),
        json!("2026-12-03T01:02:03+24:00"),
        json!("2026-12-03T01:02:03. Z"),
        json!("2026-12-03T01:02:03,123Z"),
        json!("2026-12-03T01:02:03+00:00:01"),
        json!("-262144-12-31T23:59:59Z"),
        json!("+262143-01-01T00:00:00Z"),
        json!("1970-01-01T00:00:00Z trailing-data"),
    ] {
        assert!(
            serde_json::from_value::<ReviewRecord>(snapshot(invalid.clone())).is_err(),
            "old invalid created_at must remain rejected: {invalid}"
        );
    }
}

#[test]
fn review_timestamp_cutover_keeps_required_field_and_deny_unknown_fields_boundaries() {
    let mut missing = snapshot(json!("1970-01-01T00:00:00Z"));
    missing.as_object_mut().unwrap().remove("created_at");
    assert!(serde_json::from_value::<ReviewRecord>(missing).is_err());

    let mut unknown = snapshot(json!("1970-01-01T00:00:00Z"));
    unknown["trusted_timestamp"] = json!(true);
    assert!(serde_json::from_value::<ReviewRecord>(unknown).is_err());

    let source = serde_json::to_string(&snapshot(json!("1970-01-01T00:00:00Z"))).unwrap();
    let duplicate = source.replacen(
        "\"created_at\":",
        "\"created_at\":\"1970-01-01T00:00:00Z\",\"created_at\":",
        1,
    );
    assert!(serde_json::from_str::<ReviewRecord>(&duplicate).is_err());
}
