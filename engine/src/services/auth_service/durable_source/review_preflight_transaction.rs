//! A retained-host observation only. The caller supplies the original connection, locked
//! ledger and root. No grant, opinion, acceptance, content bytes or reusable proof escapes.
use super::{
    private_work::PrivateWorkContext, AuthorityId, Postgres,
    SessionReviewDelegationPreflightError as Error,
    SessionReviewDelegationPreflightWorkspace as Work, Transaction, Uuid,
};
use crate::{
    models::collaboration::TaskReviewDelegationIntent,
    services::review_delegation_store::verify_session_marker,
};
type Check<T> = Result<T, Error>;
type Tx<'a> = Transaction<'a, Postgres>;

pub(crate) struct PreflightLedger<'a> {
    pub(crate) namespace: &'a str,
    pub(crate) namespace_oid: u32,
    pub(crate) relation_oids: [u32; 5],
    pub(crate) installation_id: Uuid,
    pub(crate) max_delegations: u32,
    pub(crate) binding: [u8; 64],
}

impl PreflightLedger<'_> {
    async fn verify(&self, tx: &mut Tx<'_>, work: &Work) -> Check<()> {
        verify_session_marker(
            tx,
            self.namespace_oid,
            self.relation_oids,
            work.scope,
            self.installation_id,
            self.max_delegations,
            &work.origins,
            self.binding,
        )
        .await?;
        if work.admission_binding().await? != self.binding[32..] {
            return Err(Error::InvalidConfiguration);
        }
        Ok(())
    }
}

pub(crate) struct PreparedReviewPreflight {
    context: PrivateWorkContext,
    authority: AuthorityId,
    not_before: u64,
    expires_at: u64,
}

impl PreparedReviewPreflight {
    pub(crate) async fn prepare(
        tx: &mut Tx<'_>,
        token: &str,
        work: &Work,
        ledger: PreflightLedger<'_>,
        intent: Check<&TaskReviewDelegationIntent>,
    ) -> Check<Self> {
        let authority = work.scope.authority_id;
        let mut source = [0u8; 32];
        source.copy_from_slice(&ledger.binding[..32]);
        let mut context = PrivateWorkContext::begin_index_for_review(
            authority,
            tx,
            token,
            ledger.namespace,
            work.scope,
            source,
        )
        .await?;
        let intent = intent?;
        ledger.verify(tx, work).await?;
        context
            .select_target(tx, work.origins.task_route().0)
            .await?;
        work.check_work(tx, &mut context, intent).await?;
        // ACCESS SHARE protects physical identity, not concurrent marker edits. Read it
        // again after waiting for Task, counterpart and pinned inputs. Never infer capacity.
        context.select_target(tx, ledger.namespace).await?;
        ledger.verify(tx, work).await?;
        context.finish_retained_for(authority, tx).await?;
        Ok(Self {
            context,
            authority,
            not_before: intent.validity().not_before(),
            expires_at: intent.validity().expires_at(),
        })
    }

    /// Consume the pending observation after the host's closing storage checks in Source.
    pub(crate) async fn finish(self, tx: &mut Tx<'_>) -> Check<()> {
        if !self
            .context
            .finish_from_source_in_window(self.authority, tx, self.not_before, self.expires_at)
            .await?
        {
            return Err(Error::OutsideWindow);
        }
        Ok(())
    }
}
