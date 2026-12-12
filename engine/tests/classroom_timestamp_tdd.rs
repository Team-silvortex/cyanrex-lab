//! Actual Classroom invitation Serialize output, frozen before the owned-time cutover.
//! Synthetic supplied DTO values only: no discovery, clock, redemption, SQL or authority claim.
#[path = "runner_time/wire.rs"]
mod wire;
use cyanrex_engine::{
    models::classroom::{ClassroomInvitation, ClassroomInvitationView, ClassroomInvitations},
    timestamp::UtcTimestamp,
};
use serde::Serialize;
use serde_json::{json, Value};
use wire::{FrozenTime, TIMES};

// Freeze the old field order and timestamp representation independently of the live DTO.
#[derive(Serialize)]
struct LegacyInvitationView {
    invite_id: String,
    username: String,
    expires_at: FrozenTime,
}

#[derive(Serialize)]
struct LegacyInvitation {
    #[serde(flatten)]
    invitation: LegacyInvitationView,
    join_url: String,
}

fn view(timestamp: &str, id: &str, username: &str) -> ClassroomInvitationView {
    ClassroomInvitationView {
        invite_id: id.into(),
        username: username.into(),
        expires_at: timestamp.parse().unwrap(),
    }
}

fn legacy(timestamp: &str, id: &str, username: &str) -> LegacyInvitationView {
    LegacyInvitationView {
        invite_id: id.into(),
        username: username.into(),
        expires_at: timestamp.parse::<FrozenTime>().unwrap(),
    }
}

// Added only after all five Serialize tests passed with the actual old public expiry field.
fn owned_expiry(value: &ClassroomInvitationView) -> UtcTimestamp {
    value.expires_at
}

#[test]
fn classroom_public_expiry_accepts_and_returns_owned_values_without_flattening() {
    for (input, seconds, nanos) in [
        ("1970-01-01T00:00:01.000000001Z", 1, 1),
        ("1969-12-31T23:59:59.999999999Z", -1, 999_999_999),
        ("2016-12-31T23:59:60.250Z", 1_483_228_799, 1_250_000_000),
    ] {
        let owned = UtcTimestamp::parse_wire(input).unwrap();
        let value = ClassroomInvitationView {
            invite_id: "synthetic-owned-invite".into(),
            username: "synthetic-owned-student".into(),
            expires_at: owned,
        };
        let expiry = owned_expiry(&value);
        assert_eq!(expiry, owned);
        assert_eq!(expiry.unix_seconds(), seconds);
        assert_eq!(expiry.subsec_nanoseconds(), nanos);
        assert_eq!(
            serde_json::to_value(value).unwrap(),
            expected(input, "synthetic-owned-invite", "synthetic-owned-student")
        );
    }
}

fn expected(timestamp: &str, id: &str, username: &str) -> Value {
    json!({"invite_id": id, "username": username, "expires_at": timestamp})
}

#[test]
fn classroom_expiry_serialization_matches_frozen_chrono_and_literal_precision_profiles() {
    for &(input, canonical) in TIMES {
        let actual = view(input, "synthetic-invite", "synthetic-student");
        let oracle = legacy(input, "synthetic-invite", "synthetic-student");
        let literal = expected(canonical, "synthetic-invite", "synthetic-student");
        assert_eq!(serde_json::to_value(&oracle).unwrap(), literal, "{input}");
        assert_eq!(serde_json::to_value(&actual).unwrap(), literal, "{input}");
        assert_eq!(
            serde_json::to_vec(&actual).unwrap(),
            serde_json::to_vec(&oracle).unwrap(),
            "{input}"
        );
        assert_eq!(serde_json::to_value(actual.clone()).unwrap(), literal);
        assert_eq!(literal.as_object().unwrap().len(), 3);
    }
}

#[test]
fn classroom_invitation_keeps_the_flattened_four_field_contract_and_supplied_fragment() {
    let join_url = "https://synthetic.invalid/join#invite=synthetic-not-a-credential&classroom=synthetic&protocol=1";
    for &(input, canonical) in TIMES {
        let actual = ClassroomInvitation {
            invitation: view(input, "synthetic-invite", "synthetic-student"),
            join_url: join_url.into(),
        };
        let oracle = LegacyInvitation {
            invitation: legacy(input, "synthetic-invite", "synthetic-student"),
            join_url: join_url.into(),
        };
        let literal = json!({"invite_id": "synthetic-invite", "username": "synthetic-student",
            "expires_at": canonical, "join_url": join_url});
        assert_eq!(serde_json::to_value(&actual).unwrap(), literal, "{input}");
        assert_eq!(serde_json::to_value(&oracle).unwrap(), literal, "{input}");
        assert_eq!(
            serde_json::to_vec(&actual).unwrap(),
            serde_json::to_vec(&oracle).unwrap()
        );
        assert_eq!(literal.as_object().unwrap().len(), 4);
        assert!(literal.get("invitation").is_none());
    }
}

#[test]
fn classroom_inventory_serialization_keeps_explicit_empty_array_and_supplied_order() {
    assert_eq!(
        serde_json::to_value(ClassroomInvitations {
            invitations: vec![]
        })
        .unwrap(),
        json!({"invitations": []})
    );
    let actual = ClassroomInvitations {
        invitations: vec![
            view("2000-01-01T00:00:00.001Z", "synthetic-z", "student-z"),
            view("2000-01-01T00:00:00.001Z", "synthetic-a", "student-a"),
            view(
                "1969-12-31T23:59:60.250Z",
                "synthetic-first",
                "student-first",
            ),
        ],
    };
    let oracle = vec![
        legacy("2000-01-01T00:00:00.001Z", "synthetic-z", "student-z"),
        legacy("2000-01-01T00:00:00.001Z", "synthetic-a", "student-a"),
        legacy(
            "1969-12-31T23:59:60.250Z",
            "synthetic-first",
            "student-first",
        ),
    ];
    let literal = json!({"invitations": [
        expected("2000-01-01T00:00:00.001Z", "synthetic-z", "student-z"),
        expected("2000-01-01T00:00:00.001Z", "synthetic-a", "student-a"),
        expected("1969-12-31T23:59:60.250Z", "synthetic-first", "student-first"),
    ]});
    assert_eq!(serde_json::to_value(actual).unwrap(), literal);
    assert_eq!(
        serde_json::to_value(oracle).unwrap(),
        literal["invitations"]
    );
    assert_eq!(literal.as_object().unwrap().len(), 1);
}

#[test]
fn classroom_expiry_output_keeps_raw_leap_identity_distinct_from_the_next_second() {
    let leap = view("2016-12-31T23:59:60.250Z", "synthetic", "student");
    let next = view("2017-01-01T00:00:00.250Z", "synthetic", "student");
    assert_ne!(
        serde_json::to_value(&leap).unwrap(),
        serde_json::to_value(next).unwrap()
    );
    assert_eq!(leap.expires_at.unix_seconds(), 1_483_228_799);
    assert_eq!(leap.expires_at.subsec_nanoseconds(), 1_250_000_000);
    assert_eq!(
        serde_json::to_value(leap).unwrap(),
        expected("2016-12-31T23:59:60.250Z", "synthetic", "student")
    );
}

#[test]
fn classroom_invitation_carriers_keep_their_existing_serialize_only_trait_shapes() {
    let source = include_str!("../src/models/classroom.rs");
    for (name, derive) in [
        ("ClassroomInvitationView", "Clone, Serialize"),
        ("ClassroomInvitation", "Serialize"),
        ("ClassroomInvitations", "Serialize"),
    ] {
        let prefix = source
            .split_once(&format!("pub struct {name} {{"))
            .unwrap()
            .0;
        assert_eq!(
            prefix.rsplit_once("#[derive(").unwrap().1.trim(),
            format!("{derive})]")
        );
        for custom in ["Deserialize", "Debug"] {
            assert!(!source.contains(&format!("impl {custom} for {name}")));
        }
    }
}
