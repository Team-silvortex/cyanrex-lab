//! Owner preflight stays on the retained low-privilege connection. Only the explicitly
//! provisioned command lane has a separate pool. Neither path installs a ledger.
pub(super) mod commands;
pub(super) mod files;
mod ledger;
mod roster;
use super::{PlatformStorageConnectionError as ConfigError, PlatformStorageConnector};
use crate::{
    models::collaboration::{
        ReviewParticipantRef, TaskReviewDelegationIntent, VersionedName, WorkspaceRef,
    },
    services::{
        auth_service::durable_source::{
            review_preflight_transaction::{PreflightLedger, PreparedReviewPreflight},
            valid_token, DurableAuthError, SessionCommandError,
            SessionReviewDelegationIssueWorkspace, SessionReviewDelegationPreflightError as Error,
            SessionReviewDelegationPreflightWorkspace as Work, SessionTaskError,
        },
        review_delegation_store::{ReviewDelegationSqlOrigins, ReviewLedgerPins},
    },
};
pub use ledger::PlatformReviewLedgerExpectation;
pub use roster::PlatformReviewRoster;
use sqlx_core::connection::Connection;
use std::{sync::Arc, time::Duration};
use tokio::sync::Semaphore;

/// Fixed participant incarnations and a manual content Task installation.
/// These settings must come from trusted provisioning, never the request or first connection.
pub struct PlatformReviewBinding {
    ledger: PlatformReviewLedgerExpectation,
    origins: ReviewDelegationSqlOrigins,
    policy: VersionedName,
    roster: PlatformReviewRoster,
}

impl PlatformReviewBinding {
    pub(super) async fn verify_preflight(
        &self,
        storage: &PlatformStorageConnector,
    ) -> Result<(), ConfigError> {
        let mut connection = storage.connect().await?;
        let mut tx = connection
            .begin_with("BEGIN READ ONLY")
            .await
            .map_err(|_| ConfigError::Unavailable)?;
        storage.verify_transaction(&mut tx).await?;
        let ledger = &self.ledger;
        ledger.verify(&mut tx).await?;
        // Keep the five relation locks. Compare the actual installation, quota, scope,
        // origins and saved binding, then discard the transaction-local search path.
        crate::sqlx_compat::query("SELECT pg_catalog.set_config('search_path',$1,true)")
            .bind(&ledger.namespace)
            .execute(&mut *tx)
            .await
            .map_err(|_| ConfigError::Unavailable)?;
        crate::services::review_delegation_store::verify_session_marker(
            &mut tx,
            ledger.namespace_oid,
            ledger.relation_oids,
            storage.config().scope(),
            ledger.installation_id,
            ledger.max_delegations,
            &self.origins,
            ledger.binding,
        )
        .await
        .map_err(|_| ConfigError::Unavailable)?;
        tx.commit().await.map_err(|_| ConfigError::Unavailable)?;
        connection
            .close()
            .await
            .map_err(|_| ConfigError::Unavailable)
    }

    pub fn new(
        ledger: PlatformReviewLedgerExpectation,
        origins: ReviewDelegationSqlOrigins,
        policy: VersionedName,
        owner: ReviewParticipantRef,
        reviewer: ReviewParticipantRef,
    ) -> Result<Self, ConfigError> {
        Self::with_reviewers(
            ledger,
            origins,
            policy,
            PlatformReviewRoster::pair(owner, reviewer)?,
        )
    }

    pub fn with_reviewers(
        ledger: PlatformReviewLedgerExpectation,
        origins: ReviewDelegationSqlOrigins,
        policy: VersionedName,
        roster: PlatformReviewRoster,
    ) -> Result<Self, ConfigError> {
        let (task, version) = origins.task_route();
        let artifacts = origins
            .artifact_namespace()
            .ok_or(ConfigError::InvalidConfig)?;
        if version != 3 || task == ledger.namespace || artifacts == ledger.namespace {
            return Err(ConfigError::InvalidConfig);
        }
        Ok(Self {
            ledger,
            origins,
            policy,
            roster,
        })
    }
}

pub(crate) struct PlatformReviewPreflightConnector {
    storage: Arc<PlatformStorageConnector>,
    binding: PlatformReviewBinding,
    workers: Arc<Semaphore>,
}

impl PlatformReviewPreflightConnector {
    pub(crate) fn new(
        storage: impl Into<Arc<PlatformStorageConnector>>,
        binding: PlatformReviewBinding,
    ) -> Result<Self, ConfigError> {
        let storage = storage.into();
        let config = storage.config();
        let names = config.namespaces();
        if config.scope().authority_id != binding.roster.owner().principal().authority_id
            || binding.ledger.namespace == names.source()
            || binding.origins.task_route().0 != names.task()
            || binding.origins.artifact_namespace() != Some(names.artifacts())
        {
            return Err(ConfigError::InvalidConfig);
        }
        Ok(Self {
            storage,
            binding,
            workers: Arc::new(Semaphore::new(4)),
        })
    }

    /// Require the independently provisioned Session commands to refer to this installation.
    /// Never transfer the command pool, credentials or write permissions to the preflight.
    pub(crate) fn bind_commands(
        &self,
        workspace: &mut SessionReviewDelegationIssueWorkspace,
    ) -> Result<(), ConfigError> {
        let ledger = &self.binding.ledger;
        if workspace.scope() != self.scope() || workspace.binding() != ledger.binding {
            return Err(ConfigError::InvalidConfig);
        }
        workspace
            .retain_ledger(
                &self.binding.origins,
                &self.binding.policy,
                &ledger.namespace,
                ledger.installation_id,
                ledger.max_delegations,
                ReviewLedgerPins {
                    namespace_oid: ledger.namespace_oid,
                    namespace_owner: ledger.namespace_owner,
                    relation_oids: ledger.relation_oids,
                    relation_owners: ledger.relation_owner_oids,
                },
            )
            .ok_or(ConfigError::InvalidConfig)
    }

    pub(crate) fn origin(&self) -> &str {
        self.storage.origin()
    }
    pub(crate) fn scope(&self) -> WorkspaceRef {
        self.storage.config().scope()
    }
    pub(crate) fn policy(&self) -> &VersionedName {
        &self.binding.policy
    }
    pub(crate) fn roster(&self) -> &PlatformReviewRoster {
        &self.binding.roster
    }

    fn check_intent<'a>(
        &self,
        intent: &'a TaskReviewDelegationIntent,
    ) -> Result<&'a TaskReviewDelegationIntent, Error> {
        if intent.owner() != self.roster().owner()
            || self
                .roster()
                .lookup(intent.reviewer().principal().principal_id)
                != Some(intent.reviewer())
        {
            return Err(Error::OwnerMismatch);
        }
        if intent.task().workspace != self.scope() {
            return Err(Error::TaskMismatch);
        }
        if intent.policy() != &self.binding.policy {
            return Err(Error::PolicyMismatch);
        }
        Ok(intent)
    }

    pub(crate) async fn preflight(
        &self,
        token: &str,
        intent: Option<&TaskReviewDelegationIntent>,
    ) -> Result<(), Error> {
        if !valid_token(token) {
            return Err(SessionCommandError::InvalidSession.into());
        }
        // Defer the result of recipient and policy resolution until the original
        // retained-connection transaction has authenticated this Session.
        let intent = intent
            .ok_or(Error::ReviewerUnavailable)
            .and_then(|i| self.check_intent(i));
        let mut connection = self.storage.connect().await.map_err(unavailable)?;
        let result = tokio::time::timeout(Duration::from_secs(10), async {
            let reader = self
                .storage
                .content_reader(Arc::clone(&self.workers))
                .map_err(SessionTaskError::from)?;
            let work = Work::retained(
                self.scope(),
                self.binding.origins.clone(),
                reader,
                self.binding.policy.clone(),
            )?;
            let mut tx = connection
                .begin_with("BEGIN ISOLATION LEVEL READ COMMITTED")
                .await
                .map_err(DurableAuthError::from)?;
            self.storage
                .verify_transaction(&mut tx)
                .await
                .map_err(unavailable)?;
            let ledger = &self.binding.ledger;
            ledger.verify(&mut tx).await.map_err(unavailable)?;
            let pins = PreflightLedger {
                namespace: &ledger.namespace,
                namespace_oid: ledger.namespace_oid,
                relation_oids: ledger.relation_oids,
                installation_id: ledger.installation_id,
                max_delegations: ledger.max_delegations,
                binding: ledger.binding,
            };
            let pending =
                PreparedReviewPreflight::prepare(&mut tx, token, &work, pins, intent).await?;
            ledger.verify(&mut tx).await.map_err(unavailable)?;
            self.storage
                .verify_transaction(&mut tx)
                .await
                .map_err(unavailable)?;
            self.storage.verify_artifact_root().map_err(unavailable)?;
            pending.finish(&mut tx).await?;
            tx.commit().await.map_err(DurableAuthError::from)?;
            Ok(())
        })
        .await
        .unwrap_or(Err(DurableAuthError::StorageUnavailable.into()));
        // Closing is bounded separately. A lost response never triggers another observation.
        let _ = tokio::time::timeout(Duration::from_secs(10), connection.close()).await;
        result
    }
}

fn unavailable(_: ConfigError) -> DurableAuthError {
    DurableAuthError::StorageUnavailable
}
