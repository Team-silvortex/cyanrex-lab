//! Imported release checks are inert text, never a release or review decision.
use cyanrex_engine::{
    domain_packs::gewyvern::{ReleaseGateReview, MAX_REPORT_BYTES},
    services::task_draft_import::TaskDraftPublicationPlan,
};
use serde_json::{json, Value};

const SAMPLE: &str = include_str!("fixtures/gewyvern/release-gate.json");

fn changed(edit: impl FnOnce(&mut Value)) -> Vec<u8> {
    let mut report: Value = serde_json::from_str(SAMPLE).unwrap();
    edit(&mut report);
    serde_json::to_vec(&report).unwrap()
}

fn reject(bytes: &[u8]) {
    let err = ReleaseGateReview::parse_json(bytes)
        .err()
        .expect("invalid report accepted");
    assert!(!err.to_string().contains("private"));
}

#[test]
fn successful_validation_can_still_require_review() {
    let review = ReleaseGateReview::parse_json(SAMPLE.as_bytes()).unwrap();
    let draft = review.portable_draft().unwrap();
    assert_eq!(draft, include_bytes!("../../examples/gewyvern-review.json"));
    let parsed = TaskDraftPublicationPlan::parse_json(&draft).unwrap();
    let plan = review.publication_plan().unwrap();
    assert_eq!(parsed.title(), plan.title());
    assert_eq!(plan.items().len(), 1);
    let item = &plan.items()[0];
    assert_eq!(item.filename(), "gewyvern-release-gate.txt");
    assert_eq!(item.language(), "plaintext");
    assert_eq!(parsed.items()[0].text(), item.text());
    assert!(item.text().contains("incomplete") && item.text().contains("needs_review"));
    assert!(item.text().contains("ok = true"));
    assert!(item.text().contains("0/6"));
    assert!(!std::str::from_utf8(&draft).unwrap().contains("private"));
}

#[test]
fn unrelated_text_and_nested_metadata_never_reach_the_draft() {
    let original = ReleaseGateReview::parse_json(SAMPLE.as_bytes()).unwrap();
    let bytes = changed(|r| {
        r["checks"] = json!([]);
        r["evidence_dir"] = json!("another private location");
        r["extra"]["next_step"] = json!("private request to approve");
        r["extra"]["stages"]["private_new_stage"] = json!(true);
    });
    let other = ReleaseGateReview::parse_json(&bytes).unwrap();
    assert_eq!(
        original.portable_draft().unwrap(),
        other.portable_draft().unwrap()
    );
}

#[test]
fn complete_report_still_has_no_acceptance_or_authority_fields() {
    let bytes = changed(|r| {
        r["checks"] = json!([
            "build_packages_in_container",
            "release_container_check",
            "three_module_stack_smoke",
            "debugger_cross_validation",
            "pathological_container_validation",
            "remote_linux_host_validation"
        ]);
        for value in r["extra"]["stages"].as_object_mut().unwrap().values_mut() {
            *value = json!(true);
        }
        r["extra"]["remote"] = json!({"detail":"private-machine"});
        r["extra"]["gate_posture"] = json!("full");
        r["extra"]["ship_signal"] = json!("ready");
    });
    let review = ReleaseGateReview::parse_json(&bytes).unwrap();
    let plan = review.publication_plan().unwrap();
    let text = plan.items()[0].text();
    assert!(text.contains("ready") && text.contains("6/6"));
    assert!(text.contains("Unverified"));
    assert!(!text.contains("private"));
    let draft: Value = serde_json::from_slice(&review.portable_draft().unwrap()).unwrap();
    assert_eq!(draft.as_object().unwrap().len(), 4);
    assert_eq!(draft["format"], "cyanrex.task-draft");
    assert_eq!(draft["version"], 1);
    assert_eq!(draft["payload"][0]["kind"], "text");

    let mut report: Value = serde_json::from_slice(&bytes).unwrap();
    report["ok"] = json!(false);
    reject(&serde_json::to_vec(&report).unwrap());
    report["ok"] = json!(true);
    report["checks"].as_array_mut().unwrap().pop();
    report["extra"]["stages"]["remote_linux_host_validation"] = json!(false);
    report["extra"]["remote"] = Value::Null;
    reject(&serde_json::to_vec(&report).unwrap());
    report["extra"]["gate_posture"] = json!("local_only");
    report["extra"]["ship_signal"] = json!("remote_missing");
    let local = ReleaseGateReview::parse_json(&serde_json::to_vec(&report).unwrap()).unwrap();
    let plan = local.publication_plan().unwrap();
    assert!(plan.items()[0].text().contains("5/6"));
}

#[test]
fn refuses_malformed_ambiguous_or_out_of_scope_reports() {
    for (field, value) in [
        ("/schema_version", json!(2)),
        ("/schema_version", json!(1.0)),
        ("/command", json!("private-action")),
        ("/ok", json!("true")),
        ("/checks", json!([1])),
        ("/extra", json!(null)),
        ("/extra/stages", json!([])),
        ("/extra/stages/build_packages", json!(true)),
        ("/extra/stages/build_packages", json!(1)),
        ("/extra/remote", json!({"private":"detail"})),
        ("/extra/gate_posture", json!("private-data")),
        ("/extra/ship_signal", json!("ready")),
        ("/extra/ship_signal", json!("needs_review\nprivate-data")),
    ] {
        reject(&changed(|r| *r.pointer_mut(field).unwrap() = value));
    }
    reject(&changed(|r| r["owner"] = json!("private-user")));
    reject(&changed(|r| {
        r["extra"].as_object_mut().unwrap().remove("stages");
    }));
    for field in [
        r#""ok": true"#,
        r#""ship_signal": "needs_review""#,
        r#""build_packages": false"#,
    ] {
        assert!(SAMPLE.contains(field));
        reject(
            SAMPLE
                .replace(field, &format!("{field}, {field}"))
                .as_bytes(),
        );
    }
    reject(&[SAMPLE.as_bytes(), b"{}"].concat());
    reject(b"[]");
}

#[test]
fn size_limit_applies_before_parsing_and_counts_whitespace() {
    let mut input = SAMPLE.as_bytes().to_vec();
    input.resize(MAX_REPORT_BYTES, b' ');
    assert!(ReleaseGateReview::parse_json(&input).is_ok());
    input.push(b' ');
    reject(&input);
}
