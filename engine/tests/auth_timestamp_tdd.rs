//! Live-auth public value compatibility, frozen before the owned timestamp cutover.
//! Serialize-only responses and supplied values do not establish authentication or expiry checks.
use cyanrex_engine::{
    models::auth::{AuthRole, LoginResponse, SessionResponse},
    services::auth_service::{LoginOk, SessionRecord},
    timestamp::UtcTimestamp,
};
use serde_json::{json, Value};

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

// Added only after the literal corpus passed with all four actual old public time fields.
fn owned_login_response_time(value: &LoginResponse) -> Option<UtcTimestamp> {
    value.expires_at
}

fn owned_session_response_time(value: &SessionResponse) -> Option<UtcTimestamp> {
    value.expires_at
}

fn owned_login_time(value: &LoginOk) -> UtcTimestamp {
    value.expires_at
}

fn owned_session_time(value: &SessionRecord) -> UtcTimestamp {
    value.expires_at
}

#[test]
fn live_auth_public_time_fields_are_owned_without_nanosecond_or_leap_flattening() {
    for (input, seconds, nanos) in [
        ("1970-01-01T00:00:01.000000001Z", 1, 1),
        ("1969-12-31T23:59:59.999999999Z", -1, 999_999_999),
        ("2016-12-31T23:59:60.250Z", 1_483_228_799, 1_250_000_000),
    ] {
        let time = owned_login_time(&login(input));
        assert_eq!(time.unix_seconds(), seconds);
        assert_eq!(time.subsec_nanoseconds(), nanos);
        assert_eq!(time.to_utc_string(), input);
        assert_eq!(owned_session_time(&session(input)), time);
        let response = LoginResponse {
            ok: true,
            message: "login success".into(),
            username: Some("synthetic-student".into()),
            role: Some(AuthRole::Student),
            expires_at: Some(input.parse().unwrap()),
        };
        assert_eq!(owned_login_response_time(&response), Some(time));
        let response = SessionResponse {
            authenticated: true,
            username: Some("synthetic-student".into()),
            role: Some(AuthRole::Student),
            expires_at: Some(input.parse().unwrap()),
        };
        assert_eq!(owned_session_response_time(&response), Some(time));
    }
    assert_eq!(
        owned_login_response_time(&LoginResponse {
            ok: false,
            message: "login failed".into(),
            username: None,
            role: None,
            expires_at: None,
        }),
        None
    );
    assert_eq!(
        owned_session_response_time(&SessionResponse {
            authenticated: false,
            username: None,
            role: None,
            expires_at: None,
        }),
        None
    );
}

fn login(timestamp: &str) -> LoginOk {
    LoginOk {
        token: "synthetic-token-not-a-credential".into(),
        username: "synthetic-student".into(),
        expires_at: timestamp.parse().unwrap(),
    }
}

fn session(timestamp: &str) -> SessionRecord {
    SessionRecord {
        token: "synthetic-token-not-a-credential".into(),
        username: "synthetic-student".into(),
        expires_at: timestamp.parse().unwrap(),
    }
}

fn expected_login(timestamp: Value, role: Value, message: &str, ok: bool) -> Value {
    json!({
        "ok": ok, "message": message, "username": "synthetic-student",
        "role": role, "expires_at": timestamp
    })
}

fn expected_session(timestamp: Value, role: Value, authenticated: bool) -> Value {
    json!({
        "authenticated": authenticated, "username": "synthetic-student",
        "role": role, "expires_at": timestamp
    })
}

#[test]
fn live_auth_responses_keep_complete_literal_timestamp_corpus_and_lowercase_roles() {
    for &(input, canonical) in TIMES {
        for (role, role_json) in [
            (AuthRole::Admin, "admin"),
            (AuthRole::Teacher, "teacher"),
            (AuthRole::Student, "student"),
        ] {
            let response = LoginResponse {
                ok: true,
                message: "login success".into(),
                username: Some("synthetic-student".into()),
                role: Some(role),
                expires_at: Some(input.parse().unwrap()),
            };
            let wanted = expected_login(json!(canonical), json!(role_json), "login success", true);
            assert_eq!(serde_json::to_value(response).unwrap(), wanted, "{input}");
            assert_eq!(wanted.as_object().unwrap().len(), 5);
            let response = SessionResponse {
                authenticated: true,
                username: Some("synthetic-student".into()),
                role: Some(role),
                expires_at: Some(input.parse().unwrap()),
            };
            let wanted = expected_session(json!(canonical), json!(role_json), true);
            assert_eq!(serde_json::to_value(response).unwrap(), wanted, "{input}");
            assert_eq!(wanted.as_object().unwrap().len(), 4);
        }
    }
}

#[test]
fn absent_auth_response_values_are_explicit_null_and_existing_messages_remain_literal() {
    for message in [
        "invalid username or password",
        "invalid otp",
        "too many login failures; try again later",
        "login failed",
    ] {
        let response = LoginResponse {
            ok: false,
            message: message.into(),
            username: None,
            role: None,
            expires_at: None,
        };
        assert_eq!(
            serde_json::to_value(response).unwrap(),
            json!({"ok": false, "message": message, "username": null, "role": null, "expires_at": null})
        );
    }
    let response = SessionResponse {
        authenticated: false,
        username: None,
        role: None,
        expires_at: None,
    };
    assert_eq!(
        serde_json::to_value(response).unwrap(),
        json!({"authenticated": false, "username": null, "role": null, "expires_at": null})
    );
}

#[test]
fn response_serialization_does_not_invent_flag_role_message_or_identity_coherence() {
    // These are supplied public values, not a promise that a route issues this combination.
    for flag in [false, true] {
        let response = LoginResponse {
            ok: flag,
            message: "literal message / 检查边界\nnot authentication evidence".into(),
            username: None,
            role: Some(AuthRole::Admin),
            expires_at: Some("1969-12-31T23:59:59.999999999Z".parse().unwrap()),
        };
        assert_eq!(
            serde_json::to_value(response).unwrap(),
            json!({
                "ok": flag, "message": "literal message / 检查边界\nnot authentication evidence",
                "username": null, "role": "admin", "expires_at": "1969-12-31T23:59:59.999999999Z"
            })
        );
        let response = SessionResponse {
            authenticated: flag,
            username: Some("synthetic-student".into()),
            role: None,
            expires_at: None,
        };
        assert_eq!(
            serde_json::to_value(response).unwrap(),
            expected_session(Value::Null, Value::Null, flag)
        );
    }
}

#[test]
fn public_login_and_cloned_session_keep_supplied_identity_and_raw_expiry_values() {
    for &(input, canonical) in TIMES {
        let login = login(input);
        let original = session(input);
        let copied = original.clone();
        assert_eq!(login.token, "synthetic-token-not-a-credential");
        assert_eq!(login.username, "synthetic-student");
        assert_eq!(copied.token, original.token);
        assert_eq!(copied.username, original.username);
        assert_eq!(copied.expires_at, original.expires_at);
        assert_eq!(copied.expires_at, login.expires_at);
        assert_eq!(serde_json::to_value(login.expires_at).unwrap(), canonical);
        assert_eq!(serde_json::to_value(copied.expires_at).unwrap(), canonical);
    }
}

#[test]
fn public_auth_expiry_equivalence_keeps_offsets_without_flattening_raw_leaps() {
    let utc = login("1970-01-01T00:00:01.123400Z");
    for equivalent in [
        "1970-01-01T01:00:01.123400+01:00",
        "1969-12-31T23:00:01.123400-01:00",
        "1970-1-1T0:0:1.1234UTC",
    ] {
        assert_eq!(login(equivalent).expires_at, utc.expires_at);
        assert_eq!(session(equivalent).expires_at, utc.expires_at);
    }
    let leap = login("2016-12-31T23:59:60.250Z");
    let next = login("2017-01-01T00:00:00.250Z");
    assert_ne!(leap.expires_at, next.expires_at);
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
