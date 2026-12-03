use super::fixture::*;
use cyanrex_engine::{
    models::collaboration::{TaskContentManifest, TextPayloadBinding},
    services::task_store::TaskContentSnapshot,
};
use sha2::{Digest, Sha256};
use sqlx_core::{query::query, row::Row};
use std::{fs, os::unix::fs::MetadataExt};

pub(super) const THIRD_TEXT: &str =
    "A third independent collaboration note\r\n保持两侧引用顺序。\n";

pub(super) async fn seed(p: &Prepared<'_>, count: usize) -> TaskContentSnapshot {
    let original = p.current().await;
    let mut payload = original.manifest.payload().to_vec();
    if count == 3 {
        let third = p.base.base.artifact(0, THIRD_TEXT.as_bytes()).await;
        payload.push(
            TextPayloadBinding::new(third.reference, "第三份讨论.txt", "future-third-v1").unwrap(),
        );
    } else {
        assert_eq!(count, 1);
        payload.truncate(1);
    }
    // Trusted setup before any browser request. Runtime grants remain the original metadata profile.
    let (source, workspace) = p.base.base.pooled();
    source
        .replace_session_content_task(
            &p.base.base.tokens[0],
            &workspace,
            task_id(10),
            original.task.revision,
            TaskContentManifest::new(original.task.title, payload).unwrap(),
        )
        .await
        .unwrap()
}

pub(super) async fn rows(f: &Fixture, schema: &str, tables: &[&str]) -> Vec<(String, String)> {
    let mut result = Vec::new();
    for table in tables {
        let rows = within(
            query(&format!(
            "SELECT to_jsonb(t)::text AS value FROM {schema}.{table} t ORDER BY to_jsonb(t)::text"
        ))
            .fetch_all(f.owner()),
        )
        .await
        .unwrap();
        result.extend(
            rows.into_iter()
                .map(|row| ((*table).to_owned(), row.get("value"))),
        );
    }
    result
}

pub(super) async fn artifact_rows(f: &Fixture) -> Vec<(String, String)> {
    rows(
        f,
        &f.artifacts,
        &[
            "collaboration_artifacts",
            "collaboration_artifact_revisions",
            "collaboration_artifact_outbox",
        ],
    )
    .await
}

pub(super) fn files(p: &Prepared<'_>, original: &TaskContentSnapshot) {
    for binding in original.manifest.payload() {
        let reference = binding.artifact();
        let path = p.base.base.blob(reference);
        let metadata = fs::symlink_metadata(&path).unwrap();
        assert!(metadata.file_type().is_file());
        assert_eq!(metadata.mode() & 0o777, 0o400);
        assert_eq!(metadata.nlink(), 1);
        assert_eq!(metadata.uid(), p.identity.uid[0]);
        assert_eq!(
            format!("{:x}", Sha256::digest(fs::read(path).unwrap())),
            reference.sha256.to_string()
        );
    }
}

pub(super) fn removed(original: &TaskContentSnapshot, index: usize) -> TaskContentManifest {
    let mut payload = original.manifest.payload().to_vec();
    payload.remove(index);
    TaskContentManifest::new(&original.task.title, payload).unwrap()
}

pub(super) async fn assert_task(
    p: &Prepared<'_>,
    original: &TaskContentSnapshot,
    index: usize,
    saved: bool,
) {
    let actual = p.current().await;
    if !saved {
        assert_eq!(actual, *original);
    } else {
        assert_eq!(actual.manifest, removed(original, index));
        assert_eq!(actual.task.input_refs, actual.manifest.input_refs());
        assert_eq!(actual.task.reference, original.task.reference);
        assert_eq!(actual.task.owner, original.task.owner);
        assert_eq!(actual.task.title, original.task.title);
        assert_eq!(actual.task.created_at, original.task.created_at);
        assert_eq!(actual.task.status, original.task.status);
        assert_eq!(actual.task.definition, None);
        assert_eq!(
            u64::from(actual.task.revision),
            u64::from(original.task.revision) + 1
        );
    }
    p.assert_head_event(&actual, if saved { 3 } else { 2 })
        .await;
}
