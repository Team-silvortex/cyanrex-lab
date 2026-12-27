//! Opt-in for the existing, preinstalled transfer stores. All names come from
//! private configuration. No schema creation, role change, migration or discovery.
use super::{
    commands::CommandChecks, ConfigError as Error, PlatformStorageConnector, WorkspaceRef,
};
use crate::{
    models::collaboration::FileGrantId,
    services::{
        auth_service::durable_source::{
            review_files::FileWorkspace, valid_platform_namespace, DurableAuthSource,
        },
        file_transfer::staging::ChunkStaging,
        file_upload_chunk_journal::FileUploadChunkJournal,
        file_upload_publication::FileUploadPublicationStore,
        file_upload_staging::{FileUploadPublisher, FileUploadStaging, JournaledFileUploadStaging},
        file_upload_store::{FileUploadLimits, FileUploadStore},
    },
    sqlx_compat::{query, Row},
};
use sqlx_postgres::{PgConnectOptions, PgConnection, PgPool, PgPoolOptions};
use std::{collections::HashSet, path::PathBuf, sync::Arc, time::Duration};
use uuid::Uuid;
type Result<T> = std::result::Result<T, Error>;

pub struct PlatformFileNamespace {
    pub namespace: String,
    pub namespace_oid: u32,
    pub installation_id: Uuid,
    pub relation_oids: Vec<u32>,
}

/// One owner, separate recipient grants, shared file/owner quota. These are
/// trusted pins. A client can select a card, never any of these settings.
pub struct PlatformReviewFiles {
    pub root: PathBuf,
    pub thread_oid: u32,
    pub publisher_grant_id: FileGrantId,
    pub max_bytes: u64,
    pub max_files: u32,
    pub max_chunks: u32,
    pub max_grants: u32,
    pub uploads: PlatformFileNamespace,
    pub journal: PlatformFileNamespace,
    pub publications: PlatformFileNamespace,
    pub publishers: PlatformFileNamespace,
    pub recipients: PlatformFileNamespace,
}

const TABLES: [&[&str]; 5] = [
    &["upload_schema", "uploads"],
    &["upload_chunk_schema", "upload_chunks"],
    &["publication_schema", "publications"],
    &[
        "publisher_grant_schema",
        "publisher_grants",
        "publisher_grant_changes",
    ],
    &[
        "recipient_grant_schema",
        "recipient_grants",
        "recipient_grant_changes",
    ],
];

impl PlatformReviewFiles {
    fn stores(&self) -> [&PlatformFileNamespace; 5] {
        [
            &self.uploads,
            &self.journal,
            &self.publications,
            &self.publishers,
            &self.recipients,
        ]
    }
    pub(super) fn validate_names(&self, reserved: &[&str]) -> Result<()> {
        let mut names = HashSet::new();
        let mut schemas = HashSet::new();
        let mut relations = HashSet::from([self.thread_oid]);
        let mut installations = HashSet::new();
        if self.thread_oid == 0 || !self.root.is_absolute() {
            return Err(Error::InvalidConfig);
        }
        for (store, tables) in self.stores().into_iter().zip(TABLES) {
            if !valid_platform_namespace(&store.namespace)
                || reserved.contains(&store.namespace.as_str())
                || !names.insert(&store.namespace)
                || store.namespace_oid == 0
                || !schemas.insert(store.namespace_oid)
                || store.installation_id.is_nil()
                || !installations.insert(store.installation_id)
                || store.relation_oids.len() != tables.len()
                || store
                    .relation_oids
                    .iter()
                    .any(|oid| *oid == 0 || !relations.insert(*oid))
            {
                return Err(Error::InvalidConfig);
            }
        }
        Ok(())
    }

    // PostgreSQL SHARE / SHARE ROW EXCLUSIVE table fences require UPDATE. The
    // command role cannot add publisher grants or edit schema ownership/ACLs.
    pub(super) async fn verify_acl(&self, db: &mut PgConnection, owner: u32) -> Result<()> {
        let mut names = Vec::new();
        let mut relations = Vec::new();
        let mut schemas = Vec::new();
        let mut identities = Vec::new();
        let mut inserts = Vec::new();
        for (position, (store, tables)) in self.stores().into_iter().zip(TABLES).enumerate() {
            for (index, table) in tables.iter().enumerate() {
                names.push(store.namespace.as_str());
                schemas.push(i64::from(store.namespace_oid));
                relations.push(format!("collaboration_file_{table}"));
                identities.push(i64::from(store.relation_oids[index]));
                inserts.push(index != 0 && position != 3);
            }
        }
        let row=query(
            "SELECT count(*)=pg_catalog.cardinality($1::text[]) AS ok
             FROM pg_catalog.unnest($1::text[]) WITH ORDINALITY t(name,pos)
             JOIN pg_catalog.pg_namespace n ON n.nspname=t.name AND n.oid::bigint=($2::bigint[])[t.pos]
             JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=($3::text[])[t.pos]
             JOIN pg_catalog.pg_roles r ON r.rolname=current_user
             WHERE c.oid::bigint=($4::bigint[])[t.pos] AND n.nspowner::bigint=$6
               AND c.relowner=n.nspowner AND c.relowner<>r.oid
               AND pg_catalog.has_schema_privilege(n.oid,'USAGE')
               AND NOT pg_catalog.has_schema_privilege(n.oid,'CREATE, USAGE WITH GRANT OPTION')
               AND NOT EXISTS(SELECT 1 FROM pg_catalog.aclexplode(n.nspacl) a WHERE a.grantee=0::oid)
               AND c.relkind='r' AND c.relpersistence='p' AND NOT c.relrowsecurity
               AND NOT c.relforcerowsecurity AND NOT c.relispartition AND NOT c.relhasrules
               AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_trigger g WHERE g.tgrelid=c.oid AND NOT g.tgisinternal)
               AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_inherits i WHERE c.oid IN (i.inhrelid,i.inhparent))
               AND pg_catalog.has_table_privilege(c.oid,'SELECT')
               AND pg_catalog.has_table_privilege(c.oid,'UPDATE')
               AND pg_catalog.has_table_privilege(c.oid,'INSERT')=($5::bool[])[t.pos]
               AND NOT pg_catalog.has_table_privilege(c.oid,'TRIGGER, REFERENCES, DELETE, TRUNCATE')
               AND NOT EXISTS(SELECT 1 FROM pg_catalog.aclexplode(c.relacl) a
                    WHERE a.grantee=0::oid OR (a.grantee=r.oid AND (a.is_grantable OR
                    a.privilege_type NOT IN ('SELECT','UPDATE','INSERT'))))
               AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_attribute x,pg_catalog.aclexplode(x.attacl) a
                 WHERE x.attrelid=c.oid AND x.attnum>0 AND NOT x.attisdropped AND a.grantee IN(0::oid,r.oid))"
        ).bind(&names[..]).bind(&schemas[..]).bind(&relations[..]).bind(&identities[..])
            .bind(&inserts[..]).bind(i64::from(owner)).fetch_one(db).await.map_err(|_|Error::Unavailable)?;
        if row.try_get("ok").map_err(|_| Error::Unavailable)? {
            Ok(())
        } else {
            Err(Error::Unavailable)
        }
    }

    /// The immutable installation settings are checked again by the respective
    /// stores inside their own pinned transactions, including after waits.
    pub(super) async fn verify_markers(
        &self,
        db: &mut PgConnection,
        scope: WorkspaceRef,
    ) -> Result<()> {
        let limits=[
            ("uploads_oid=$6 AND total_bytes=$7 AND owner_bytes=$7 AND total_uploads=$8 AND owner_uploads=$8",self.max_files),
            ("chunks_oid=$6 AND max_entries=$8",self.max_chunks),
            ("publications_oid=$6 AND max_publications=$8",self.max_files),
            ("grants_oid=$6 AND changes_oid=$9 AND max_grants=$8",self.max_grants),
            ("grants_oid=$6 AND changes_oid=$9 AND max_grants=$8",self.max_grants),
        ];
        for ((store, tables), (condition, limit)) in
            self.stores().into_iter().zip(TABLES).zip(limits)
        {
            // Validated lower-case identifiers, static column lists and parameterized values.
            let sql = format!(
                "SELECT singleton AND version=1 AND authority_id=$1 AND workspace_id=$2
                 AND installation_id=$3 AND namespace_oid=$4 AND schema_oid=$5
                 AND $7::bigint>=0 AND $9::bigint>=0 AND {condition} AS ok
                 FROM ONLY \"{}\".collaboration_file_{} LIMIT 2",
                store.namespace, tables[0]
            );
            let rows = query(&sql)
                .bind(scope.authority_id.as_uuid())
                .bind(scope.workspace_id.as_uuid())
                .bind(store.installation_id)
                .bind(i64::from(store.namespace_oid))
                .bind(i64::from(store.relation_oids[0]))
                .bind(i64::from(store.relation_oids[1]))
                .bind(i64::try_from(self.max_bytes).map_err(|_| Error::InvalidConfig)?)
                .bind(i32::try_from(limit).map_err(|_| Error::InvalidConfig)?)
                .bind(i64::from(store.relation_oids.get(2).copied().unwrap_or(0)))
                .fetch_all(&mut *db)
                .await
                .map_err(|_| Error::Unavailable)?;
            if rows.len() != 1
                || !rows[0]
                    .try_get::<bool, _>("ok")
                    .map_err(|_| Error::Unavailable)?
            {
                return Err(Error::Unavailable);
            }
        }
        Ok(())
    }

    pub(super) async fn open(
        &self,
        source: &DurableAuthSource,
        options: &PgConnectOptions,
        checks: &Arc<CommandChecks>,
        storage: &PlatformStorageConnector,
    ) -> Result<FileWorkspace> {
        let invalid = |_| Error::InvalidConfig;
        let scope = storage.config().scope();
        let artifact = storage.artifact_path();
        if self.root.starts_with(artifact) || artifact.starts_with(&self.root) {
            return Err(Error::InvalidConfig);
        }
        let chunks = ChunkStaging::open(scope, &self.root, 2).map_err(|_| Error::Unavailable)?;
        let publishers = source
            .file_publisher_grant_workspace(
                &self.publishers.namespace,
                scope,
                self.publishers.installation_id,
                self.max_grants,
            )
            .map_err(invalid)?;
        let recipients = source
            .file_recipient_grant_workspace(
                &self.recipients.namespace,
                scope,
                self.recipients.installation_id,
                self.max_grants,
            )
            .map_err(|_| Error::InvalidConfig)?;
        let limits = FileUploadLimits::new(
            self.max_bytes,
            self.max_bytes,
            self.max_files,
            self.max_files,
        )
        .map_err(|_| Error::InvalidConfig)?;
        let uploads = FileUploadStore::new(
            store_pool(options, checks, &self.uploads).await?,
            scope,
            self.uploads.installation_id,
            &self.uploads.namespace,
            limits,
        )
        .map_err(|_| Error::InvalidConfig)?;
        let journal = FileUploadChunkJournal::new(
            store_pool(options, checks, &self.journal).await?,
            scope,
            self.journal.installation_id,
            &self.journal.namespace,
            self.max_chunks,
        )
        .map_err(|_| Error::InvalidConfig)?;
        let publication = FileUploadPublicationStore::new(
            store_pool(options, checks, &self.publications).await?,
            scope,
            self.publications.installation_id,
            &self.publications.namespace,
            self.max_files,
        )
        .map_err(|_| Error::InvalidConfig)?;
        let local = FileUploadStaging::new(uploads.clone(), chunks.clone(), 2)
            .map_err(|_| Error::InvalidConfig)?;
        let stage = JournaledFileUploadStaging::new(local.clone(), journal.clone())
            .map_err(|_| Error::InvalidConfig)?;
        let publisher = FileUploadPublisher::new(local, journal.clone(), publication.clone())
            .map_err(|_| Error::InvalidConfig)?;
        let mut publishing = source
            .file_publishing_workspace(publisher.clone(), publishers.clone())
            .map_err(|_| Error::InvalidConfig)?;
        let mut downloads = source
            .file_download_workspace(publication.clone(), recipients.clone())
            .map_err(|_| Error::InvalidConfig)?;
        publishing.review_source = Some(checks.file_source);
        downloads.review_source = Some(checks.file_source);
        let download_chunks = source
            .file_chunk_read_workspace(downloads.clone(), chunks, 2)
            .map_err(|_| Error::InvalidConfig)?;
        Ok(FileWorkspace {
            hash_slots: Arc::new(tokio::sync::Semaphore::new(2)),
            table_oid: self.thread_oid,
            publisher_id: self.publisher_grant_id,
            publishers,
            recipients,
            uploads,
            journal,
            publication,
            stage,
            publisher,
            publishing,
            downloads,
            download_chunks,
        })
    }
}

async fn store_pool(
    options: &PgConnectOptions,
    checks: &Arc<CommandChecks>,
    store: &PlatformFileNamespace,
) -> Result<PgPool> {
    let fresh = Arc::clone(checks);
    let reuse = Arc::clone(checks);
    let target = store.namespace.clone();
    let path = target.clone();
    PgPoolOptions::new()
        .max_connections(2)
        .acquire_timeout(Duration::from_secs(10))
        .after_connect(move |db, _| {
            let checks = Arc::clone(&fresh);
            let target = target.clone();
            Box::pin(async move { select_store(db, &checks, &target, false).await })
        })
        .before_acquire(move |db, _| {
            let checks = Arc::clone(&reuse);
            let path = path.clone();
            Box::pin(async move { Ok(select_store(db, &checks, &path, true).await.is_ok()) })
        })
        .connect_with(options.clone())
        .await
        .map_err(|_| Error::Unavailable)
}

async fn select_store(
    db: &mut PgConnection,
    checks: &CommandChecks,
    target: &str,
    reused: bool,
) -> std::result::Result<(), sqlx_core::error::Error> {
    if reused {
        query(
            "SELECT pg_catalog.set_config('search_path',$1,false)
             WHERE pg_catalog.current_setting('search_path')=$2",
        )
        .bind(checks.config.namespaces().source())
        .bind(target)
        .fetch_one(&mut *db)
        .await?;
    }
    checks
        .validate(db)
        .await
        .map_err(|_| sqlx_core::error::Error::Protocol("file connection unavailable".into()))?;
    query("SELECT pg_catalog.set_config('search_path',$1,false)")
        .bind(target)
        .execute(db)
        .await?;
    Ok(())
}
