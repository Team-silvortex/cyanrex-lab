//! Supplied DurableSession values, frozen before the separate durable DB-time cutover.
//! No Session/Login serde, clock sampling, SQL, expiry decision or authentication claim.
use cyanrex_engine::{
    services::auth_service::durable_source::{DurableAccountRef, DurableLogin, DurableSession},
    timestamp::UtcTimestamp,
};
use serde_json::json;
use uuid::Uuid;

const TIMES: &[(&str, &str)] = &[
    ("1970-01-01T00:00:00Z", "1970-01-01T00:00:00Z"),
    ("1970-01-01T01:00:01+01:00", "1970-01-01T00:00:01Z"),
    ("1970-01-01T00:00:01.000000000Z", "1970-01-01T00:00:01Z"),
    ("1970-01-01T00:00:01.001000000Z", "1970-01-01T00:00:01.001Z"),
    (
        "1970-01-01T08:00:00.123400+08:00",
        "1970-01-01T00:00:00.123400Z",
    ),
    (
        "1970-01-01T00:00:01.000000001Z",
        "1970-01-01T00:00:01.000000001Z",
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
    ("2026-12-03t01:02:03z", "2026-12-03T01:02:03Z"),
    ("2026-12-03T09:02:03+0800", "2026-12-03T01:02:03Z"),
    ("-0001-01-01T00:00:00Z", "-0001-01-01T00:00:00Z"),
    ("-4712-01-01T00:00:00Z", "-4712-01-01T00:00:00Z"),
    ("0000-01-01T00:00:00Z", "0000-01-01T00:00:00Z"),
    ("+10000-01-01T00:00:00Z", "+10000-01-01T00:00:00Z"),
    ("-262143-01-01T00:00:00Z", "-262143-01-01T00:00:00Z"),
    (
        "+262142-12-31T23:59:59.999999999Z",
        "+262142-12-31T23:59:59.999999999Z",
    ),
    ("1969-12-31T23:59:60.250Z", "1969-12-31T23:59:60.250Z"),
    ("2016-12-31T23:59:60.250Z", "2016-12-31T23:59:60.250Z"),
    ("2017-01-01T00:59:60.250+01:00", "2016-12-31T23:59:60.250Z"),
    (
        "+262142-12-31T23:59:60.999999999Z",
        "+262142-12-31T23:59:60.999999999Z",
    ),
    (
        "2016-12-31T23:59:60.123456789999Z",
        "2016-12-31T23:59:60.123456789Z",
    ),
];

// Added only after the supplied-value corpus passed with the actual old public expiry field.
fn owned_session_expiry(value: &DurableSession) -> UtcTimestamp {
    value.expires_at
}

fn owned_login_expiry(value: &DurableLogin) -> UtcTimestamp {
    value.session.expires_at
}

#[test]
fn actual_public_durable_expiry_is_owned_without_nanosecond_or_raw_leap_flattening() {
    for (input, seconds, nanos) in [
        ("1970-01-01T00:00:01.000000001Z", 1, 1),
        ("1969-12-31T23:59:59.999999999Z", -1, 999_999_999),
        ("2016-12-31T23:59:60.250Z", 1_483_228_799, 1_250_000_000),
    ] {
        let value = session(input);
        let time = owned_session_expiry(&value);
        assert_eq!(time.unix_seconds(), seconds);
        assert_eq!(time.subsec_nanoseconds(), nanos);
        assert_eq!(time.to_utc_string(), input);
        let login = DurableLogin {
            token: "synthetic-token-not-a-credential".into(),
            session: value,
        };
        assert_eq!(owned_login_expiry(&login), time);
        assert_eq!(login.session.account, account());
    }
}

fn account() -> DurableAccountRef {
    DurableAccountRef {
        authority_id: Uuid::from_u128(1).try_into().unwrap(),
        username: "synthetic-account".parse().unwrap(),
        account_id: Uuid::from_u128(2).try_into().unwrap(),
    }
}

fn session(timestamp: &str) -> DurableSession {
    DurableSession {
        account: account(),
        expires_at: timestamp.parse().unwrap(),
    }
}

#[test]
fn supplied_durable_session_expiry_keeps_literal_values_and_clone_identity() {
    for &(input, canonical) in TIMES {
        let original = session(input);
        let copied = original.clone();
        assert_eq!(original, copied);
        assert_eq!(copied.account, account());
        assert_eq!(copied.account.authority_id.as_uuid(), Uuid::from_u128(1));
        assert_eq!(copied.account.username.as_str(), "synthetic-account");
        assert_eq!(copied.account.account_id.as_uuid(), Uuid::from_u128(2));
        assert_eq!(
            serde_json::to_value(original.expires_at).unwrap(),
            json!(canonical)
        );
        assert_eq!(
            serde_json::to_value(copied.expires_at).unwrap(),
            json!(canonical)
        );
    }
}

#[test]
fn supplied_durable_session_equality_preserves_offset_equivalence_and_raw_leap_identity() {
    let utc = session("1970-01-01T00:00:01.123400Z");
    for equivalent in [
        "1970-01-01T01:00:01.123400+01:00",
        "1969-12-31T23:00:01.123400-01:00",
        "1970-1-1T0:0:1.1234UTC",
    ] {
        assert_eq!(session(equivalent), utc);
    }
    let leap = session("2016-12-31T23:59:60.250Z");
    let next = session("2017-01-01T00:00:00.250Z");
    assert_ne!(leap, next);
    assert!(leap.expires_at < next.expires_at);
    assert_eq!(
        serde_json::to_value(leap.expires_at).unwrap(),
        "2016-12-31T23:59:60.250Z"
    );
    assert_eq!(
        serde_json::to_value(next.expires_at).unwrap(),
        "2017-01-01T00:00:00.250Z"
    );
}

#[test]
fn supplied_durable_session_equality_keeps_all_account_coordinates_and_expiry() {
    let original = session("2000-01-01T00:00:00Z");
    let mut changed = vec![original.clone(); 4];
    changed[0].account.authority_id = Uuid::from_u128(3).try_into().unwrap();
    changed[1].account.username = "another-account".parse().unwrap();
    changed[2].account.account_id = Uuid::from_u128(4).try_into().unwrap();
    changed[3].expires_at = "2000-01-01T00:00:00.000000001Z".parse().unwrap();
    for value in changed {
        assert_ne!(original, value);
    }
    assert_eq!(original.account, account());
}

#[test]
fn durable_login_keeps_its_supplied_token_and_nonserialized_session_value() {
    for &(input, canonical) in TIMES {
        let value = DurableLogin {
            token: "synthetic-token-not-a-credential".into(),
            session: session(input),
        };
        assert!(value.token == "synthetic-token-not-a-credential");
        assert_eq!(value.session.account, account());
        assert_eq!(value.session, session(canonical));
        assert_eq!(
            serde_json::to_value(value.session.expires_at).unwrap(),
            canonical
        );
    }
}

#[test]
fn durable_session_and_secret_carriers_keep_their_existing_source_trait_shapes() {
    // Positive Clone/Eq is exercised above. This source pin does not add serialization to a token.
    let source = include_str!("../src/services/auth_service/durable_source/mod.rs");
    let before = source.split_once("pub struct DurableSession {").unwrap().0;
    let derive = before.rsplit_once("#[derive(").unwrap().1;
    assert_eq!(derive.trim(), "Debug, Clone, PartialEq, Eq)]");
    let login = source.split_once("pub struct DurableLogin {").unwrap().1;
    let body = login.split_once('}').unwrap().0;
    assert_eq!(
        body.split_whitespace().collect::<String>(),
        "pubtoken:String,pubsession:DurableSession,"
    );
    let prefix = source.split_once("pub struct DurableLogin {").unwrap().0;
    let since_previous = prefix.rsplit_once('}').unwrap().1;
    assert!(!since_previous.contains("#[derive"));
    assert!(!source.contains("impl Serialize for DurableSession"));
    assert!(!source.contains("impl Serialize for DurableLogin"));
    assert!(!source.contains("impl std::fmt::Debug for DurableLogin"));
}
