//! Optional command lane for an explicitly provisioned workspace. Keep the preflight
//! connection read-only on the ledger. Neither pool options nor the Source escape to the CLI.
use super::files::PlatformReviewFiles;
use super::{
    ConfigError as Error, PlatformReviewBinding, PlatformReviewLedgerExpectation,
    PlatformReviewRoster, PlatformStorageConnector, VersionedName, Work,
};
use crate::{
    platform_host::{
        database_connection::{dial, options},
        inspect_platform_storage_markers_expected, PlatformDatabaseEndpoint,
        PlatformDatabaseTarget, PlatformHostPreflightConfig, PlatformStorageMarkerExpectation,
    },
    services::auth_service::durable_source::{
        DurableAuthSource, SessionReviewDelegationIssueWorkspace,
    },
    sqlx_compat::{query, Row},
};
use sqlx_core::connection::Connection;
use sqlx_postgres::{PgConnectOptions, PgConnection, PgPoolOptions};
use std::{sync::Arc, time::Duration};
use tokio::sync::Semaphore;

type Result<T> = std::result::Result<T, Error>;

/// Private configuration, never request data. The relation arrays use the order from
/// ReviewTaskSqlOrigin and ReviewArtifactSqlOrigin. Thread order is reads, messages, receipts.
pub struct PlatformReviewProvision {
    pub role: String,
    pub role_oid: u32,
    pub password: String,
    pub task: ([u32; 3], [u32; 3]),
    pub artifacts: ([u32; 4], [u32; 4]),
    pub threads: [u32; 3],
    pub ledger: PlatformReviewLedgerExpectation,
    pub policy: VersionedName,
    pub roster: PlatformReviewRoster,
}

/// Host-owned, single-use input. Its credential can only reach the workspace's local endpoint.
pub struct PlatformReviewCommandPlan {
    original: PlatformHostPreflightConfig,
    options: PgConnectOptions,
    checks: Arc<CommandChecks>,
    binding: PlatformReviewBinding,
}
pub(super) struct CommandChecks {
    pub(super) files: Option<PlatformReviewFiles>,
    pub(super) file_source: [u8; 32],
    pub(super) config: PlatformHostPreflightConfig,
    expected: PlatformStorageMarkerExpectation,
    ledger: String,
    owner: u32,
    namespace_oid: u32,
    ledger_oids: [u32; 5],
    ledger_owners: [u32; 5],
    threads: [u32; 3],
}

impl PlatformReviewProvision {
    /// Pure configuration. Reuse the original database, search path, namespace identities,
    /// marker pins and explicit endpoint, changing only the provisioned role and password.
    pub fn prepare(
        self,
        config: &PlatformHostPreflightConfig,
        expected: &PlatformStorageMarkerExpectation,
        endpoint: &PlatformDatabaseEndpoint,
    ) -> Result<PlatformReviewCommandPlan> {
        let invalid = Error::InvalidConfig;
        let original = config.target();
        if !expected.config_matches(config)
            || !self.roster.is_listed()
            || self.roster.owner().principal().authority_id != config.scope().authority_id
            || self.ledger.namespace == config.namespaces().source()
            || self.ledger.namespace_owner == self.role_oid
            || self.ledger.relation_owner_oids.contains(&self.role_oid)
            || self.task.1.contains(&self.role_oid)
            || self.artifacts.1.contains(&self.role_oid)
            || self.threads.iter().enumerate().any(|(i, oid)| {
                *oid == 0
                    || self.threads[..i].contains(oid)
                    || self.ledger.relation_oids.contains(oid)
            })
        {
            return Err(invalid);
        }
        let target = PlatformDatabaseTarget::new(
            original.database(),
            &self.role,
            original.system_identifier(),
            original.database_oid(),
        )
        .map_err(|_| invalid)?;
        let command = PlatformHostPreflightConfig::new(
            config.origin(),
            config.scope(),
            config.namespaces().clone(),
            target,
            config.limits(),
        )
        .map_err(|_| invalid)?;
        let (expected, origins) = expected
            .for_reviews(command.clone(), self.role_oid, self.task, self.artifacts)
            .map_err(|_| invalid)?;
        let options = options(&command, endpoint, &self.password).map_err(|_| invalid)?;
        let checks = CommandChecks {
            files: None,
            file_source: self.ledger.binding[..32].try_into().map_err(|_| invalid)?,
            config: command,
            expected,
            ledger: self.ledger.namespace.clone(),
            owner: self.ledger.namespace_owner,
            namespace_oid: self.ledger.namespace_oid,
            ledger_oids: self.ledger.relation_oids,
            ledger_owners: self.ledger.relation_owner_oids,
            threads: self.threads,
        };
        let binding =
            PlatformReviewBinding::with_reviewers(self.ledger, origins, self.policy, self.roster)?;
        Ok(PlatformReviewCommandPlan {
            original: config.clone(),
            options,
            checks: Arc::new(checks),
            binding,
        })
    }
}

impl CommandChecks {
    pub(super) async fn validate(&self, db: &mut PgConnection) -> Result<()> {
        inspect_platform_storage_markers_expected(&self.config, db, &self.expected)
            .await
            .map_err(|_| Error::Unavailable)?;
        // PostgreSQL row locks need UPDATE on a column. Limit those grants to key
        // columns, exclude login secrets, and check exact ledger grants on every checkout.
        // The Session and physical origin are still checked within each operation.
        let names = self.config.namespaces();
        let mut relations = super::ledger::TABLES.to_vec();
        relations.extend([
            "collaboration_review_thread_reads",
            "collaboration_review_thread_messages",
            "collaboration_review_thread_receipts",
        ]);
        if self.files.is_some() {
            relations.push("collaboration_review_thread_files");
        }
        let oids = self
            .ledger_oids
            .into_iter()
            .chain(self.threads)
            .chain(self.files.as_ref().map(|f| f.thread_oid))
            .map(i64::from)
            .collect::<Vec<_>>();
        let owners = self
            .ledger_owners
            .into_iter()
            .chain([self.owner; 3])
            .chain(self.files.as_ref().map(|_| self.owner))
            .map(i64::from)
            .collect::<Vec<_>>();
        let row = query(
            "SELECT NOT EXISTS (
                SELECT 1 FROM pg_catalog.pg_class c
                JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                JOIN pg_catalog.pg_roles r ON r.rolname = current_user
                WHERE n.nspname = ANY($1::text[]) AND c.relkind IN ('r','p')
                AND (c.relowner = r.oid OR pg_catalog.has_table_privilege(c.oid,
                    'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
                  OR pg_catalog.has_any_column_privilege(c.oid, 'INSERT, REFERENCES')
                  OR EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a WHERE a.attrelid = c.oid
                    AND a.attnum > 0 AND NOT a.attisdropped AND (
                      (c.relname = 'users' AND a.attname NOT IN ('username','account_id')
                       AND pg_catalog.has_column_privilege(c.oid,a.attnum,'SELECT'))
                      OR (pg_catalog.has_column_privilege(c.oid,a.attnum,'UPDATE')
                        AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_index i WHERE i.indrelid=c.oid
                            AND i.indisprimary AND a.attnum = ANY(i.indkey)))))))
              AND (SELECT count(*)=pg_catalog.cardinality($3::text[]) FROM pg_catalog.unnest($3::text[]) WITH ORDINALITY AS t(name, pos)
                   JOIN pg_catalog.pg_namespace n ON n.nspname=$2 AND n.nspowner::bigint=$4
                   JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=t.name
                   JOIN pg_catalog.pg_roles r ON r.rolname=current_user
                   WHERE n.oid::bigint=$7 AND c.oid::bigint=($5::bigint[])[t.pos]
                     AND c.relowner::bigint=($6::bigint[])[t.pos] AND c.relowner<>r.oid
                     AND pg_catalog.has_schema_privilege(n.oid,'USAGE')
                     AND NOT pg_catalog.has_schema_privilege(n.oid,'CREATE, USAGE WITH GRANT OPTION')
                     AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(n.nspacl) p WHERE p.grantee=0::oid)
                     AND c.relkind='r' AND c.relpersistence='p' AND NOT c.relrowsecurity
                     AND NOT c.relforcerowsecurity AND NOT c.relispartition
                     AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_inherits i WHERE c.oid IN (i.inhrelid,i.inhparent))
                     AND pg_catalog.has_table_privilege(c.oid,'SELECT')
                     AND (t.pos=1 OR pg_catalog.has_table_privilege(c.oid,'INSERT'))
                     AND (t.pos>5 OR pg_catalog.has_table_privilege(c.oid,'UPDATE'))
                     AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(c.relacl) p
                       WHERE p.grantee=0::oid OR (p.grantee=r.oid AND (p.is_grantable OR NOT (
                         p.privilege_type='SELECT' OR (t.pos>1 AND p.privilege_type='INSERT')
                         OR (t.pos<=5 AND p.privilege_type='UPDATE')))))
                     AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a,
                         pg_catalog.aclexplode(a.attacl) p
                       WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
                         AND p.grantee IN (0::oid,r.oid))) AS restricted",
        )
        .bind(&[names.source(), names.task(), names.artifacts()][..])
        .bind(&self.ledger)
        .bind(&relations[..])
        .bind(i64::from(self.owner))
        .bind(&oids[..])
        .bind(&owners[..])
        .bind(i64::from(self.namespace_oid))
        .fetch_one(&mut *db).await.map_err(|_| Error::Unavailable)?;
        if row
            .try_get::<bool, _>("restricted")
            .map_err(|_| Error::Unavailable)?
        {
            if let Some(files) = &self.files {
                files.verify_acl(db, self.owner).await?;
            }
            Ok(())
        } else {
            Err(Error::Unavailable)
        }
    }
}

pub(crate) struct BoundReviewCommands {
    pub(crate) files:
        Option<Arc<crate::services::auth_service::durable_source::review_files::FileWorkspace>>,
    pub(crate) source: DurableAuthSource,
    pub(crate) workspace: SessionReviewDelegationIssueWorkspace,
    pub(crate) roster: PlatformReviewRoster,
    pub(crate) binding: PlatformReviewBinding,
    pub(crate) threads: [u32; 3],
}

impl PlatformReviewCommandPlan {
    /// Only an explicit, pre-provisioned native workspace can add a file channel.
    pub fn with_files(mut self, files: PlatformReviewFiles) -> Result<Self> {
        let checks = Arc::get_mut(&mut self.checks).ok_or(Error::InvalidConfig)?;
        let names = self.original.namespaces();
        if checks.files.is_some()
            || checks.threads.contains(&files.thread_oid)
            || checks.ledger_oids.contains(&files.thread_oid)
        {
            return Err(Error::InvalidConfig);
        }
        files.validate_names(&[
            names.source(),
            names.task(),
            names.artifacts(),
            &checks.ledger,
        ])?;
        checks.files = Some(files);
        Ok(self)
    }

    pub(crate) async fn open(
        self,
        storage: &PlatformStorageConnector,
    ) -> Result<BoundReviewCommands> {
        if storage.config() != &self.original {
            return Err(Error::InvalidConfig);
        }
        tokio::time::timeout(Duration::from_secs(25), self.open_bound(storage))
            .await
            .map_err(|_| Error::Unavailable)?
    }

    async fn open_bound(self, storage: &PlatformStorageConnector) -> Result<BoundReviewCommands> {
        let scope = self.original.scope();
        self.binding.verify_preflight(storage).await?;
        // Fail a bad declaration once. Pool creation may otherwise retry an invalid
        // after_connect hook until the entire acquisition deadline has elapsed.
        let mut probe = dial(&self.options).await.map_err(|_| Error::Unavailable)?;
        let startup = async {
            self.checks.validate(&mut probe).await?;
            if let Some(files) = &self.checks.files {
                files.verify_markers(&mut probe, scope).await?;
            }
            Ok::<(), Error>(())
        }
        .await;
        probe.close().await.map_err(|_| Error::Unavailable)?;
        startup?;
        let checks = Arc::clone(&self.checks);
        let reuse = Arc::clone(&self.checks);
        let pool = PgPoolOptions::new()
            .max_connections(4)
            .acquire_timeout(Duration::from_secs(10))
            .after_connect(move |db, _| {
                let checks = Arc::clone(&checks);
                Box::pin(async move {
                    checks.validate(db).await.map_err(|_| {
                        sqlx_core::error::Error::Protocol("review connection unavailable".into())
                    })
                })
            })
            .before_acquire(move |db, _| {
                let checks = Arc::clone(&reuse);
                Box::pin(async move { Ok(checks.validate(db).await.is_ok()) })
            })
            .connect_with(self.options.clone())
            .await
            .map_err(|_| Error::Unavailable)?;
        let source = DurableAuthSource::new(pool, scope.authority_id);
        let reader = storage
            .content_reader(Arc::new(Semaphore::new(4)))
            .map_err(|_| Error::Unavailable)?;
        let work = Work::retained(
            scope,
            self.binding.origins.clone(),
            reader,
            self.binding.policy.clone(),
        )
        .map_err(|_| Error::InvalidConfig)?;
        let ledger = &self.binding.ledger;
        let workspace = source
            .review_delegation_issue_workspace(
                ledger.installation_id,
                &ledger.namespace,
                ledger.max_delegations,
                work,
            )
            .await
            .map_err(|_| Error::Unavailable)?;
        storage.verify_artifact_root()?;
        let files = if let Some(config) = &self.checks.files {
            Some(Arc::new(
                config
                    .open(&source, &self.options, &self.checks, storage)
                    .await?,
            ))
        } else {
            None
        };
        Ok(BoundReviewCommands {
            files,
            source,
            workspace,
            roster: self.binding.roster.clone(),
            binding: self.binding,
            threads: self.checks.threads,
        })
    }
}
