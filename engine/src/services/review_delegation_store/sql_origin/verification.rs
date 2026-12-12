//! Borrowed transaction checks over explicit original coordinates. No routing or business reads.
use super::*;
use sqlx_core::executor::Executor;

const TASK_TABLES: [&str; 3] = [
    "collaboration_task_schema",
    "collaboration_tasks",
    "collaboration_task_outbox",
];
const ARTIFACT_TABLES: [&str; 4] = [
    "collaboration_artifact_schema",
    "collaboration_artifacts",
    "collaboration_artifact_revisions",
    "collaboration_artifact_outbox",
];
const PLAN: &str = "cyanrex_review_delegation_sql_origins_v1";

fn storage(_: sqlx::Error) -> ReviewDelegationStoreError {
    ReviewDelegationStoreError::StorageUnavailable
}
fn qualified(namespace: &str, table: &str) -> String {
    // Restricted identifiers and fixed table names only; no supplied SQL is interpolated.
    format!("\"{namespace}\".\"{table}\"")
}

struct Resource<'a> {
    namespace: &'a str,
    namespace_oid: u32,
    namespace_owner_oid: u32,
    version: i32,
    tables: &'static [&'static str],
    relation_oids: &'a [u32],
    relation_owner_oids: &'a [u32],
}

impl ReviewDelegationSqlOrigins {
    fn resources(&self) -> Vec<Resource<'_>> {
        let mut resources = vec![Resource {
            namespace: &self.task.namespace,
            namespace_oid: self.task.namespace_oid,
            namespace_owner_oid: self.task.namespace_owner_oid,
            version: self.task.version,
            tables: &TASK_TABLES,
            relation_oids: &self.task.relation_oids,
            relation_owner_oids: &self.task.relation_owner_oids,
        }];
        if let Some(artifacts) = &self.artifacts {
            resources.push(Resource {
                namespace: &artifacts.namespace,
                namespace_oid: artifacts.namespace_oid,
                namespace_owner_oid: artifacts.namespace_owner_oid,
                version: 1,
                tables: &ARTIFACT_TABLES,
                relation_oids: &artifacts.relation_oids,
                relation_owner_oids: &artifacts.relation_owner_oids,
            });
        }
        resources
    }

    /// Ledger get/revoke retain physical database identity without requiring old resources.
    pub(in super::super) async fn verify_database(&self, tx: &mut Tx<'_>) -> Result<()> {
        let row = sqlx::query(
            "SELECT d.oid::bigint AS database_oid, d.datdba::bigint AS owner_oid
            FROM pg_catalog.pg_database d WHERE d.datname=pg_catalog.current_database()",
        )
        .fetch_optional(&mut **tx)
        .await
        .map_err(storage)?
        .ok_or_else(mismatch)?;
        if row.try_get::<i64, _>("database_oid").map_err(storage)?
            != i64::from(self.database.database_oid)
            || row.try_get::<i64, _>("owner_oid").map_err(storage)?
                != i64::from(self.database.database_owner_oid)
        {
            return Err(mismatch());
        }
        // No fallback to address/name/OID equality if the caller lacks this explicit permission.
        let row = sqlx::query("SELECT system_identifier::text AS system_identifier FROM pg_catalog.pg_control_system()")
            .fetch_one(&mut **tx).await.map_err(storage)?;
        let system_identifier = row
            .try_get::<String, _>("system_identifier")
            .map_err(storage)?
            .parse::<u64>()
            .map_err(|_| mismatch())?;
        if system_identifier != self.database.system_identifier {
            return Err(mismatch());
        }
        Ok(())
    }

    /// Metadata identity only. Caller owns deadlines, original namespace and COMMIT.
    pub(crate) async fn verify(&self, tx: &mut Tx<'_>, scope: WorkspaceRef) -> Result<()> {
        let original_path: String =
            sqlx::query("SELECT pg_catalog.current_setting('search_path') AS path")
                .fetch_one(&mut **tx)
                .await
                .map_err(storage)?
                .try_get("path")
                .map_err(storage)?;
        self.verify_database(tx).await?;
        let resources = self.resources();
        // Detect absent/replaced objects without opening them. These observations are not pins;
        // the complete identity checks repeat below after acquiring this transaction's locks.
        for resource in &resources {
            self.verify_relations(tx, resource, false).await?;
        }
        let relations = resources
            .iter()
            .flat_map(|resource| {
                resource
                    .tables
                    .iter()
                    .map(move |table| format!("ONLY {}", qualified(resource.namespace, table)))
            })
            .collect::<Vec<_>>()
            .join(", ");
        // Simple Query parse/rewrite only. Never plan/execute SELECT or adopt an existing plan.
        // DEALLOCATE leaves this same transaction's AccessShare locks held through finalization.
        Executor::execute(
            &mut **tx,
            format!("PREPARE {PLAN} AS SELECT 1 FROM {relations}; DEALLOCATE {PLAN}").as_str(),
        )
        .await
        .map_err(storage)?;
        // EVERY physical relation, owner, namespace and held lock precedes ANY marker row read.
        for resource in &resources {
            self.verify_relations(tx, resource, true).await?;
        }
        for resource in &resources {
            verify_marker_shape(tx, resource).await?;
        }
        for resource in &resources {
            read_marker(tx, resource, scope).await?;
        }
        // Recheck original identities after marker reads; replacements never become a baseline.
        for resource in &resources {
            self.verify_relations(tx, resource, true).await?;
        }
        self.verify_database(tx).await?;
        let path: String = sqlx::query("SELECT pg_catalog.current_setting('search_path') AS path")
            .fetch_one(&mut **tx)
            .await
            .map_err(storage)?
            .try_get("path")
            .map_err(storage)?;
        if path != original_path {
            return Err(mismatch());
        }
        Ok(())
    }

    async fn verify_relations(
        &self,
        tx: &mut Tx<'_>,
        resource: &Resource<'_>,
        require_lock: bool,
    ) -> Result<()> {
        for (index, table) in resource.tables.iter().enumerate() {
            let rows = sqlx::query(
                "SELECT n.oid::bigint AS namespace_oid,n.nspowner::bigint AS namespace_owner_oid,
                c.oid::bigint AS relation_oid,c.relowner::bigint AS relation_owner_oid,
                pg_catalog.to_regnamespace($1)::oid::bigint AS resolved_namespace,
                pg_catalog.to_regclass($3)::oid::bigint AS resolved_relation,
                c.relkind='r' AND c.relpersistence='p' AND NOT c.relrowsecurity
                    AND NOT c.relforcerowsecurity AND NOT c.relispartition AND NOT c.relhassubclass
                    AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_inherits i
                        WHERE i.inhrelid=c.oid OR i.inhparent=c.oid) AS ordinary,
                EXISTS(SELECT 1 FROM pg_catalog.pg_locks l WHERE l.pid=pg_catalog.pg_backend_pid()
                    AND l.locktype='relation' AND l.database=$4::oid AND l.relation=c.oid
                    AND l.mode='AccessShareLock' AND l.granted) AS held
                FROM pg_catalog.pg_namespace n JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid
                WHERE n.nspname=$1 AND c.relname=$2 LIMIT 2",
            )
            .bind(resource.namespace)
            .bind(*table)
            .bind(qualified(resource.namespace, table))
            .bind(i64::from(self.database.database_oid))
            .fetch_all(&mut **tx)
            .await
            .map_err(storage)?;
            if rows.len() != 1 {
                return Err(mismatch());
            }
            let row = &rows[0];
            for (field, expected) in [
                ("namespace_oid", resource.namespace_oid),
                ("namespace_owner_oid", resource.namespace_owner_oid),
                ("relation_oid", resource.relation_oids[index]),
                ("relation_owner_oid", resource.relation_owner_oids[index]),
            ] {
                if row.try_get::<i64, _>(field).map_err(storage)? != i64::from(expected) {
                    return Err(mismatch());
                }
            }
            if row
                .try_get::<Option<i64>, _>("resolved_namespace")
                .map_err(storage)?
                != Some(i64::from(resource.namespace_oid))
                || row
                    .try_get::<Option<i64>, _>("resolved_relation")
                    .map_err(storage)?
                    != Some(i64::from(resource.relation_oids[index]))
                || !row.try_get::<bool, _>("ordinary").map_err(storage)?
                || (require_lock && !row.try_get::<bool, _>("held").map_err(storage)?)
            {
                return Err(mismatch());
            }
        }
        Ok(())
    }
}

async fn verify_marker_shape(tx: &mut Tx<'_>, resource: &Resource<'_>) -> Result<()> {
    let row = sqlx::query("WITH expected(name,type_oid) AS (VALUES
        ('singleton','pg_catalog.bool'::regtype::oid),('version','pg_catalog.int4'::regtype::oid),
        ('authority_id','pg_catalog.uuid'::regtype::oid),('workspace_id','pg_catalog.uuid'::regtype::oid))
        SELECT (SELECT count(*) FROM pg_catalog.pg_attribute a
            WHERE a.attrelid=$1::oid AND a.attnum>0 AND NOT a.attisdropped)=4
            AND NOT EXISTS(SELECT 1 FROM expected e LEFT JOIN pg_catalog.pg_attribute a
                ON a.attrelid=$1::oid AND a.attname=e.name AND a.attnum>0 AND NOT a.attisdropped
                WHERE a.attnum IS NULL OR a.atttypid<>e.type_oid OR a.atttypmod<>-1
                    OR NOT a.attnotnull OR a.attgenerated<>'' OR a.attidentity<>''
                    OR NOT a.attislocal OR a.attinhcount<>0) AS columns_valid,
        EXISTS(SELECT 1 FROM pg_catalog.pg_constraint k
            JOIN pg_catalog.pg_index i ON i.indexrelid=k.conindid
            WHERE k.conrelid=$1::oid AND k.contype='p' AND k.convalidated AND NOT k.condeferrable
                AND k.conislocal AND k.coninhcount=0 AND i.indisunique AND i.indisvalid AND i.indisready
                AND k.conkey=ARRAY(SELECT a.attnum FROM pg_catalog.pg_attribute a
                    WHERE a.attrelid=$1::oid AND a.attname='singleton'
                        AND a.attnum>0 AND NOT a.attisdropped AND a.attnotnull)::smallint[]) AS key_valid")
        .bind(i64::from(resource.relation_oids[0])).fetch_one(&mut **tx).await.map_err(storage)?;
    if !row.try_get::<bool, _>("columns_valid").map_err(storage)?
        || !row.try_get::<bool, _>("key_valid").map_err(storage)?
    {
        return Err(mismatch());
    }
    Ok(())
}

async fn read_marker(tx: &mut Tx<'_>, resource: &Resource<'_>, scope: WorkspaceRef) -> Result<()> {
    let rows = sqlx::query(&format!(
        "SELECT tableoid::oid::bigint AS oid,singleton,version,authority_id,workspace_id
        FROM ONLY {} LIMIT 2",
        qualified(resource.namespace, resource.tables[0])
    ))
    .fetch_all(&mut **tx)
    .await
    .map_err(storage)?;
    if rows.len() != 1 {
        return Err(mismatch());
    }
    let row = &rows[0];
    if row.try_get::<i64, _>("oid").map_err(storage)? != i64::from(resource.relation_oids[0])
        || !row.try_get::<bool, _>("singleton").map_err(storage)?
        || row.try_get::<i32, _>("version").map_err(storage)? != resource.version
        || row
            .try_get::<uuid::Uuid, _>("authority_id")
            .map_err(storage)?
            != scope.authority_id.as_uuid()
        || row
            .try_get::<uuid::Uuid, _>("workspace_id")
            .map_err(storage)?
            != scope.workspace_id.as_uuid()
    {
        return Err(mismatch());
    }
    Ok(())
}
