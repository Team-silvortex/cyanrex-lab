//! Actual recorded Event serde and public query values, frozen before their time cutover.
//! No EventBus operations, clocks, SQL, persistence, filtering or authorization are exercised.
use cyanrex_engine::{
    models::event::{Event, EventCategory, EventColor, EventSeverity},
    services::event_bus::EventQueryFilters,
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

// Added only after the literal corpus passed against the actual old public fields.
fn owned_event_time(value: &Event) -> UtcTimestamp {
    value.timestamp
}

fn owned_filter_start(value: &EventQueryFilters<'_>) -> Option<UtcTimestamp> {
    value.start
}

fn owned_filter_end(value: &EventQueryFilters<'_>) -> Option<UtcTimestamp> {
    value.end
}

#[test]
fn recorded_event_and_public_filter_times_are_owned_raw_values() {
    for (input, seconds, nanos) in [
        ("1970-01-01T00:00:01.000000001Z", 1, 1),
        ("1969-12-31T23:59:59.999999999Z", -1, 999_999_999),
        ("2016-12-31T23:59:60.250Z", 1_483_228_799, 1_250_000_000),
    ] {
        let row = event(input);
        let time = owned_event_time(&row);
        assert_eq!(time.unix_seconds(), seconds);
        assert_eq!(time.subsec_nanoseconds(), nanos);
        assert_eq!(time.to_utc_string(), input);
        let filters = EventQueryFilters {
            start: Some(input.parse().unwrap()),
            end: Some(input.parse().unwrap()),
            ..Default::default()
        };
        assert_eq!(owned_filter_start(&filters), Some(time));
        assert_eq!(owned_filter_end(&filters), Some(time));
        assert_eq!(serde_json::to_value(row).unwrap(), expected(input));
    }
    let empty = EventQueryFilters::default();
    assert_eq!(owned_filter_start(&empty), None);
    assert_eq!(owned_filter_end(&empty), None);
}

fn event(timestamp: &str) -> Event {
    Event {
        username: "synthetic-owner".into(),
        timestamp: timestamp.parse().unwrap(),
        source: "synthetic-source / 检查边界".into(),
        event_type: "synthetic.not-execution-evidence".into(),
        category: EventCategory::Platform,
        severity: EventSeverity::Warning,
        // Existing public serde does not derive or overwrite color from severity.
        color: EventColor::Red,
        payload: json!({
            "message": "synthetic nested data\nnot authority",
            "items": [null, true, -7, "检查边界"],
            "timestamp": "not a timestamp to be parsed",
            "category": "not an EventCategory"
        }),
    }
}

fn expected(timestamp: &str) -> Value {
    json!({
        "username": "synthetic-owner", "timestamp": timestamp,
        "source": "synthetic-source / 检查边界",
        "event_type": "synthetic.not-execution-evidence",
        "category": "platform", "severity": "warning", "color": "red",
        "payload": {
            "message": "synthetic nested data\nnot authority",
            "items": [null, true, -7, "检查边界"],
            "timestamp": "not a timestamp to be parsed",
            "category": "not an EventCategory"
        }
    })
}

#[test]
fn recorded_event_literal_timestamp_corpus_preserves_complete_json_and_roundtrip() {
    for &(input, canonical) in TIMES {
        let wanted = expected(canonical);
        assert_eq!(
            serde_json::to_value(event(input)).unwrap(),
            wanted,
            "{input}"
        );
        assert_eq!(wanted.as_object().unwrap().len(), 8);
        let mut original = wanted.clone();
        original["timestamp"] = json!(input);
        let mut text = serde_json::to_string_pretty(&original).unwrap();
        text.push_str("\n\n");
        let untouched = text.as_bytes().to_vec();
        let decoded: Event = serde_json::from_str(&text).unwrap();
        assert_eq!(serde_json::to_value(decoded).unwrap(), wanted, "{input}");
        assert_eq!(text.as_bytes(), untouched);
    }
}

#[test]
fn recorded_event_required_fields_and_invalid_times_remain_rejected() {
    let valid = expected("2000-01-01T00:00:00Z");
    for key in [
        "username",
        "timestamp",
        "source",
        "event_type",
        "category",
        "severity",
        "color",
        "payload",
    ] {
        let mut missing = valid.clone();
        missing.as_object_mut().unwrap().remove(key);
        assert!(
            serde_json::from_value::<Event>(missing).is_err(),
            "missing {key}"
        );
        if key != "payload" {
            let mut null = valid.clone();
            null[key] = Value::Null;
            assert!(serde_json::from_value::<Event>(null).is_err(), "null {key}");
        }
    }
    for invalid in [
        Value::Null,
        json!(0),
        json!(true),
        json!([]),
        json!({"time": "2000-01-01T00:00:00Z"}),
        json!(""),
        json!("2000-01-01"),
        json!("2000-01-01T00:00:00"),
        json!("2026-02-30T00:00:00Z"),
        json!("2000-01-01T24:00:00Z"),
        json!("2000-01-01T00:00:61Z"),
        json!("+262143-01-01T00:00:00Z"),
        json!("-262144-12-31T23:59:59Z"),
        json!("infinity"),
        json!("-infinity"),
        json!("+262142-12-31T23:59:59-00:01"),
        json!("-262143-01-01T00:00:00+00:01"),
    ] {
        let mut original = valid.clone();
        original["timestamp"] = invalid;
        assert!(serde_json::from_value::<Event>(original).is_err());
    }
}

#[test]
fn recorded_event_unknown_fields_are_accepted_and_all_known_duplicates_rejected() {
    let canonical = expected("2000-01-01T00:00:00Z");
    let mut future = canonical.clone();
    future["future_metadata"] = json!({"ignored": [null, true, "not authority"]});
    let row: Event = serde_json::from_value(future).unwrap();
    assert_eq!(serde_json::to_value(row).unwrap(), canonical);
    let text = serde_json::to_string(&canonical).unwrap();
    for (key, value) in canonical.as_object().unwrap() {
        let duplicate = format!("{},\"{key}\":{value}}}", &text[..text.len() - 1]);
        assert!(
            serde_json::from_str::<Event>(&duplicate).is_err(),
            "duplicate {key}"
        );
    }
}

#[test]
fn recorded_event_category_severity_and_color_remain_independent_public_values() {
    for (category, category_json) in [
        (EventCategory::Kernel, "kernel"),
        (EventCategory::Platform, "platform"),
    ] {
        for (severity, severity_json) in [
            (EventSeverity::Success, "success"),
            (EventSeverity::Warning, "warning"),
            (EventSeverity::Error, "error"),
        ] {
            for (color, color_json) in [
                (EventColor::Green, "green"),
                (EventColor::Yellow, "yellow"),
                (EventColor::Red, "red"),
            ] {
                let mut row = event("2000-01-01T00:00:00Z");
                row.category = category;
                row.severity = severity;
                row.color = color;
                let mut wanted = expected("2000-01-01T00:00:00Z");
                wanted["category"] = json!(category_json);
                wanted["severity"] = json!(severity_json);
                wanted["color"] = json!(color_json);
                assert_eq!(serde_json::to_value(row).unwrap(), wanted);
                let decoded: Event = serde_json::from_value(wanted.clone()).unwrap();
                assert_eq!(decoded.category, category);
                assert_eq!(decoded.severity, severity);
                assert_eq!(decoded.color, color);
                assert_eq!(serde_json::to_value(decoded).unwrap(), wanted);
            }
        }
    }
    for (severity, color) in [
        (EventSeverity::Success, EventColor::Green),
        (EventSeverity::Warning, EventColor::Yellow),
        (EventSeverity::Error, EventColor::Red),
    ] {
        assert_eq!(severity.color(), color);
    }
    for (key, invalids) in [
        ("category", ["Kernel", "unknown", "success"]),
        ("severity", ["Warning", "unknown", "green"]),
        ("color", ["Red", "unknown", "error"]),
    ] {
        for invalid in invalids {
            let mut original = expected("2000-01-01T00:00:00Z");
            original[key] = json!(invalid);
            assert!(serde_json::from_value::<Event>(original).is_err());
        }
    }
}

#[test]
fn recorded_event_payload_remains_arbitrary_json_including_null_and_nested_timestamp_text() {
    for payload in [
        Value::Null,
        json!(true),
        json!(i64::MIN),
        json!(u64::MAX),
        json!("a payload / 检查边界"),
        json!([null, false, 7, {"timestamp": "infinity"}]),
        json!({"username": "not the event owner", "timestamp": "+9999999-invalid", "nested": []}),
    ] {
        let mut row = event("2000-01-01T00:00:00Z");
        row.payload = payload.clone();
        let mut wanted = expected("2000-01-01T00:00:00Z");
        wanted["payload"] = payload;
        assert_eq!(serde_json::to_value(row).unwrap(), wanted);
        let decoded: Event = serde_json::from_value(wanted.clone()).unwrap();
        assert_eq!(serde_json::to_value(decoded).unwrap(), wanted);
    }
}

#[test]
fn public_event_filter_bounds_preserve_values_without_normalizing_other_fields() {
    for &(input, canonical) in TIMES {
        let filters = EventQueryFilters {
            category: Some(" Kernel "),
            severity: Some("WARNING"),
            limit: Some(0),
            since_minutes: Some(i64::MAX),
            start: Some(input.parse().unwrap()),
            end: Some(input.parse().unwrap()),
        };
        let copied = filters;
        assert_eq!(copied.category, Some(" Kernel "));
        assert_eq!(copied.severity, Some("WARNING"));
        assert_eq!(copied.limit, Some(0));
        assert_eq!(copied.since_minutes, Some(i64::MAX));
        assert_eq!(copied.start, Some(event(input).timestamp));
        assert_eq!(copied.end, copied.start);
        assert_eq!(serde_json::to_value(copied.start).unwrap(), canonical);
        assert_eq!(serde_json::to_value(copied.end).unwrap(), canonical);
        for start_only in [true, false] {
            let one = EventQueryFilters {
                start: if start_only { filters.start } else { None },
                end: if start_only { None } else { filters.end },
                ..Default::default()
            };
            assert_eq!(one.start.is_some(), start_only);
            assert_eq!(one.end.is_some(), !start_only);
            assert!(one.category.is_none() && one.severity.is_none());
            assert!(one.limit.is_none() && one.since_minutes.is_none());
        }
    }
    let empty = EventQueryFilters::default();
    assert!(empty.start.is_none() && empty.end.is_none());
    assert_eq!(serde_json::to_value(empty.start).unwrap(), Value::Null);
    assert_eq!(serde_json::to_value(empty.end).unwrap(), Value::Null);
    // Public fields retain caller values; checked read validation is a separate boundary.
    let reversed = EventQueryFilters {
        start: Some("2017-01-01T00:00:00.250Z".parse().unwrap()),
        end: Some("2016-12-31T23:59:60.250Z".parse().unwrap()),
        since_minutes: Some(-1),
        ..Default::default()
    };
    assert!(reversed.start > reversed.end);
    assert_eq!(reversed.since_minutes, Some(-1));
    assert_eq!(
        serde_json::to_value(reversed.start).unwrap(),
        "2017-01-01T00:00:00.250Z"
    );
    assert_eq!(
        serde_json::to_value(reversed.end).unwrap(),
        "2016-12-31T23:59:60.250Z"
    );
}
