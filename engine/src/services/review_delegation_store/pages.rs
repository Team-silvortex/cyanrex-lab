//! Page one configured pair's active declarations, never the whole ledger or its history.
//! Candidate positions are hints for one read. Opening a row always checks it from scratch.
use super::{
    records::{invalid, ReadSelector, Selected},
    schema::SchemaPin,
    *,
};

// Each candidate requires the same Task and Artifact verification as opening a receipt.
pub(crate) const REVIEW_PAGE_SIZE: u32 = 4;

/// The route fixes the side. Only a roster owner selects a peer by public principal ID.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum ReviewPageSide {
    Inbox,
    Outbox,
}

pub(crate) struct PendingReviewPage {
    schema: SchemaPin,
    pub(crate) peer: ReviewParticipantRef,
    reviewer: ReviewParticipantRef,
    offset: u32,
    observed: i64,
    candidates: Vec<ReviewDelegationId>,
    rows: Vec<Selected>,
}

impl PendingReviewPage {
    pub(crate) fn records(&self) -> impl Iterator<Item = &StoredReviewDelegation> {
        self.rows.iter().map(|row| &row.record)
    }

    pub(crate) fn next_offset(&self) -> Option<u32> {
        (self.candidates.len() > self.rows.len()).then_some(self.offset + REVIEW_PAGE_SIZE)
    }
}

impl ReviewDelegationStore {
    /// The current Session supplies the actor. Never infer the recipient of a roster outbox.
    pub(crate) fn page_peer(
        &self,
        side: ReviewPageSide,
        actor: ReviewParticipantRef,
        reviewer_id: Option<PrincipalId>,
    ) -> Option<ReviewParticipantRef> {
        let people = self.retained_participants()?;
        match (side, reviewer_id) {
            (ReviewPageSide::Inbox, None) if people.reviewers.contains(&actor) => {
                Some(people.owner)
            }
            (ReviewPageSide::Outbox, None) if !people.roster && actor == people.owner => {
                people.reviewers.first().copied()
            }
            (ReviewPageSide::Outbox, Some(id)) => self
                .reviewers_for(actor)?
                .iter()
                .copied()
                .find(|reviewer| reviewer.principal().principal_id == id),
            _ => None,
        }
    }

    async fn page_candidates(
        &self,
        tx: &mut Tx<'_>,
        reviewer: ReviewParticipantRef,
        offset: u32,
        observed: i64,
    ) -> Result<Vec<ReviewDelegationId>> {
        let owner = self
            .retained_participants()
            .filter(|people| people.reviewers.contains(&reviewer))
            .ok_or_else(invalid)?
            .owner;
        // Filter both account incarnations before reading payloads, even for the lookahead.
        let rows = sqlx::query(
            "SELECT delegation_id FROM collaboration_review_delegations
             WHERE owner_id=$1 AND owner_account_id=$2 AND reviewer_id=$3 AND reviewer_account_id=$4
               AND revision=1 AND revoked_at IS NULL AND not_before <= $5 AND expires_at > $5
             ORDER BY issued_at DESC, delegation_id ASC LIMIT $6 OFFSET $7",
        )
        .bind(owner.principal().principal_id.as_uuid())
        .bind(owner.account_id().as_uuid())
        .bind(reviewer.principal().principal_id.as_uuid())
        .bind(reviewer.account_id().as_uuid())
        .bind(observed)
        .bind(i64::from(REVIEW_PAGE_SIZE) + 1)
        .bind(i64::from(offset))
        .fetch_all(&mut **tx)
        .await?;
        if !rows.is_empty() && offset as usize + rows.len() > self.max_delegations as usize {
            return Err(invalid());
        }
        rows.into_iter()
            .map(|row| {
                ReviewDelegationId::try_from(row.try_get::<Uuid, _>("delegation_id")?)
                    .map_err(|_| invalid())
            })
            .collect()
    }

    async fn page_row(
        &self,
        tx: &mut Tx<'_>,
        reviewer: ReviewParticipantRef,
        id: ReviewDelegationId,
    ) -> Result<Selected> {
        // page_peer already checked the actor. Both directions filter individual heads
        // by the selected recipient and active revision, never the owner's entire roster.
        let selector = ReadSelector::Reviewer(reviewer, records::revision(1)?);
        selector.validate(self)?;
        self.read_filtered(tx, id, Some(selector))
            .await?
            .ok_or_else(invalid)
    }

    pub(crate) async fn pending_review_page(
        &self,
        tx: &mut Tx<'_>,
        side: ReviewPageSide,
        actor: ReviewParticipantRef,
        offset: u32,
        reviewer_id: Option<PrincipalId>,
    ) -> Result<Option<PendingReviewPage>> {
        if offset >= MAX_REVIEW_DELEGATIONS || !offset.is_multiple_of(REVIEW_PAGE_SIZE) {
            return Err(ReviewDelegationStoreError::InvalidInput);
        }
        let Some(peer) = self.page_peer(side, actor, reviewer_id) else {
            return Ok(None);
        };
        let reviewer = match side {
            ReviewPageSide::Inbox => actor,
            ReviewPageSide::Outbox => peer,
        };
        self.fence_metadata_read(tx).await?;
        let schema = self.check_schema(tx, false).await?;
        let observed = sqlx::query(
            "SELECT pg_catalog.floor(extract(epoch FROM pg_catalog.clock_timestamp()))::bigint AS observed",
        ).fetch_one(&mut **tx).await?.try_get("observed")?;
        let candidates = self.page_candidates(tx, reviewer, offset, observed).await?;
        let mut rows = Vec::new();
        for &id in candidates.iter().take(REVIEW_PAGE_SIZE as usize) {
            rows.push(self.page_row(tx, reviewer, id).await?);
        }
        Ok(Some(PendingReviewPage {
            schema,
            peer,
            reviewer,
            offset,
            observed,
            candidates,
            rows,
        }))
    }

    pub(crate) async fn verify_review_page(
        &self,
        tx: &mut Tx<'_>,
        page: &PendingReviewPage,
    ) -> Result<()> {
        self.fence_metadata_read(tx).await?;
        page.schema.verify(self, tx, false).await?;
        // Use the original observation for set equality. A separate final clock sample
        // governs disclosure, including grants expiring during a later Task lock wait.
        let candidates = self
            .page_candidates(tx, page.reviewer, page.offset, page.observed)
            .await?;
        if candidates != page.candidates {
            return Err(invalid());
        }
        for row in &page.rows {
            let current = self.page_row(tx, page.reviewer, row.record.id()).await?;
            if current != *row || current.fingerprint()? != row.fingerprint()? {
                return Err(invalid());
            }
        }
        page.schema.verify(self, tx, false).await
    }
}
