use super::browser_fixture;
pub(super) use super::browser_fixture::{counter, exact_session, token_hash, within, Fixture};
use cyanrex_engine::models::collaboration::{TaskContentManifest, TaskId, TaskSnapshot};
use serde_json::{json, Value};
use sqlx_core::{query::query, row::Row};

pub(super) const TITLE: &str = "讨论提纲 <script>globalThis.__createExecuted=1</script> 😀";
pub(super) const DENIED_TITLE: &str = "Revoked Session must not create this private outline";

pub(super) struct Prepared<'a> {
    pub(super) base: browser_fixture::Prepared<'a>,
}
impl<'a> std::ops::Deref for Prepared<'a> {
    type Target = browser_fixture::Prepared<'a>;
    fn deref(&self) -> &Self::Target {
        &self.base
    }
}
impl<'a> Prepared<'a> {
    pub(super) async fn new(f: &'a Fixture) -> Self {
        let base = browser_fixture::Prepared::new(f).await;
        // This new fixture selects only the existing create command's two INSERT grants.
        // Old read-only selectors and Artifact/business UPDATE/DELETE grants are untouched.
        for table in ["collaboration_tasks", "collaboration_task_outbox"] {
            f.sql(&format!("GRANT INSERT ON {}.{table} TO {}", f.task, f.role))
                .await;
        }
        Self { base }
    }
    pub(super) fn input(&self) -> Value {
        let mut input = self.base.browser_input();
        input["create_title"] = json!(TITLE);
        input["denied_title"] = json!(DENIED_TITLE);
        input
    }
    pub(super) async fn assert_created(&self, receipt: &Value, old: &[(String, String)]) {
        let f = self.base.base.f;
        let task: TaskSnapshot = serde_json::from_value(receipt["task"].clone()).unwrap();
        let manifest = TaskContentManifest::parse_json(
            serde_json::to_vec(&receipt["manifest"]).unwrap().as_slice(),
        )
        .unwrap();
        assert_eq!(task.reference.workspace, f.config().scope());
        assert_eq!(task.owner, self.base.base.owners[0]);
        assert_eq!(task.title, TITLE);
        assert_eq!(u64::from(task.revision), 1);
        assert_eq!(task.definition, None);
        assert!(task.input_refs.is_empty());
        assert_eq!(task.created_at, task.updated_at);
        assert_eq!(manifest, TaskContentManifest::new(TITLE, vec![]).unwrap());
        assert_eq!(serde_json::to_value(task.status).unwrap(), json!("draft"));
        assert!(!receipt.as_object().unwrap().contains_key("contents"));
        let rows = task_rows(f).await;
        assert_eq!(rows.len(), old.len() + 2);
        assert!(old.iter().all(|row| rows.contains(row)));
        let head = within(query(&format!("SELECT owner_id,revision,snapshot,manifest FROM {}.collaboration_tasks WHERE task_id=$1", f.task))
            .bind(task.reference.task_id.as_uuid()).fetch_one(f.owner())).await.unwrap();
        assert_eq!(
            head.get::<uuid::Uuid, _>("owner_id"),
            task.owner.principal_id.as_uuid()
        );
        assert_eq!(head.get::<i64, _>("revision"), 1);
        assert_eq!(
            serde_json::from_str::<TaskSnapshot>(&head.get::<String, _>("snapshot")).unwrap(),
            task
        );
        assert_eq!(
            TaskContentManifest::parse_json(head.get::<String, _>("manifest").as_bytes()).unwrap(),
            manifest
        );
        let events = within(query(&format!("SELECT event_id,actor_id,revision,event_type,snapshot,manifest FROM {}.collaboration_task_outbox WHERE task_id=$1", f.task))
            .bind(task.reference.task_id.as_uuid()).fetch_all(f.owner())).await.unwrap();
        assert_eq!(events.len(), 1);
        let event = &events[0];
        assert!(!event.get::<uuid::Uuid, _>("event_id").is_nil());
        assert_eq!(
            event.get::<uuid::Uuid, _>("actor_id"),
            task.owner.principal_id.as_uuid()
        );
        assert_eq!(event.get::<i64, _>("revision"), 1);
        assert_eq!(event.get::<String, _>("event_type"), "cyanrex.task.created");
        for column in ["snapshot", "manifest"] {
            assert_eq!(
                event.get::<String, _>(column),
                head.get::<String, _>(column)
            );
        }
    }
    pub(super) async fn assert_absent(&self, id: &str) {
        let id: TaskId = id.parse().unwrap();
        let f = self.base.base.f;
        for table in ["collaboration_tasks", "collaboration_task_outbox"] {
            let count: i64 = within(
                query(&format!(
                    "SELECT count(*) AS count FROM {}.{table} WHERE task_id=$1",
                    f.task
                ))
                .bind(id.as_uuid())
                .fetch_one(f.owner()),
            )
            .await
            .unwrap()
            .get("count");
            assert_eq!(count, 0);
        }
    }
    pub(super) fn finish(self) -> bool {
        self.base.finish()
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
    rows.retain(|(name, _)| {
        name != &format!("{}.collaboration_tasks", f.task)
            && name != &format!("{}.collaboration_task_outbox", f.task)
    });
    rows
}
pub(super) async fn sessions(f: &Fixture) -> String {
    within(query(&format!("SELECT md5(coalesce(string_agg(to_jsonb(t)::text,'|' ORDER BY to_jsonb(t)::text),'')) AS digest FROM {}.sessions t", f.source))
        .fetch_one(f.owner())).await.unwrap().get("digest")
}
pub(super) async fn revoke(f: &Fixture, digest: &str) {
    let deleted = within(
        query(&format!("DELETE FROM {}.sessions WHERE token=$1", f.source))
            .bind(digest)
            .execute(f.owner()),
    )
    .await
    .unwrap();
    assert_eq!(deleted.rows_affected(), 1);
}
pub(super) async fn exact_profile(f: &Fixture) {
    for (namespace, table, insert) in [
        (&f.task, "collaboration_tasks", true),
        (&f.task, "collaboration_task_outbox", true),
        (&f.artifacts, "collaboration_artifacts", false),
        (&f.artifacts, "collaboration_artifact_revisions", false),
        (&f.artifacts, "collaboration_artifact_outbox", false),
    ] {
        let name = format!("{namespace}.{table}");
        let row = within(query("SELECT has_table_privilege($1,$2,'INSERT') AS i,has_table_privilege($1,$2,'UPDATE') AS u,has_table_privilege($1,$2,'DELETE') AS d,has_table_privilege($1,$2,'TRIGGER') AS t")
            .bind(&f.role).bind(name).fetch_one(f.owner())).await.unwrap();
        assert_eq!(row.get::<bool, _>("i"), insert);
        assert!(!row.get::<bool, _>("u") && !row.get::<bool, _>("d") && !row.get::<bool, _>("t"));
    }
    for column in ["owner_id", "revision", "snapshot", "manifest"] {
        let allowed: bool = within(
            query("SELECT has_column_privilege($1,$2,$3,'UPDATE') AS allowed")
                .bind(&f.role)
                .bind(format!("{}.collaboration_tasks", f.task))
                .bind(column)
                .fetch_one(f.owner()),
        )
        .await
        .unwrap()
        .get("allowed");
        assert!(!allowed, "creation must not gain Task metadata UPDATE");
    }
}
