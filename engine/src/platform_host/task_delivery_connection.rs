//! Available only through the host's explicit Task-bound text capability.
use super::*;
use crate::{
    models::collaboration::{RevisionNumber, TaskId},
    services::{
        auth_service::durable_source::task_delivery_transaction::PreparedTaskDeliveryRead,
        task_store::TaskDeliveryReceipt,
    },
};

impl PlatformTaskTextArtifactConnector {
    pub(crate) async fn delivery_receipt(
        &self,
        token: &str,
        task_id: TaskId,
        revision: RevisionNumber,
    ) -> Result<Option<TaskDeliveryReceipt>, SessionTaskError> {
        if !valid_token(token) {
            return Err(SessionCommandError::InvalidSession.into());
        }
        let mut connection = self
            .storage
            .connect()
            .await
            .map_err(|_| DurableAuthError::StorageUnavailable)?;
        let result = tokio::time::timeout(Duration::from_secs(10), async {
            let mut tx = connection
                .begin_with("BEGIN ISOLATION LEVEL READ COMMITTED")
                .await
                .map_err(DurableAuthError::from)?;
            self.verify(&mut tx).await?;
            let prepared = PreparedTaskDeliveryRead::prepare(
                &mut tx,
                token,
                self.storage.config().namespaces().task(),
                self.scope(),
                task_id,
                revision,
            )
            .await?;
            self.storage
                .verify_artifact_root()
                .map_err(|_| DurableAuthError::StorageUnavailable)?;
            self.verify(&mut tx).await?;
            let pending = prepared.finish(&mut tx).await?;
            tx.commit().await.map_err(DurableAuthError::from)?;
            Ok(pending)
        })
        .await
        .unwrap_or(Err(DurableAuthError::StorageUnavailable.into()));
        let _ = tokio::time::timeout(Duration::from_secs(10), connection.close()).await;
        result
    }
}
