use cyanrex_engine::{
    domain_packs::{task_payload_adapters, task_payload_catalog_json},
    models::collaboration::VersionedName,
    services::task_draft_import::{TaskDraftPublicationPlan, TaskPayloadAdapter},
};
use serde_json::{json, Value};

const REPORT: &[u8] = include_bytes!("fixtures/gewyvern/release-gate.json");
const NOTES: &[u8] = include_bytes!("fixtures/meeting-minutes.json");
const LESSON: &[u8] = include_bytes!("fixtures/ebpf-lesson.json");

fn schema(name: &str, version: u64) -> VersionedName {
    VersionedName {
        name: name.parse().unwrap(),
        version: version.try_into().unwrap(),
    }
}

#[test]
fn the_embedded_listing_matches_real_conversion_limits_and_output_labels() {
    let listing = task_payload_catalog_json().unwrap();
    assert_eq!(
        listing,
        include_str!("../src/domain_packs/task-payload-catalog.json")
    );
    let catalog: Value = serde_json::from_str(listing).unwrap();
    let adapters = task_payload_adapters();
    let plugins = catalog["plugins"].as_array().unwrap();
    assert_eq!(plugins.len(), adapters.len());
    for plugin in plugins {
        let schema = schema(
            plugin["name"].as_str().unwrap(),
            plugin["version"].as_u64().unwrap(),
        );
        let adapter = TaskPayloadAdapter::select(&adapters, &schema).unwrap();
        assert_eq!(plugin["maxInputBytes"], adapter.max_input_bytes());
        let input = match plugin["id"].as_str().unwrap() {
            "minutes" => NOTES,
            "gewyvern" => REPORT,
            "ebpf" => LESSON,
            _ => panic!("missing payload fixture"),
        };
        let prepared = adapter.prepare(input).unwrap();
        let draft: Value = serde_json::from_slice(prepared.as_bytes()).unwrap();
        assert_eq!(draft["format"], catalog["output"]);
        assert_eq!(draft["version"], catalog["outputVersion"]);
        let outputs = plugin["outputs"].as_array().unwrap();
        let payload = draft["payload"].as_array().unwrap();
        assert_eq!(payload.len(), outputs.len());
        for (item, output) in payload.iter().zip(outputs) {
            assert_eq!(item["id"], output["id"]);
            assert_eq!(item["filename"], output["filename"]);
            assert_eq!(
                item["language"],
                *output.get("language").unwrap_or(&catalog["language"])
            );
        }
    }
}

#[test]
fn teaching_content_is_portable_text_without_runtime_or_assessment_fields() {
    let adapters = task_payload_adapters();
    let pin = schema("cyanrex.ebpf-lesson", 1);
    let adapter = TaskPayloadAdapter::select(&adapters, &pin).unwrap();
    assert!(TaskPayloadAdapter::select(&adapters, &schema("cyanrex.ebpf-lesson", 2)).is_err());
    let draft = adapter.prepare(LESSON).unwrap();
    assert_eq!(
        draft.as_bytes(),
        include_bytes!("../../examples/ebpf-lesson.json")
    );
    assert!(adapter.prepare(draft.as_bytes()).is_err());
    for other in &adapters {
        if other.input_schema() != &pin {
            assert!(other.prepare(LESSON).is_err());
        }
    }
    let mut input: Value = serde_json::from_slice(LESSON).unwrap();
    for blank in [None, Some("\t\r\n　")] {
        input.as_object_mut().unwrap().remove("notes");
        if let Some(text) = blank {
            input["notes"] = json!(text);
        }
        let draft = adapter
            .prepare(&serde_json::to_vec(&input).unwrap())
            .unwrap();
        let parsed: Value = serde_json::from_slice(draft.as_bytes()).unwrap();
        assert_eq!(parsed["payload"].as_array().unwrap().len(), 1);
        assert_eq!(parsed["payload"][0]["text"], input["source"]);
        assert_eq!(parsed["payload"][0]["language"], "c");
    }
}

#[test]
fn every_bundled_template_round_trips_as_content_without_inheriting_runtime_metadata() {
    use cyanrex_engine::domain_packs::ebpf_teaching::EbpfTeachingPack;
    let adapters = task_payload_adapters();
    let adapter = TaskPayloadAdapter::select(&adapters, &schema("cyanrex.ebpf-lesson", 1)).unwrap();
    let templates = EbpfTeachingPack::templates();
    assert_eq!(templates.len(), 48);
    for template in templates {
        let lesson = json!({
            "format":"cyanrex.ebpf-lesson", "version":1,
            "title":template.name, "source":template.code, "notes":template.description,
        });
        let draft = adapter
            .prepare(&serde_json::to_vec(&lesson).unwrap())
            .unwrap();
        let result: Value = serde_json::from_slice(draft.as_bytes()).unwrap();
        let expected = json!({
            "format":"cyanrex.task-draft", "version":1, "title":template.name,
            "payload":[
                {"id":"source", "kind":"text", "filename":"lesson.bpf.c", "language":"c",
                    "revision":1, "text":template.code},
                {"id":"notes", "kind":"text", "filename":"lesson-notes.txt", "language":"plaintext",
                    "revision":1, "text":template.description}
            ]
        });
        assert!(result == expected, "content drift in {}", template.id);
    }
}

#[test]
fn teaching_input_requires_exact_schema_and_rejects_extra_authority_or_unsafe_text() {
    let adapters = task_payload_adapters();
    let adapter = TaskPayloadAdapter::select(&adapters, &schema("cyanrex.ebpf-lesson", 1)).unwrap();
    for key in [
        "lab_id",
        "template_id",
        "permissions",
        "owner",
        "run",
        "backend",
        "attach",
        "evidence",
        "completed",
        "assessment",
        "filename",
        "language",
        "plugin",
    ] {
        let mut input: Value = serde_json::from_slice(LESSON).unwrap();
        input[key] = json!("private value");
        let result = adapter.prepare(&serde_json::to_vec(&input).unwrap());
        let error = result.err().expect("unexpected field accepted");
        assert!(!error.to_string().contains("private value"));
    }
    for (key, value) in [
        ("format", json!("cyanrex.ebpf_teaching")),
        ("version", json!(1.0)),
        ("version", json!(2)),
        ("version", json!("1")),
        ("title", json!("　")),
        ("source", json!(" \r\n")),
        ("source", json!(false)),
        ("source", json!("x\0")),
        ("notes", json!(null)),
        ("notes", json!("\u{85}")),
        ("notes", json!(" ".repeat(256 * 1024 + 1))),
    ] {
        let mut input: Value = serde_json::from_slice(LESSON).unwrap();
        input[key] = value;
        assert!(
            adapter
                .prepare(&serde_json::to_vec(&input).unwrap())
                .is_err(),
            "{key}"
        );
    }
    let text = std::str::from_utf8(LESSON).unwrap();
    for bad in [
        text.replace("\"source\":", r#""sour\u0063e":"private","source":"#),
        text.replace("\"version\": 1", "\"version\": 1e0"),
        format!("\u{feff}{text}"),
        format!("{text}{{}}"),
    ] {
        assert!(adapter.prepare(bad.as_bytes()).is_err());
    }
    for wrong in [NOTES, REPORT, &b"[]"[..], &b"\xff"[..]] {
        assert!(adapter.prepare(wrong).is_err());
    }
}

#[test]
fn teaching_json_budget_preserves_full_escaped_source_and_checks_each_decoded_text() {
    let adapters = task_payload_adapters();
    let adapter = TaskPayloadAdapter::select(&adapters, &schema("cyanrex.ebpf-lesson", 1)).unwrap();
    assert_eq!(adapter.max_input_bytes(), 2 * 1024 * 1024);
    let mut input: Value = serde_json::from_slice(LESSON).unwrap();
    input["source"] = json!("\"".repeat(256 * 1024));
    input["notes"] = json!("é".repeat(128 * 1024));
    let mut encoded = serde_json::to_vec(&input).unwrap();
    encoded.resize(adapter.max_input_bytes(), b' ');
    assert!(adapter.prepare(&encoded).is_ok());
    encoded.push(b' ');
    assert!(adapter.prepare(&encoded).is_err());
    for key in ["source", "notes"] {
        let mut too_large = input.clone();
        too_large[key] = json!(format!("{}x", input[key].as_str().unwrap()));
        assert!(adapter
            .prepare(&serde_json::to_vec(&too_large).unwrap())
            .is_err());
    }
}

#[test]
fn host_pins_one_input_schema_without_sniffing_or_version_fallback() {
    let adapters = task_payload_adapters();
    let gate = schema("gewyvern.release-gate", 1);
    let meeting = schema("cyanrex.meeting-minutes", 1);
    let report = TaskPayloadAdapter::select(&adapters, &gate).unwrap();
    let notes = TaskPayloadAdapter::select(&adapters, &meeting).unwrap();
    assert_eq!(report.input_schema(), &gate);
    assert_eq!(notes.input_schema(), &meeting);
    assert!(report.prepare(NOTES).is_err());
    assert!(notes.prepare(REPORT).is_err());
    let draft = report.prepare(REPORT).unwrap();
    assert_eq!(
        draft.as_bytes(),
        include_bytes!("../../examples/gewyvern-review.json")
    );
    assert!(report.prepare(draft.as_bytes()).is_err());
    assert!(TaskPayloadAdapter::select(&adapters, &schema("gewyvern.release-gate", 2)).is_err());
    assert!(TaskPayloadAdapter::select(&adapters, &schema("unknown.notes", 1)).is_err());
    assert!(TaskPayloadAdapter::select(&[], &gate).is_err());
    let duplicates = [task_payload_adapters(), task_payload_adapters()].concat();
    assert!(TaskPayloadAdapter::select(&duplicates, &meeting).is_err());
}

#[test]
fn meeting_minutes_and_actions_are_ordered_editable_text_without_a_runtime() {
    let adapters = task_payload_adapters();
    let notes =
        TaskPayloadAdapter::select(&adapters, &schema("cyanrex.meeting-minutes", 1)).unwrap();
    let draft = notes.prepare(NOTES).unwrap();
    assert_eq!(
        draft.as_bytes(),
        include_bytes!("../../examples/meeting-minutes.json")
    );
    let input: Value = serde_json::from_slice(NOTES).unwrap();
    let actual: Value = serde_json::from_slice(draft.as_bytes()).unwrap();
    assert_eq!(
        actual,
        json!({
            "format": "cyanrex.task-draft", "version": 1, "title": input["title"],
            "payload": [
                {"kind":"text", "id":"minutes", "revision":1, "filename":"minutes.txt",
                 "language":"plaintext", "text":input["minutes"]},
                {"kind":"text", "id":"actions", "revision":1, "filename":"actions.txt",
                 "language":"plaintext", "text":input["actions"]}
            ]
        })
    );
    let reopened = TaskDraftPublicationPlan::parse_json(draft.as_bytes()).unwrap();
    let plan = draft.into_publication_plan();
    assert_eq!(plan.title(), reopened.title());
    assert_eq!(plan.items().len(), 2);
    for (a, b) in plan.items().iter().zip(reopened.items()) {
        assert_eq!(
            (a.filename(), a.language(), a.text()),
            (b.filename(), b.language(), b.text())
        );
    }
    let one = notes
        .prepare(br##"{"title":"Team","minutes":"# Agenda\r\nReview"}"##)
        .unwrap();
    let plan = one.into_publication_plan();
    assert_eq!(plan.items().len(), 1);
    assert_eq!(plan.items()[0].text(), "# Agenda\r\nReview");
}

#[test]
fn blank_actions_are_omitted_and_useful_spacing_is_preserved() {
    let adapters = task_payload_adapters();
    let notes =
        TaskPayloadAdapter::select(&adapters, &schema("cyanrex.meeting-minutes", 1)).unwrap();
    for actions in ["", " \n\t\r", "　", "  next step\n"] {
        let input = serde_json::to_vec(&json!({
            "title": "Team", "minutes": "Review", "actions": actions
        }))
        .unwrap();
        let plan = notes.prepare(&input).unwrap().into_publication_plan();
        if actions.trim().is_empty() {
            assert_eq!(plan.items().len(), 1);
        } else {
            assert_eq!(plan.items()[1].text(), actions);
        }
    }
}

#[test]
fn malformed_notes_and_unexpected_fields_cannot_change_the_draft_contract() {
    let adapters = task_payload_adapters();
    let notes =
        TaskPayloadAdapter::select(&adapters, &schema("cyanrex.meeting-minutes", 1)).unwrap();
    for invalid in [
        r#"["Team","private","Action"]"#,
        r#"{"title":"  ","minutes":"private"}"#,
        r#"{"title":"Team","minutes":"  "}"#,
        r#"{"title":"Team","minutes":"private","minutes":"new"}"#,
        r#"{"title":"Team","minutes":"private\u0000"}"#,
        r#"{"title":"Team","minutes":"private","actions":null}"#,
        r#"{"title":"Team","minutes":"private","actions":"\u000b"}"#,
        r#"{"title":"Team","minutes":"private","owner":"me"}"#,
        r#"{"title":"Team","minutes":"private","approved":true}"#,
        r#"{"title":"Team","minutes":"private","plugin":"gewyvern.release-gate"}"#,
        r#"{"title":"Team","minutes":"private","version":2}"#,
    ] {
        let err = notes
            .prepare(invalid.as_bytes())
            .err()
            .expect("unexpected draft");
        assert!(!err.to_string().contains("private"));
    }
}

#[test]
fn input_budgets_apply_to_raw_bytes_including_padding() {
    let adapters = task_payload_adapters();
    for (name, bytes) in [
        ("cyanrex.meeting-minutes", NOTES),
        ("gewyvern.release-gate", REPORT),
    ] {
        let adapter = TaskPayloadAdapter::select(&adapters, &schema(name, 1)).unwrap();
        assert_eq!(adapter.max_input_bytes(), 256 * 1024);
        let mut padded = bytes.to_vec();
        padded.resize(adapter.max_input_bytes(), b' ');
        assert!(adapter.prepare(&padded).is_ok());
        padded.push(b' ');
        assert!(adapter.prepare(&padded).is_err());
    }
}
