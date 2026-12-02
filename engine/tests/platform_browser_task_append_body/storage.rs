pub(super) use super::first_storage::{assert_artifact, task_rows, FILENAME, LANGUAGE, TEXT};
use super::fixture::*;
use cyanrex_engine::{
    models::collaboration::{ArtifactRef, TaskContentManifest, TaskSnapshot, TextPayloadBinding},
    services::task_store::TaskContentSnapshot,
};
use sqlx_core::{query::query, row::Row};

pub(super) const TITLE: &str = "Append one private note while preserving the previous handouts";

pub(super) async fn current(f: &Fixture) -> TaskContentSnapshot {
    let row = within(
        query(&format!(
            "SELECT snapshot,manifest FROM {}.collaboration_tasks WHERE task_id=$1",
            f.task
        ))
        .bind(task_id(10).as_uuid())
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
pub(super) async fn assert_task(
    f: &Fixture,
    original: &TaskContentSnapshot,
    reference: &ArtifactRef,
    saved: bool,
) {
    let actual = current(f).await;
    if !saved {
        assert_eq!(actual, *original);
    } else {
        let mut payload = original.manifest.payload().to_vec();
        payload.push(TextPayloadBinding::new(reference.clone(), FILENAME, LANGUAGE).unwrap());
        assert_eq!(
            actual.manifest,
            TaskContentManifest::new(TITLE, payload).unwrap()
        );
        assert_eq!(&actual.manifest.payload()[..2], original.manifest.payload());
        assert_eq!(
            &actual.task.input_refs[..2],
            original.task.input_refs.as_slice()
        );
        assert_eq!(actual.task.input_refs[2], *reference);
        assert_eq!(actual.task.reference, original.task.reference);
        assert_eq!(actual.task.owner, original.task.owner);
        assert_eq!(actual.task.created_at, original.task.created_at);
        assert_eq!(actual.task.status, original.task.status);
        assert_eq!(actual.task.definition, None);
        assert_eq!(u64::from(actual.task.revision), 2);
        assert_eq!(actual.task.title, TITLE);
    }
    let head = within(query(&format!("SELECT owner_id,revision,snapshot,manifest FROM {}.collaboration_tasks WHERE task_id=$1", f.task))
        .bind(task_id(10).as_uuid()).fetch_one(f.owner())).await.unwrap();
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
        .bind(task_id(10).as_uuid()).fetch_all(f.owner())).await.unwrap();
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
