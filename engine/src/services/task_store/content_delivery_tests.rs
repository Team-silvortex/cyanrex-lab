use super::*;
use crate::services::task_store::content::tests::{now, snapshot};

fn append(old: &TaskContentSnapshot, name: &str) -> TaskContentSnapshot {
    let mut items = old.manifest.payload().to_vec();
    items.push(
        TextPayloadBinding::new(
            ArtifactRef {
                workspace: old.task.reference.workspace,
                artifact_id: "00000000-0000-0000-0000-000000000007".parse().unwrap(),
                revision_id: "00000000-0000-0000-0000-000000000008".parse().unwrap(),
                sha256: "b".repeat(64).parse().unwrap(),
            },
            name,
            "markdown",
        )
        .unwrap(),
    );
    let next = TaskContentManifest::new(old.task.title.clone(), items).unwrap();
    prepare_replacement(old, old.task.revision, next, now()).unwrap()
}

#[test]
fn delivery_receipt_agrees_with_web_crypto_and_reveals_no_private_names_or_text() {
    let before = snapshot();
    let after = append(&before, "笔记 🐲.md");
    let receipt = receipt_for(&before, &after).unwrap();
    assert_eq!(
        receipt.fingerprint.as_deref(),
        Some("6417cdaed4cd6d4e3f7ea87c9cf9ce1d6c0cfeb274c9cd743c088e7d0c93f6b2")
    );
    assert_eq!(u64::from(receipt.revision), 2);
    let json = serde_json::to_string(&receipt).unwrap();
    for private in [
        "笔记",
        "Document",
        "old.txt",
        "markdown",
        "manifest",
        "artifact_id",
        "text",
    ] {
        assert!(!json.contains(private));
    }
    assert_ne!(
        receipt.fingerprint,
        receipt_for(&before, &append(&before, "other.md"))
            .unwrap()
            .fingerprint
    );
}

#[test]
fn delivery_receipt_requires_a_single_unchanged_prefix_and_the_same_private_task() {
    let old = snapshot();
    let after = append(&old, "a.md");
    let mut moved = after.clone();
    moved.task.owner.principal_id = "00000000-0000-0000-0000-000000000009".parse().unwrap();
    assert!(receipt_for(&old, &moved).is_err());
    let mut skipped = after.clone();
    skipped.task.revision = 3u64.try_into().unwrap();
    assert!(receipt_for(&old, &skipped).is_err());
    let other = prepare_replacement(
        &old,
        old.task.revision,
        TaskContentManifest::new("new title", after.manifest.payload().to_vec()).unwrap(),
        now(),
    )
    .unwrap();
    assert_eq!(receipt_for(&old, &other).unwrap().fingerprint, None);
    let mut swapped = after.manifest.payload().to_vec();
    swapped.swap(0, 1);
    let other = prepare_replacement(
        &old,
        old.task.revision,
        TaskContentManifest::new("Document", swapped).unwrap(),
        now(),
    )
    .unwrap();
    assert_eq!(receipt_for(&old, &other).unwrap().fingerprint, None);
    let other = prepare_replacement(
        &old,
        old.task.revision,
        TaskContentManifest::new("Document", vec![]).unwrap(),
        now(),
    )
    .unwrap();
    assert_eq!(receipt_for(&old, &other).unwrap().fingerprint, None);
}
