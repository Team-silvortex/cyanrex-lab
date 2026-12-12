use super::*;

#[test]
fn generic_serde_preserves_structural_checks_but_owns_no_outer_byte_budget() {
    let original = wire();
    let mut encoded = serde_json::to_vec(&original).unwrap();
    let decoded: TaskReviewDelegationIntent = serde_json::from_slice(&encoded).unwrap();
    assert_eq!(serde_json::to_value(decoded).unwrap(), original);
    for path in [
        "",
        "/task",
        "/task/workspace",
        "/owner",
        "/owner/principal",
        "/reviewer",
        "/reviewer/principal",
        "/targets/0",
        "/targets/0/workspace",
        "/policy",
        "/validity",
    ] {
        let mut positional = original.clone();
        let values = positional
            .pointer(path)
            .unwrap()
            .as_object()
            .unwrap()
            .values()
            .cloned()
            .collect::<Vec<_>>();
        *positional.pointer_mut(path).unwrap() = values.into();
        assert!(
            serde_json::from_value::<TaskReviewDelegationIntent>(positional).is_err(),
            "{path}"
        );
        let segments: Vec<_> = path.split('/').filter(|part| !part.is_empty()).collect();
        for field in original.pointer(path).unwrap().as_object().unwrap().keys() {
            let raw = duplicate_at(&original, &segments, field);
            assert!(
                serde_json::from_slice::<TaskReviewDelegationIntent>(raw.as_bytes()).is_err(),
                "duplicate {path}/{field}"
            );
        }
    }
    // The untrusted-byte helper owns this limit; generic serde callers must supply one separately.
    encoded.resize(MAX_REVIEW_DELEGATION_JSON_BYTES + 1, b' ');
    assert!(TaskReviewDelegationIntent::from_json(&encoded).is_err());
    assert!(serde_json::from_slice::<TaskReviewDelegationIntent>(&encoded).is_ok());
}

#[test]
fn the_thirty_third_target_is_rejected_before_even_a_malformed_value_is_decoded() {
    let mut value = wire();
    let targets: Vec<_> = (0..32).map(target).collect();
    value["targets"] = serde_json::to_value(&targets).unwrap();
    let encoded = serde_json::to_string(&value).unwrap();
    let target_json = serde_json::to_string(&value["targets"]).unwrap();
    for tail in [
        "PRIVATE_MALFORMED_TARGET",
        "{\"PRIVATE_FIELD\":",
        "null",
        "[]",
    ] {
        let invalid_targets = format!("{},{}]", &target_json[..target_json.len() - 1], tail);
        let raw = encoded.replacen(&target_json, &invalid_targets, 1);
        assert_ne!(raw, encoded, "fixture must insert the 33rd target");
        let error =
            serde_json::from_slice::<TaskReviewDelegationIntent>(raw.as_bytes()).unwrap_err();
        assert!(error
            .to_string()
            .starts_with("invalid review delegation intent"));
        assert!(!error.to_string().contains("PRIVATE"));
        assert!(TaskReviewDelegationIntent::from_json(raw.as_bytes()).is_err());
    }
}

#[test]
fn standalone_participant_and_validity_deserialization_cannot_bypass_named_fields() {
    let owner = wire()["owner"].clone();
    let validity = wire()["validity"].clone();
    assert!(serde_json::from_value::<ReviewParticipantRef>(owner.clone()).is_ok());
    assert!(serde_json::from_value::<ReviewDelegationValidity>(validity.clone()).is_ok());
    for malformed in [
        Value::Null,
        json!([]),
        json!([owner["principal"], owner["account_id"]]),
        json!({"principal": owner["principal"]}),
        json!({"principal": owner["principal"], "account_id": owner["account_id"], "active": true}),
        json!({"principal": [scope().authority_id, principal(10).principal_id], "account_id": owner["account_id"]}),
    ] {
        assert!(serde_json::from_value::<ReviewParticipantRef>(malformed).is_err());
    }
    for malformed in [
        Value::Null,
        json!([10, 30]),
        json!({"not_before": 10}),
        json!({"not_before": 10, "expires_at": 30, "active": true}),
        json!({"not_before": 30, "expires_at": 10}),
        json!({"not_before": 0, "expires_at": MAX_REVIEW_DELEGATION_SECONDS + 1}),
    ] {
        assert!(serde_json::from_value::<ReviewDelegationValidity>(malformed).is_err());
    }
    for raw in [
        r#"{"not_before":10,"not_before":10,"expires_at":30}"#,
        r#"{"not_before":10,"expires_at":30,"expires_at":30}"#,
    ] {
        assert!(serde_json::from_str::<ReviewDelegationValidity>(raw).is_err());
    }
}

#[test]
fn the_bounded_entry_projects_all_parse_failure_classes_to_the_same_fixed_error() {
    let original = wire();
    let fixed = TaskReviewDelegationIntent::from_json(b"").unwrap_err();
    let mut unsupported = original.clone();
    unsupported["schema_version"] = json!(99);
    let mut repeated = original.clone();
    repeated["targets"] = json!([target(1), target(1)]);
    let mut oversize = serde_json::to_vec(&original).unwrap();
    oversize.resize(MAX_REVIEW_DELEGATION_JSON_BYTES + 1, b' ');
    for raw in [
        oversize,
        serde_json::to_vec(&unsupported).unwrap(),
        serde_json::to_vec(&repeated).unwrap(),
        duplicate_at(&original, &["reviewer", "principal"], "principal_id").into_bytes(),
    ] {
        assert_eq!(
            TaskReviewDelegationIntent::from_json(&raw).unwrap_err(),
            fixed
        );
    }
}
