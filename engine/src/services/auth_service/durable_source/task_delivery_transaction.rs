//! Private read of a single Task delivery. A check file is never an authorization input.
use super::{private_work::PrivateWorkContext, *};
use crate::{
    models::collaboration::{RevisionNumber, TaskId, TaskRef, WorkspaceRef},
    services::task_store::{read_delivery_in_transaction, TaskDeliveryReceipt},
};

pub(crate) struct PreparedTaskDeliveryRead {
    authority_id: AuthorityId,
    context: PrivateWorkContext,
    pending: Option<TaskDeliveryReceipt>,
}

impl PreparedTaskDeliveryRead {
    pub(crate) async fn prepare(
        tx: &mut Transaction<'_, Postgres>,
        token: &str,
        namespace: &str,
        scope: WorkspaceRef,
        task_id: TaskId,
        revision: RevisionNumber,
    ) -> std::result::Result<Self, SessionTaskError> {
        let authority_id = scope.authority_id;
        let context =
            PrivateWorkContext::begin_index_for(authority_id, tx, token, namespace, scope).await?;
        let reference = TaskRef {
            workspace: scope,
            task_id,
        };
        let pending =
            read_delivery_in_transaction(tx, scope, reference, context.owner, revision).await?;
        context.finish_retained_for(authority_id, tx).await?;
        Ok(Self {
            authority_id,
            context,
            pending,
        })
    }

    pub(crate) async fn finish(
        self,
        tx: &mut Transaction<'_, Postgres>,
    ) -> std::result::Result<Option<TaskDeliveryReceipt>, SessionTaskError> {
        self.context
            .finish_from_source_for(self.authority_id, tx)
            .await?;
        Ok(self.pending)
    }
}
