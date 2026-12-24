use super::*;
use serde_json::{json, Value};

fn source() -> Value {
    serde_json::from_str(SOURCE).unwrap()
}

fn reject(value: Value) {
    assert!(matches!(validate(&value.to_string()), Err(INVALID)));
}

#[test]
fn order_does_not_bind_converters_and_safe_per_format_labels_and_limits_can_change() {
    let mut catalog = source();
    let entries = catalog["plugins"].as_array_mut().unwrap();
    entries.reverse();
    let minutes = entries.iter_mut().find(|p| p["id"] == "minutes").unwrap();
    minutes["maxInputBytes"] = json!(512);
    minutes["outputs"][0]["filename"] = json!("session-1.txt");
    let packs = validate(&catalog.to_string()).unwrap();
    assert_eq!(packs[0].name, "gewyvern.release-gate");
    assert_eq!(packs[1].name, "cyanrex.meeting-minutes");
    assert_eq!(packs[1].max_input_bytes, 512);
    assert_eq!(packs[1].outputs[0].0.filename, "session-1.txt");
    assert_eq!(packs[2].name, "cyanrex.ebpf-lesson");
}

#[test]
fn language_slots_and_input_budgets_are_pinned_per_converter() {
    for (plugin, output, field, value) in [
        (0, 0, "language", json!("c")),
        (1, 0, "filename", json!("lesson.bpf.c")),
        (2, 0, "language", json!("plaintext")),
        (2, 0, "language", json!(null)),
        (2, 0, "language", json!("rust")),
        (2, 0, "filename", json!("../example.bpf.c")),
        (2, 0, "filename", json!("lesson.txt")),
        (2, 1, "language", json!("c")),
    ] {
        let mut catalog = source();
        catalog["plugins"][plugin]["outputs"][output][field] = value;
        reject(catalog);
    }
    let mut catalog = source();
    catalog["plugins"][2]["maxInputBytes"] = json!(2_097_153);
    reject(catalog);
}

#[test]
fn only_strict_objects_with_unambiguous_fields_and_integer_versions_are_allowed() {
    for (key, replacement) in [
        ("\"version\": 1", "\"version\": 1.0"),
        ("\"format\":", "\"format\":\"other\",\"format\":"),
        (
            "\"maxInputBytes\":",
            "\"maxInputBytes\":1,\"maxInputBytes\":",
        ),
        (
            "\"filename\":",
            "\"filename\":\"other.txt\",\"file\\u006eame\":",
        ),
    ] {
        let bad = SOURCE.replacen(key, replacement, 1);
        assert_ne!(bad, SOURCE);
        assert!(matches!(validate(&bad), Err(INVALID)));
    }
    let mut catalog = source();
    let output = &mut catalog["plugins"][0]["outputs"][0];
    *output = json!([output["id"], output["filename"], output["optional"]]);
    reject(catalog);
    for path in ["", "/plugins/0", "/plugins/0/outputs/0"] {
        let mut catalog = source();
        catalog.pointer_mut(path).unwrap()["unexpected"] = json!(true);
        reject(catalog);
    }
}

#[test]
fn missing_repeated_or_mismatched_converters_and_incompatible_output_slots_are_rejected() {
    let mut catalog = source();
    let entries = catalog["plugins"].as_array_mut().unwrap();
    let copy = entries[0].clone();
    entries.push(copy);
    reject(catalog);
    let mut catalog = source();
    catalog["plugins"].as_array_mut().unwrap().pop();
    reject(catalog);
    for (path, value) in [
        ("/format", json!("other")),
        ("/version", json!(2)),
        ("/input", json!("text/plain")),
        ("/output", json!("other")),
        ("/outputVersion", json!(2)),
        ("/language", json!("other")),
        ("/plugins/0/id", json!("unknown")),
        ("/plugins/0/name", json!("unknown.format")),
        ("/plugins/0/version", json!(2)),
        ("/plugins/0/titleKey", json!("unknown")),
        ("/plugins/0/hintKey", json!("unknown")),
        ("/plugins/0/maxInputBytes", json!(0)),
        ("/plugins/0/maxInputBytes", json!(262145)),
        ("/plugins/0/outputs", json!([])),
        ("/plugins/0/outputs/0/optional", json!(true)),
        ("/plugins/0/outputs/0/id", json!("unknown")),
        ("/plugins/0/outputs/0/filename", json!("../file.txt")),
        (
            "/plugins/0/outputs/0/filename",
            json!("a".repeat(65) + ".txt"),
        ),
        ("/plugins/0/outputs/0/filename", json!("1.txt")),
        ("/plugins/0/outputs/0/filename", json!("source.rs")),
        (
            "/plugins/0/outputs/0/filename",
            source()["plugins"][1]["outputs"][0]["filename"].clone(),
        ),
    ] {
        let mut catalog = source();
        *catalog.pointer_mut(path).unwrap() = value;
        reject(catalog);
    }
}
