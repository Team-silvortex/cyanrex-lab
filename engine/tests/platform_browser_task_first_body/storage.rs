use super::{body_storage, browser_fixture, fixture::*};
use cyanrex_engine::{
    models::collaboration::{
        ArtifactRef, ArtifactRevision, TaskContentManifest, TaskSnapshot, TextPayloadBinding,
    },
    services::task_store::TaskContentSnapshot,
};
use serde_json::Value;
use sha2::{Digest, Sha256};
use sqlx_core::{query::query, row::Row};
use std::{fs, os::unix::fs::MetadataExt};

pub(super) const TITLE: &str = "First private collaboration note, without a Run";
pub(super) const FILENAME: &str = "共同讨论.md";
pub(super) const LANGUAGE: &str = "unknown-notes+v1";
pub(super) const TEXT: &str = "# Shared planning stays private\n第一份笔记 😀\n<script>globalThis.__firstBodyExecuted=1</script>\n";
type FileState = (String, u64, u64, u32, u64, Vec<u8>);

pub(super) async fn current(f: &Fixture) -> TaskContentSnapshot {
    let row = within(
        query(&format!(
            "SELECT snapshot,manifest FROM {}.collaboration_tasks WHERE task_id=$1",
            f.task
        ))
        .bind(task_id(30).as_uuid())
        .fetch_one(f.owner()),
    )
    .await
    .unwrap();
    TaskContentSnapshot {
        task: serde_json::from_str(&row.get::<String, _>("snapshot")).unwrap(),
        manifest: TaskContentManifest::parse_json(row.get::<String, _>("manifest").as_bytes())
            .unwrap(),
    }
}
pub(super) async fn task_rows(f: &Fixture) -> Vec<(String, String)> {
    let mut rows = Vec::new();
    for table in ["collaboration_tasks", "collaboration_task_outbox"] {
        let values = within(
            query(&format!(
                "SELECT to_jsonb(t)::text AS value FROM {}.{table} t ORDER BY to_jsonb(t)::text",
                f.task
            ))
            .fetch_all(f.owner()),
        )
        .await
        .unwrap();
        rows.extend(
            values
                .into_iter()
                .map(|row| (table.to_owned(), row.get("value"))),
        );
    }
    rows
}
pub(super) async fn immutable_rows(f: &Fixture) -> Vec<(String, String)> {
    let mut rows = browser_fixture::resources(f).await;
    for table in ["collaboration_tasks", "collaboration_task_outbox"] {
        let name = format!("{}.{table}", f.task);
        rows.retain(|(table, _)| table != &name);
        let digest: String = within(query(&format!("SELECT md5(coalesce(string_agg(to_jsonb(t)::text,'|' ORDER BY to_jsonb(t)::text),'')) AS digest FROM {name} t WHERE task_id<>$1"))
            .bind(task_id(30).as_uuid()).fetch_one(f.owner())).await.unwrap().get("digest");
        rows.push((name, digest));
    }
    rows.retain(|(name, _)| {
        ![
            "collaboration_artifacts",
            "collaboration_artifact_revisions",
            "collaboration_artifact_outbox",
        ]
        .iter()
        .any(|table| name == &format!("{}.{table}", f.artifacts))
    });
    rows.sort();
    rows
}
pub(super) async fn assert_artifact(
    p: &Prepared<'_>,
    original: &TaskContentSnapshot,
    old_rows: &[(String, String)],
    old_files: &[FileState],
    confirmed: &Value,
) -> ArtifactRef {
    let f = p.base.base.base.f;
    let reference: ArtifactRef = serde_json::from_value(confirmed.clone()).unwrap();
    assert_eq!(reference.workspace, original.task.reference.workspace);
    assert_eq!(
        reference.sha256.to_string(),
        format!("{:x}", Sha256::digest(TEXT.as_bytes()))
    );
    let rows = body_storage::artifact_rows(f).await;
    assert_eq!(rows.len(), old_rows.len() + 3);
    assert!(
        old_rows.iter().all(|old| rows.contains(old)),
        "all prior Artifact rows/outbox stay exact"
    );
    let added = rows
        .iter()
        .filter(|row| !old_rows.contains(row))
        .collect::<Vec<_>>();
    let value = |table| {
        let selected = added
            .iter()
            .filter(|(name, _)| name == table)
            .collect::<Vec<_>>();
        assert_eq!(selected.len(), 1);
        serde_json::from_str::<Value>(&selected[0].1).unwrap()
    };
    assert_eq!(
        value("collaboration_artifacts"),
        serde_json::json!({"artifact_id":reference.artifact_id,
        "owner_id":original.task.owner.principal_id,"head_revision_id":reference.revision_id,"sequence":1})
    );
    let revision = value("collaboration_artifact_revisions");
    assert_eq!(
        revision["artifact_id"],
        serde_json::json!(reference.artifact_id)
    );
    assert_eq!(
        revision["revision_id"],
        serde_json::json!(reference.revision_id)
    );
    assert_eq!(revision["sequence"], 1);
    let raw = revision["snapshot"].as_str().unwrap();
    let artifact: ArtifactRevision = serde_json::from_str(raw).unwrap();
    assert_eq!(artifact.reference, reference);
    assert_eq!(artifact.owner, original.task.owner);
    assert_eq!(
        artifact.title, original.task.title,
        "Artifact keeps the original empty Task title"
    );
    assert_eq!(artifact.kind.as_str(), "cyanrex.task-text");
    assert_eq!(artifact.media_type, "text/plain");
    assert_eq!(artifact.byte_length, TEXT.len() as u64);
    assert_eq!(u64::from(artifact.sequence), 1);
    assert_eq!(artifact.parent, None);
    let event = value("collaboration_artifact_outbox");
    assert!(!uuid::Uuid::parse_str(event["event_id"].as_str().unwrap())
        .unwrap()
        .is_nil());
    assert_eq!(
        event["artifact_id"],
        serde_json::json!(reference.artifact_id)
    );
    assert_eq!(
        event["revision_id"],
        serde_json::json!(reference.revision_id)
    );
    assert_eq!(
        event["actor_id"],
        serde_json::json!(original.task.owner.principal_id)
    );
    assert_eq!(event["sequence"], 1);
    assert_eq!(event["event_type"], "cyanrex.artifact.created");
    assert_eq!(event["snapshot"], raw);
    let files = p.files();
    assert_eq!(files.len(), old_files.len() + 1);
    assert!(
        old_files.iter().all(|old| files.contains(old)),
        "prior file bytes/inodes/modes stay exact"
    );
    let path = p.blob(&reference);
    let metadata = fs::symlink_metadata(&path).unwrap();
    assert!(metadata.file_type().is_file());
    assert_eq!(metadata.uid(), p.identity.uid[0]);
    assert_eq!(metadata.mode() & 0o777, 0o400);
    assert_eq!(metadata.nlink(), 1);
    assert_eq!(fs::read(path).unwrap(), TEXT.as_bytes());
    reference
}
pub(super) async fn assert_task(
    f: &Fixture,
    original: &TaskContentSnapshot,
    reference: &ArtifactRef,
    saved: bool,
) {
    assert_task_named(f, original, reference, saved, TITLE).await
}

pub(super) async fn assert_task_named(
    f: &Fixture,
    original: &TaskContentSnapshot,
    reference: &ArtifactRef,
    saved: bool,
    title: &str,
) {
    let actual = current(f).await;
    if !saved {
        assert_eq!(actual, *original);
    } else {
        assert_eq!(actual.task.reference, original.task.reference);
        assert_eq!(actual.task.owner, original.task.owner);
        assert_eq!(actual.task.created_at, original.task.created_at);
        assert_eq!(actual.task.status, original.task.status);
        assert_eq!(actual.task.definition, None);
        assert_eq!(u64::from(actual.task.revision), 2);
        assert_eq!(actual.task.title, title);
        assert_eq!(actual.task.input_refs, vec![reference.clone()]);
        assert_eq!(
            actual.manifest,
            TaskContentManifest::new(
                title,
                vec![TextPayloadBinding::new(reference.clone(), FILENAME, LANGUAGE).unwrap()]
            )
            .unwrap()
        );
    }
    let rows = within(query(&format!("SELECT owner_id,revision,snapshot,manifest FROM {}.collaboration_tasks WHERE task_id=$1", f.task))
        .bind(task_id(30).as_uuid()).fetch_all(f.owner())).await.unwrap();
    assert_eq!(rows.len(), 1);
    let head = &rows[0];
    assert_eq!(
        head.get::<uuid::Uuid, _>("owner_id"),
        original.task.owner.principal_id.as_uuid()
    );
    assert_eq!(head.get::<i64, _>("revision"), if saved { 2 } else { 1 });
    assert_eq!(
        serde_json::from_str::<TaskSnapshot>(&head.get::<String, _>("snapshot")).unwrap(),
        actual.task
    );
    assert_eq!(
        TaskContentManifest::parse_json(head.get::<String, _>("manifest").as_bytes()).unwrap(),
        actual.manifest
    );
    let events = within(query(&format!("SELECT event_id,actor_id,revision,event_type,snapshot,manifest FROM {}.collaboration_task_outbox WHERE task_id=$1 ORDER BY revision", f.task))
        .bind(task_id(30).as_uuid()).fetch_all(f.owner())).await.unwrap();
    assert_eq!(events.len(), if saved { 2 } else { 1 });
    for (index, event) in events.iter().enumerate() {
        assert!(!event.get::<uuid::Uuid, _>("event_id").is_nil());
        assert_eq!(
            event.get::<uuid::Uuid, _>("actor_id"),
            original.task.owner.principal_id.as_uuid()
        );
        assert_eq!(event.get::<i64, _>("revision"), index as i64 + 1);
        assert_eq!(
            event.get::<String, _>("event_type"),
            if index == 0 {
                "cyanrex.task.created"
            } else {
                "cyanrex.task.content_updated"
            }
        );
        let expected = if index == 0 { original } else { &actual };
        assert_eq!(
            serde_json::from_str::<TaskSnapshot>(&event.get::<String, _>("snapshot")).unwrap(),
            expected.task
        );
        assert_eq!(
            TaskContentManifest::parse_json(event.get::<String, _>("manifest").as_bytes()).unwrap(),
            expected.manifest
        );
    }
}
