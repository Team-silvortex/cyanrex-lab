use super::*;

pub const LEDGER_TABLES: [&str; 3] = [
    "collaboration_review_delegation_schema",
    "collaboration_review_delegations",
    "collaboration_review_delegation_changes",
];
pub const TASK_TABLES: [&str; 3] = [
    "collaboration_task_schema",
    "collaboration_tasks",
    "collaboration_task_outbox",
];
pub const ARTIFACT_TABLES: [&str; 4] = [
    "collaboration_artifact_schema",
    "collaboration_artifacts",
    "collaboration_artifact_revisions",
    "collaboration_artifact_outbox",
];

pub fn scope() -> WorkspaceRef {
    WorkspaceRef {
        authority_id: "8b075b0b-8118-4c37-9224-337ba22f40c6".parse().unwrap(),
        workspace_id: "267c6b0f-182c-4980-a925-cdc967327c57".parse().unwrap(),
    }
}
pub fn participant(seed: u128) -> ReviewParticipantRef {
    ReviewParticipantRef::new(
        PrincipalRef {
            authority_id: scope().authority_id,
            principal_id: Uuid::from_u128(seed + 100).try_into().unwrap(),
        },
        Uuid::from_u128(seed + 200).try_into().unwrap(),
    )
}
pub fn id(seed: u128) -> ReviewDelegationId {
    Uuid::from_u128(seed + 300).try_into().unwrap()
}
pub fn rev(value: u64) -> RevisionNumber {
    value.try_into().unwrap()
}
pub fn intent(seed: u128, targets: usize) -> TaskReviewDelegationIntent {
    TaskReviewDelegationIntent::new(
        TaskRef {
            workspace: scope(),
            task_id: Uuid::from_u128(seed + 400).try_into().unwrap(),
        },
        rev(17),
        participant(1),
        participant(2),
        (0..targets)
            .map(|i| ArtifactRef {
                workspace: scope(),
                artifact_id: Uuid::from_u128(1000 + i as u128).try_into().unwrap(),
                revision_id: Uuid::from_u128(2000 + i as u128).try_into().unwrap(),
                sha256: "a".repeat(64).parse().unwrap(),
            })
            .collect(),
        VersionedName {
            name: "sample.review".parse().unwrap(),
            version: rev(1),
        },
        ReviewDelegationValidity::new(100, 200).unwrap(),
    )
    .unwrap()
}

pub async fn pool_for(url: &str, namespace: &str) -> PgPool {
    let namespace = namespace.to_owned();
    PgPoolOptions::new().max_connections(3).after_connect(move |connection, _| {
        let namespace = namespace.clone();
        Box::pin(async move {
            query("SELECT set_config('search_path', $1, false),set_config('application_name', $1, false)")
                .bind(namespace).execute(connection).await?;
            Ok(())
        })
    }).connect(url).await.unwrap()
}

#[derive(Clone)]
pub struct OriginData {
    pub system: u64,
    pub database: u32,
    pub database_owner: u32,
    pub task_namespace: String,
    pub task_namespace_oid: u32,
    pub task_owner: u32,
    pub task_version: i32,
    pub task_relations: [u32; 3],
    pub task_owners: [u32; 3],
    pub artifact_namespace: String,
    pub artifact_namespace_oid: u32,
    pub artifact_owner: u32,
    pub artifact_relations: [u32; 4],
    pub artifact_owners: [u32; 4],
}
impl OriginData {
    pub fn mapping(&self, artifacts: bool) -> ReviewDelegationSqlOrigins {
        ReviewDelegationSqlOrigins::new(
            ReviewSqlDatabaseOrigin::new(self.system, self.database, self.database_owner).unwrap(),
            ReviewTaskSqlOrigin::new(
                &self.task_namespace,
                self.task_namespace_oid,
                self.task_owner,
                self.task_version,
                self.task_relations,
                self.task_owners,
            )
            .unwrap(),
            artifacts.then(|| {
                ReviewArtifactSqlOrigin::new(
                    &self.artifact_namespace,
                    self.artifact_namespace_oid,
                    self.artifact_owner,
                    self.artifact_relations,
                    self.artifact_owners,
                )
                .unwrap()
            }),
        )
        .unwrap()
    }
}

pub struct Fixture {
    pub url: String,
    pub admin: PgPool,
    pub pool: PgPool,
    pub schema: String,
    pub task_schema: String,
    pub artifact_schema: String,
    pub installation: Uuid,
    pub origins: OriginData,
    pub store: ReviewDelegationStore,
}
impl Fixture {
    pub async fn new(version: i32, artifacts: bool) -> Self {
        let url = std::env::var("CYANREX_TEST_DATABASE_URL")
            .expect("explicit disposable database required");
        Self::with_url(url, version, artifacts).await
    }
    pub async fn with_url(url: String, version: i32, artifacts: bool) -> Self {
        let admin = PgPoolOptions::new()
            .max_connections(2)
            .connect(&url)
            .await
            .unwrap();
        let token = Uuid::new_v4().simple().to_string();
        let schema = format!("review_origin_{token}");
        let task_schema = format!("review_task_{token}");
        let artifact_schema = format!("review_artifact_{token}");
        for namespace in [&schema, &task_schema, &artifact_schema] {
            query(&format!("CREATE SCHEMA {namespace}"))
                .execute(&admin)
                .await
                .unwrap();
        }
        let task_pool = pool_for(&url, &task_schema).await;
        let task_sql = match version {
            2 => include_str!("../../migrations/0011_collaboration_tasks.sql"),
            3 => include_str!("../../migrations/0014_collaboration_task_content.sql"),
            _ => unreachable!(),
        };
        install_resource(&task_pool, task_sql, TASK_TABLES[0], version).await;
        task_pool.close().await;
        let artifact_pool = pool_for(&url, &artifact_schema).await;
        install_resource(
            &artifact_pool,
            include_str!("../../migrations/0012_collaboration_artifacts.sql"),
            ARTIFACT_TABLES[0],
            1,
        )
        .await;
        artifact_pool.close().await;
        let origins = capture_origins(&admin, &task_schema, &artifact_schema, version).await;
        let pool = pool_for(&url, &schema).await;
        let installation = Uuid::new_v4();
        let store = ReviewDelegationStore::new_with_sql_origins(
            pool.clone(),
            scope(),
            installation,
            &schema,
            8,
            origins.mapping(artifacts),
        )
        .unwrap();
        Self {
            url,
            admin,
            pool,
            schema,
            task_schema,
            artifact_schema,
            installation,
            origins,
            store,
        }
    }
    pub async fn ready(version: i32, artifacts: bool) -> Self {
        let f = Self::new(version, artifacts).await;
        if let Err(error) = f.store.install_empty_namespace().await {
            f.cleanup().await;
            panic!("explicit origin installer failed: {error:?}");
        }
        f
    }
    pub fn mapped(&self, origins: ReviewDelegationSqlOrigins) -> ReviewDelegationStore {
        ReviewDelegationStore::new_with_sql_origins(
            self.pool.clone(),
            scope(),
            self.installation,
            &self.schema,
            8,
            origins,
        )
        .unwrap()
    }
    pub async fn sql(&self, statement: &str) {
        query(statement).execute(&self.admin).await.unwrap();
    }
    pub async fn ledger_snapshot(&self) -> Vec<Vec<String>> {
        let mut snapshot = Vec::new();
        for table in LEDGER_TABLES {
            let mut rows: Vec<String> = query(&format!(
                "SELECT row_to_json(t)::text AS body FROM {}.{table} t",
                self.schema
            ))
            .fetch_all(&self.admin)
            .await
            .unwrap()
            .into_iter()
            .map(|r| r.get("body"))
            .collect();
            rows.sort();
            snapshot.push(rows);
        }
        snapshot
    }
    pub async fn cleanup(self) {
        self.pool.close().await;
        for schema in [&self.schema, &self.task_schema, &self.artifact_schema] {
            query(&format!("DROP SCHEMA IF EXISTS {schema} CASCADE"))
                .execute(&self.admin)
                .await
                .unwrap();
        }
        self.admin.close().await;
    }
}

async fn install_resource(pool: &PgPool, migration: &str, marker: &str, version: i32) {
    for statement in migration
        .split(';')
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        query(statement).execute(pool).await.unwrap();
    }
    query(&format!(
        "INSERT INTO {marker} (singleton,version,authority_id,workspace_id) VALUES(TRUE,$1,$2,$3)"
    ))
    .bind(version)
    .bind(scope().authority_id.as_uuid())
    .bind(scope().workspace_id.as_uuid())
    .execute(pool)
    .await
    .unwrap();
}

pub async fn capture_origins(
    admin: &PgPool,
    tasks: &str,
    artifacts: &str,
    version: i32,
) -> OriginData {
    let row = query("SELECT s.system_identifier::text AS system,d.oid::bigint AS database,d.datdba::bigint AS owner FROM pg_catalog.pg_control_system() s CROSS JOIN pg_catalog.pg_database d WHERE d.datname=pg_catalog.current_database()")
        .fetch_one(admin).await.unwrap();
    let (task_namespace_oid, task_owner) = namespace_identity(admin, tasks).await;
    let (artifact_namespace_oid, artifact_owner) = namespace_identity(admin, artifacts).await;
    let (task_relations, task_owners) = relation_identities(admin, tasks, TASK_TABLES).await;
    let (artifact_relations, artifact_owners) =
        relation_identities(admin, artifacts, ARTIFACT_TABLES).await;
    OriginData {
        system: row.get::<String, _>("system").parse().unwrap(),
        database: row.get::<i64, _>("database").try_into().unwrap(),
        database_owner: row.get::<i64, _>("owner").try_into().unwrap(),
        task_namespace: tasks.into(),
        task_namespace_oid,
        task_owner,
        task_version: version,
        task_relations,
        task_owners,
        artifact_namespace: artifacts.into(),
        artifact_namespace_oid,
        artifact_owner,
        artifact_relations,
        artifact_owners,
    }
}
async fn namespace_identity(admin: &PgPool, name: &str) -> (u32, u32) {
    let row = query("SELECT oid::bigint AS oid,nspowner::bigint AS owner FROM pg_catalog.pg_namespace WHERE nspname=$1")
        .bind(name).fetch_one(admin).await.unwrap();
    (
        row.get::<i64, _>("oid").try_into().unwrap(),
        row.get::<i64, _>("owner").try_into().unwrap(),
    )
}
async fn relation_identities<const N: usize>(
    admin: &PgPool,
    namespace: &str,
    names: [&str; N],
) -> ([u32; N], [u32; N]) {
    let mut oids = [0; N];
    let mut owners = [0; N];
    for (index, table) in names.iter().enumerate() {
        let row = query("SELECT c.oid::bigint AS oid,c.relowner::bigint AS owner FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relname=$2")
            .bind(namespace).bind(table).fetch_one(admin).await.unwrap();
        oids[index] = row.get::<i64, _>("oid").try_into().unwrap();
        owners[index] = row.get::<i64, _>("owner").try_into().unwrap();
    }
    (oids, owners)
}
