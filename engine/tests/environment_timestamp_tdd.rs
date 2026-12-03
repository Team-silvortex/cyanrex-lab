//! Literal EnvironmentReport Serialize output, frozen on the old actual field before cutover.
//! Pure public carriers only: no Deserialize/Eq contract, host probing, command execution or clocks.
use cyanrex_engine::{
    models::environment::{EnvironmentCheckItem, EnvironmentReport, RuntimeMode},
    timestamp::UtcTimestamp,
};
use serde_json::{json, Value};

fn report(timestamp: &str, runtime_mode: RuntimeMode) -> EnvironmentReport {
    EnvironmentReport {
        overall_ok: false,
        generated_at: UtcTimestamp::parse_wire(timestamp).unwrap(),
        runtime_mode,
        runtime_guidance: "Synthetic guidance; not evidence of this host's configuration".into(),
        checks: vec![
            EnvironmentCheckItem {
                name: "synthetic-first".into(),
                ok: true,
                detail: "First check: ordered metadata, 检查".into(),
            },
            EnvironmentCheckItem {
                name: "synthetic-second".into(),
                ok: false,
                detail: "Second check: no command was executed\nsecond line".into(),
            },
        ],
    }
}

// Added after the same literal Serialize corpus passed with the actual old public field.
fn owned_generated_at(report: &EnvironmentReport) -> UtcTimestamp {
    report.generated_at
}

#[test]
fn environment_public_generation_field_is_owned_without_precision_loss() {
    for (input, nanos) in [
        ("2000-01-01T00:00:00.000000001Z", 1),
        ("2016-12-31T23:59:60.250Z", 1_250_000_000),
        ("+262142-12-31T23:59:59.999999999Z", 999_999_999),
    ] {
        let value = report(input, RuntimeMode::NativeLinux);
        let time = owned_generated_at(&value);
        assert_eq!(time.subsec_nanoseconds(), nanos);
        assert_eq!(
            serde_json::to_value(value).unwrap(),
            expected(input, "native-linux")
        );
    }
}

fn expected(timestamp: &str, runtime_mode: &str) -> Value {
    json!({
        "overall_ok": false,
        "generated_at": timestamp,
        "runtime_mode": runtime_mode,
        "runtime_guidance": "Synthetic guidance; not evidence of this host's configuration",
        "checks": [
            {"name": "synthetic-first", "ok": true, "detail": "First check: ordered metadata, 检查"},
            {"name": "synthetic-second", "ok": false, "detail": "Second check: no command was executed\nsecond line"}
        ]
    })
}

#[test]
fn environment_report_serializes_literal_legacy_times_and_all_five_fields() {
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
        let value = serde_json::to_value(report(input, RuntimeMode::NativeLinux)).unwrap();
        assert_eq!(value, expected(canonical, "native-linux"), "{input}");
        assert_eq!(value.as_object().unwrap().len(), 5);
    }
}

#[test]
fn environment_report_autosi_retains_zero_three_six_and_nine_digits() {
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
            serde_json::to_value(report(input, RuntimeMode::NativeLinux)).unwrap(),
            expected(canonical, "native-linux")
        );
    }
}

#[test]
fn environment_report_preserves_all_runtime_spellings_and_check_order() {
    for (runtime, wire) in [
        (RuntimeMode::NativeLinux, "native-linux"),
        (RuntimeMode::Wsl2, "wsl2"),
        (RuntimeMode::Docker, "docker"),
    ] {
        assert_eq!(
            serde_json::to_value(report("2000-01-01T00:00:00Z", runtime)).unwrap(),
            expected("2000-01-01T00:00:00Z", wire)
        );
    }
    let mut reordered = report("2000-01-01T00:00:00Z", RuntimeMode::Docker);
    reordered.checks.swap(0, 1);
    assert_eq!(
        serde_json::to_value(reordered).unwrap(),
        json!({
            "overall_ok": false,
            "generated_at": "2000-01-01T00:00:00Z",
            "runtime_mode": "docker",
            "runtime_guidance": "Synthetic guidance; not evidence of this host's configuration",
            "checks": [
                {"name": "synthetic-second", "ok": false, "detail": "Second check: no command was executed\nsecond line"},
                {"name": "synthetic-first", "ok": true, "detail": "First check: ordered metadata, 检查"}
            ]
        })
    );
}

#[test]
fn environment_report_keeps_empty_checks_and_guidance_as_explicit_serialized_values() {
    // Public carrier serialization only, not a claim that an empty real inspection is successful.
    let mut value = report("1970-01-01T00:00:00Z", RuntimeMode::Docker);
    value.overall_ok = true;
    value.checks.clear();
    value.runtime_guidance.clear();
    assert_eq!(
        serde_json::to_value(value).unwrap(),
        json!({
            "overall_ok": true,
            "generated_at": "1970-01-01T00:00:00Z",
            "runtime_mode": "docker",
            "runtime_guidance": "",
            "checks": []
        })
    );
}
