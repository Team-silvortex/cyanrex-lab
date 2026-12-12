//! Explicit trusted SQL coordinates only, not authenticated provenance, root or byte access.
//! No public deserializer/exported observations, discovery, installation, rebind or repair.
use super::{namespace, sqlx, Result, ReviewDelegationStoreError, Row, Tx, WorkspaceRef};

#[cfg(test)]
mod tests;
mod verification;

fn invalid() -> ReviewDelegationStoreError {
    ReviewDelegationStoreError::InvalidInput
}
fn mismatch() -> ReviewDelegationStoreError {
    ReviewDelegationStoreError::SqlOriginMismatch
}
fn valid_relations<const N: usize>(relations: &[u32; N], owners: &[u32; N]) -> bool {
    relations.iter().all(|oid| *oid != 0)
        && owners.iter().all(|oid| *oid != 0)
        && relations
            .iter()
            .enumerate()
            .all(|(i, oid)| !relations[..i].contains(oid))
}

/// Pure operator-supplied physical database declaration, never a connection or permission.
#[derive(Clone, PartialEq, Eq)]
pub struct ReviewSqlDatabaseOrigin {
    system_identifier: u64,
    database_oid: u32,
    database_owner_oid: u32,
}
impl ReviewSqlDatabaseOrigin {
    pub fn new(system_identifier: u64, database_oid: u32, database_owner_oid: u32) -> Result<Self> {
        if system_identifier == 0 || database_oid == 0 || database_owner_oid == 0 {
            return Err(invalid());
        }
        Ok(Self {
            system_identifier,
            database_oid,
            database_owner_oid,
        })
    }
}

/// Exact Task SQL installation coordinates. Both supported legacy versions remain explicit.
#[derive(Clone, PartialEq, Eq)]
pub struct ReviewTaskSqlOrigin {
    namespace: String,
    namespace_oid: u32,
    namespace_owner_oid: u32,
    version: i32,
    relation_oids: [u32; 3],
    relation_owner_oids: [u32; 3],
}
impl ReviewTaskSqlOrigin {
    pub fn new(
        namespace: &str,
        namespace_oid: u32,
        namespace_owner_oid: u32,
        version: i32,
        relation_oids: [u32; 3],
        relation_owner_oids: [u32; 3],
    ) -> Result<Self> {
        if !namespace::valid_name(namespace)
            || namespace_oid == 0
            || namespace_owner_oid == 0
            || !matches!(version, 2 | 3)
            || !valid_relations(&relation_oids, &relation_owner_oids)
        {
            return Err(invalid());
        }
        Ok(Self {
            namespace: namespace.into(),
            namespace_oid,
            namespace_owner_oid,
            version,
            relation_oids,
            relation_owner_oids,
        })
    }
}

/// Exact schema-1 Artifact SQL coordinates only. No filesystem root or content is opened.
#[derive(Clone, PartialEq, Eq)]
pub struct ReviewArtifactSqlOrigin {
    namespace: String,
    namespace_oid: u32,
    namespace_owner_oid: u32,
    relation_oids: [u32; 4],
    relation_owner_oids: [u32; 4],
}
impl ReviewArtifactSqlOrigin {
    pub fn new(
        namespace: &str,
        namespace_oid: u32,
        namespace_owner_oid: u32,
        relation_oids: [u32; 4],
        relation_owner_oids: [u32; 4],
    ) -> Result<Self> {
        if !namespace::valid_name(namespace)
            || namespace_oid == 0
            || namespace_owner_oid == 0
            || !valid_relations(&relation_oids, &relation_owner_oids)
        {
            return Err(invalid());
        }
        Ok(Self {
            namespace: namespace.into(),
            namespace_oid,
            namespace_owner_oid,
            relation_oids,
            relation_owner_oids,
        })
    }
}

/// Trusted immutable routing declaration, never current Task ownership or reviewer authority.
#[derive(Clone, PartialEq, Eq)]
pub struct ReviewDelegationSqlOrigins {
    database: ReviewSqlDatabaseOrigin,
    task: ReviewTaskSqlOrigin,
    artifacts: Option<ReviewArtifactSqlOrigin>,
}
impl ReviewDelegationSqlOrigins {
    // Borrow the configured names directly so the command cannot verify one store and read another.
    #[cfg(unix)]
    pub(crate) fn task_route(&self) -> (&str, i32) {
        (&self.task.namespace, self.task.version)
    }

    #[cfg(unix)]
    pub(crate) fn artifact_namespace(&self) -> Option<&str> {
        self.artifacts
            .as_ref()
            .map(|origin| origin.namespace.as_str())
    }

    pub fn new(
        database: ReviewSqlDatabaseOrigin,
        task: ReviewTaskSqlOrigin,
        artifacts: Option<ReviewArtifactSqlOrigin>,
    ) -> Result<Self> {
        if artifacts.as_ref().is_some_and(|artifact| {
            artifact.namespace == task.namespace
                || artifact.namespace_oid == task.namespace_oid
                || artifact
                    .relation_oids
                    .iter()
                    .any(|oid| task.relation_oids.contains(oid))
        }) {
            return Err(invalid());
        }
        Ok(Self {
            database,
            task,
            artifacts,
        })
    }

    pub(super) fn check_ledger_namespace(&self, namespace: &str) -> Result<()> {
        if !namespace::valid_name(namespace)
            || namespace == self.task.namespace
            || self
                .artifacts
                .as_ref()
                .is_some_and(|artifact| namespace == artifact.namespace)
        {
            return Err(invalid());
        }
        Ok(())
    }

    pub(super) fn supports_targets(&self, has_targets: bool) -> Result<()> {
        if has_targets && self.artifacts.is_none() {
            return Err(mismatch());
        }
        Ok(())
    }

    /// Fixed bounded internal bytes, never a public input, grant token or baseline discovery.
    pub(super) fn canonical(&self) -> Vec<u8> {
        let artifacts = self.artifacts.as_ref().map(|artifact| {
            serde_json::json!({
                "namespace": artifact.namespace,
                "namespace_oid": artifact.namespace_oid,
                "namespace_owner_oid": artifact.namespace_owner_oid,
                "version": 1,
                "relation_oids": artifact.relation_oids,
                "relation_owner_oids": artifact.relation_owner_oids,
            })
        });
        serde_json::to_vec(&serde_json::json!({
            "version": 1,
            "database": {
                "system_identifier": self.database.system_identifier,
                "database_oid": self.database.database_oid,
                "database_owner_oid": self.database.database_owner_oid,
            },
            "task": {
                "namespace": self.task.namespace,
                "namespace_oid": self.task.namespace_oid,
                "namespace_owner_oid": self.task.namespace_owner_oid,
                "version": self.task.version,
                "relation_oids": self.task.relation_oids,
                "relation_owner_oids": self.task.relation_owner_oids,
            },
            "artifacts": artifacts,
        }))
        .expect("fixed bounded SQL-origin values serialize")
    }
}
