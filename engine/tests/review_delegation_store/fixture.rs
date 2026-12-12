use super::*;
pub const MARKER: &str = "collaboration_review_delegation_schema";
pub const HEADS: &str = "collaboration_review_delegations";
pub const CHANGES: &str = "collaboration_review_delegation_changes";

pub fn scope() -> WorkspaceRef {
    WorkspaceRef {
        authority_id: "8b075b0b-8118-4c37-9224-337ba22f40c6".parse().unwrap(),
        workspace_id: "267c6b0f-182c-4980-a925-cdc967327c57".parse().unwrap(),
    }
}
pub fn participant_for(scope: WorkspaceRef, seed: u128) -> ReviewParticipantRef {
    ReviewParticipantRef::new(
        PrincipalRef {
            authority_id: scope.authority_id,
            principal_id: Uuid::from_u128(seed + 100).try_into().unwrap(),
        },
        Uuid::from_u128(seed + 200).try_into().unwrap(),
    )
}
pub fn owner() -> ReviewParticipantRef {
    participant_for(scope(), 1)
}
pub fn id(seed: u128) -> ReviewDelegationId {
    Uuid::from_u128(seed + 300).try_into().unwrap()
}
pub fn revision(n: u64) -> RevisionNumber {
    n.try_into().unwrap()
}
pub fn intent(seed: u128, targets: usize) -> TaskReviewDelegationIntent {
    intent_for(scope(), seed, targets)
}
pub fn intent_for(scope: WorkspaceRef, seed: u128, targets: usize) -> TaskReviewDelegationIntent {
    TaskReviewDelegationIntent::new(
        TaskRef {
            workspace: scope,
            task_id: Uuid::from_u128(seed + 400).try_into().unwrap(),
        },
        revision(17),
        participant_for(scope, 1),
        participant_for(scope, 2),
        (0..targets)
            .map(|i| ArtifactRef {
                workspace: scope,
                artifact_id: Uuid::from_u128(1000 + i as u128).try_into().unwrap(),
                revision_id: Uuid::from_u128(2000 + i as u128).try_into().unwrap(),
                sha256: "a".repeat(64).parse().unwrap(),
            })
            .collect(),
        VersionedName {
            name: "sample.review".parse().unwrap(),
            version: revision(1),
        },
        ReviewDelegationValidity::new(100, 200).unwrap(),
    )
    .unwrap()
}

#[derive(Debug, PartialEq, Eq)]
pub struct Snapshot {
    pub rows: Vec<(String, Vec<String>)>,
    pub oids: Vec<(String, i64)>,
}
pub fn rows<'a>(snapshot: &'a Snapshot, table: &str) -> &'a Vec<String> {
    &snapshot
        .rows
        .iter()
        .find(|(name, _)| name == table)
        .unwrap()
        .1
}
pub async fn pool_for(url: &str, schema: &str) -> PgPool {
    let schema = schema.to_owned();
    PgPoolOptions::new().max_connections(4).after_connect(move |connection, _| { let schema = schema.clone(); Box::pin(async move { query("SELECT set_config('search_path', $1, false),set_config('application_name', $1, false)").bind(schema).execute(connection).await?; Ok(()) }) }).connect(url).await.unwrap()
}
pub struct Fixture {
    pub admin: PgPool,
    pub pool: PgPool,
    pub store: ReviewDelegationStore,
    pub schema: String,
    pub installation_id: Uuid,
    pub max: u32,
    pub url: String,
}
impl Fixture {
    pub async fn new(max: u32) -> Self {
        let url = std::env::var("CYANREX_TEST_DATABASE_URL")
            .expect("explicit disposable database required");
        let admin = PgPoolOptions::new()
            .max_connections(3)
            .connect(&url)
            .await
            .unwrap();
        let schema = format!("review_delegation_{}", Uuid::new_v4().simple());
        query(&format!("CREATE SCHEMA {schema}"))
            .execute(&admin)
            .await
            .unwrap();
        let pool = pool_for(&url, &schema).await;
        let installation_id = Uuid::new_v4();
        let store =
            ReviewDelegationStore::new(pool.clone(), scope(), installation_id, &schema, max)
                .unwrap();
        Self {
            admin,
            pool,
            store,
            schema,
            installation_id,
            max,
            url,
        }
    }
    pub async fn ready(max: u32) -> Self {
        let f = Self::new(max).await;
        if let Err(error) = f.store.install_empty_namespace().await {
            f.cleanup().await;
            panic!("explicit fresh installer failed: {error:?}");
        }
        f
    }
    pub async fn reopen(&self) -> (ReviewDelegationStore, PgPool) {
        let pool = pool_for(&self.url, &self.schema).await;
        let store = ReviewDelegationStore::new(
            pool.clone(),
            scope(),
            self.installation_id,
            &self.schema,
            self.max,
        )
        .unwrap();
        (store, pool)
    }
    pub async fn sql(&self, statement: &str) {
        query(statement).execute(&self.pool).await.unwrap();
    }
    pub async fn snapshot(&self) -> Snapshot {
        let oids: Vec<(String, i64)> = query("SELECT relname AS n,oid::bigint AS oid FROM pg_class WHERE relnamespace=to_regnamespace($1) AND relkind='r' ORDER BY relname").bind(&self.schema).fetch_all(&self.admin).await.unwrap().into_iter().map(|row| (row.get("n"), row.get("oid"))).collect();
        let mut rows = Vec::new();
        for (name, _) in &oids {
            assert!(name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_'));
            let mut values: Vec<String> = query(&format!(
                "SELECT row_to_json(t)::text AS v FROM {}.{name} t",
                self.schema
            ))
            .fetch_all(&self.admin)
            .await
            .unwrap()
            .into_iter()
            .map(|row| row.get("v"))
            .collect();
            values.sort();
            rows.push((name.clone(), values));
        }
        Snapshot { rows, oids }
    }
    pub async fn cleanup(self) {
        self.pool.close().await;
        query(&format!("DROP SCHEMA {} CASCADE", self.schema))
            .execute(&self.admin)
            .await
            .unwrap();
        self.admin.close().await;
    }
}
