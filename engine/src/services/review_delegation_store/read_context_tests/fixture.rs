use super::*;
use crate::sqlx_compat::PgPoolOptions;

pub(super) struct Fixture {
    pub(super) admin: PgPool,
    pub(super) pool: PgPool,
    pub(super) namespace: String,
    pub(super) tasks: String,
    pub(super) store: ReviewDelegationStore,
    pub(super) owner: ReviewParticipantRef,
    pub(super) other: ReviewParticipantRef,
}

impl Fixture {
    pub(super) async fn new() -> Self {
        let url = std::env::var("CYANREX_TEST_DATABASE_URL")
            .expect("explicit disposable database required");
        let admin = PgPoolOptions::new()
            .max_connections(2)
            .connect(&url)
            .await
            .unwrap();
        let suffix = Uuid::new_v4().simple().to_string();
        let namespace = format!("review_read_{suffix}");
        let tasks = format!("review_read_task_{suffix}");
        for name in [&namespace, &tasks] {
            sqlx::query(&format!("CREATE SCHEMA {name}"))
                .execute(&admin)
                .await
                .unwrap();
        }
        let selected = namespace.clone();
        let pool = PgPoolOptions::new()
            .max_connections(2)
            .after_connect(move |connection, _| {
                let selected = selected.clone();
                Box::pin(async move {
                    sqlx::query("SELECT set_config('search_path',$1,false)")
                        .bind(selected)
                        .execute(connection)
                        .await?;
                    Ok(())
                })
            })
            .connect(&url)
            .await
            .unwrap();
        let scope = WorkspaceRef {
            authority_id: Uuid::new_v4().try_into().unwrap(),
            workspace_id: Uuid::new_v4().try_into().unwrap(),
        };
        let participant = || {
            ReviewParticipantRef::new(
                PrincipalRef {
                    authority_id: scope.authority_id,
                    principal_id: Uuid::new_v4().try_into().unwrap(),
                },
                Uuid::new_v4().try_into().unwrap(),
            )
        };
        let mut tx = admin.begin().await.unwrap();
        sqlx::query("SELECT set_config('search_path',$1,true)")
            .bind(&tasks)
            .execute(&mut *tx)
            .await
            .unwrap();
        for statement in include_str!("../../../../migrations/0011_collaboration_tasks.sql")
            .split(';')
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            sqlx::query(statement).execute(&mut *tx).await.unwrap();
        }
        sqlx::query("INSERT INTO collaboration_task_schema VALUES(TRUE,2,$1,$2)")
            .bind(scope.authority_id.as_uuid())
            .bind(scope.workspace_id.as_uuid())
            .execute(&mut *tx)
            .await
            .unwrap();
        tx.commit().await.unwrap();
        let row = sqlx::query(
            "SELECT s.system_identifier::text AS system,
            d.oid::bigint AS oid,d.datdba::bigint AS owner FROM pg_catalog.pg_control_system() s
            CROSS JOIN pg_catalog.pg_database d WHERE d.datname=current_database()",
        )
        .fetch_one(&admin)
        .await
        .unwrap();
        let database = ReviewSqlDatabaseOrigin::new(
            row.get::<String, _>("system").parse().unwrap(),
            row.get::<i64, _>("oid").try_into().unwrap(),
            row.get::<i64, _>("owner").try_into().unwrap(),
        )
        .unwrap();
        let row = sqlx::query(
            "SELECT oid::bigint AS oid,nspowner::bigint AS owner
            FROM pg_catalog.pg_namespace WHERE nspname=$1",
        )
        .bind(&tasks)
        .fetch_one(&admin)
        .await
        .unwrap();
        let namespace_oid = row.get::<i64, _>("oid").try_into().unwrap();
        let namespace_owner = row.get::<i64, _>("owner").try_into().unwrap();
        let mut relations = [0; 3];
        let mut owners = [0; 3];
        for (index, table) in [
            "collaboration_task_schema",
            "collaboration_tasks",
            "collaboration_task_outbox",
        ]
        .into_iter()
        .enumerate()
        {
            let row = sqlx::query(
                "SELECT c.oid::bigint AS oid,c.relowner::bigint AS owner
                FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
                WHERE n.nspname=$1 AND c.relname=$2",
            )
            .bind(&tasks)
            .bind(table)
            .fetch_one(&admin)
            .await
            .unwrap();
            relations[index] = row.get::<i64, _>("oid").try_into().unwrap();
            owners[index] = row.get::<i64, _>("owner").try_into().unwrap();
        }
        let task_origin =
            ReviewTaskSqlOrigin::new(&tasks, namespace_oid, namespace_owner, 2, relations, owners)
                .unwrap();
        let origins = ReviewDelegationSqlOrigins::new(database, task_origin, None).unwrap();
        let store = ReviewDelegationStore::new_with_sql_origins(
            pool.clone(),
            scope,
            Uuid::new_v4(),
            &namespace,
            8,
            origins,
        )
        .unwrap();
        store.install_empty_namespace().await.unwrap();
        Self {
            admin,
            pool,
            namespace,
            tasks,
            store,
            owner: participant(),
            other: participant(),
        }
    }

    pub(super) async fn issue(&self, id: ReviewDelegationId) -> StoredReviewDelegation {
        let intent = TaskReviewDelegationIntent::new(
            TaskRef {
                workspace: self.store.scope,
                task_id: Uuid::new_v4().try_into().unwrap(),
            },
            1.try_into().unwrap(),
            self.owner,
            self.other,
            vec![],
            VersionedName {
                name: "test.review".parse().unwrap(),
                version: 1.try_into().unwrap(),
            },
            ReviewDelegationValidity::new(100, 200).unwrap(),
        )
        .unwrap();
        self.store.issue(id, intent).await.unwrap()
    }

    pub(super) async fn cleanup(self) {
        self.pool.close().await;
        for name in [&self.namespace, &self.tasks] {
            sqlx::query(&format!("DROP SCHEMA IF EXISTS {name} CASCADE"))
                .execute(&self.admin)
                .await
                .unwrap();
        }
        self.admin.close().await;
    }
}

pub(super) fn id() -> ReviewDelegationId {
    Uuid::new_v4().try_into().unwrap()
}
