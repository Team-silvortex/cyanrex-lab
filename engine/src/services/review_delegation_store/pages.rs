//! Page one configured pair's shares. Only owner activity includes revocation metadata.
//! Candidate positions are hints for one read. Opening a row always checks it from scratch.
use super::{
    records::{invalid, ReadSelector, Selected},
    schema::SchemaPin,
    thread_tables::ThreadTable,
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

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum ReviewPageView {
    Mailbox,
    Activity,
    Conversations {
        reads: u32,
        messages: ThreadMessageTables,
    },
}

struct PagePair {
    owner: ReviewParticipantRef,
    reviewer: ReviewParticipantRef,
    side: ReviewPageSide,
    view: ReviewPageView,
}

impl PagePair {
    fn selector(&self, revoked: bool) -> Result<ReadSelector> {
        if !revoked {
            return Ok(ReadSelector::Reviewer(self.reviewer, records::revision(1)?));
        }
        if self.view != ReviewPageView::Activity || self.side != ReviewPageSide::Outbox {
            return Err(invalid());
        }
        Ok(ReadSelector::Owner(self.owner))
    }

    // Never let an owner's acceptance affect the order, offsets or lookahead of a
    // reviewer page. A revocation replaces the owner's active summary, including its
    // opinion, with the two timestamps from the original declaration and its history.
    fn query(&self) -> &'static str {
        match (self.view, self.side) {
            (ReviewPageView::Mailbox, _) =>
                "SELECT delegation_id, issued_at AS sort_at, false AS revoked
                 FROM collaboration_review_delegations
                 WHERE owner_id=$1 AND owner_account_id=$2 AND reviewer_id=$3 AND reviewer_account_id=$4
                   AND revision=1 AND revoked_at IS NULL AND not_before <= $5 AND expires_at > $5
                 ORDER BY issued_at DESC, delegation_id ASC LIMIT $6 OFFSET $7",
            (ReviewPageView::Conversations { .. }, _) =>
                "SELECT d.delegation_id, false AS revoked, t.message_count,
                        COALESCE(t.latest,d.issued_at) AS sort_at
                 FROM collaboration_review_delegations d
                 CROSS JOIN LATERAL (
                    SELECT pg_catalog.max(m.sent_at) AS latest, pg_catalog.count(*) AS message_count
                    FROM (SELECT sent_at, sender_id, sender_account_id
                          FROM ONLY collaboration_review_thread_messages
                          WHERE installation_id=$8 AND delegation_id=d.delegation_id
                          ORDER BY sequence LIMIT $9) m
                    WHERE (m.sender_id=d.owner_id AND m.sender_account_id=d.owner_account_id)
                       OR (m.sender_id=d.reviewer_id AND m.sender_account_id=d.reviewer_account_id)
                 ) t
                 WHERE d.owner_id=$1 AND d.owner_account_id=$2 AND d.reviewer_id=$3 AND d.reviewer_account_id=$4
                   AND d.revision=1 AND d.revoked_at IS NULL AND d.not_before <= $5 AND d.expires_at > $5
                 ORDER BY sort_at DESC, d.delegation_id ASC LIMIT $6 OFFSET $7",
            (ReviewPageView::Activity, ReviewPageSide::Inbox) =>
                "SELECT d.delegation_id, COALESCE(r.recorded_at,d.issued_at) AS sort_at, false AS revoked
                 FROM collaboration_review_delegations d
                 LEFT JOIN collaboration_delegated_reviews r ON r.delegation_id=d.delegation_id
                 WHERE d.owner_id=$1 AND d.owner_account_id=$2 AND d.reviewer_id=$3 AND d.reviewer_account_id=$4
                   AND d.revision=1 AND d.revoked_at IS NULL AND d.not_before <= $5 AND d.expires_at > $5
                 ORDER BY sort_at DESC, d.delegation_id ASC LIMIT $6 OFFSET $7",
            (ReviewPageView::Activity, ReviewPageSide::Outbox) =>
                "SELECT d.delegation_id, d.revoked_at IS NOT NULL AS revoked,
                    COALESCE(d.revoked_at,a.accepted_at,r.recorded_at,d.issued_at) AS sort_at
                 FROM collaboration_review_delegations d
                 LEFT JOIN collaboration_delegated_reviews r
                    ON d.revoked_at IS NULL AND r.delegation_id=d.delegation_id
                 LEFT JOIN collaboration_task_acceptances a
                    ON a.delegation_id=d.delegation_id AND a.review_id=r.review_id
                    AND a.task_id=d.task_id AND a.task_revision=d.task_revision
                 WHERE d.owner_id=$1 AND d.owner_account_id=$2 AND d.reviewer_id=$3 AND d.reviewer_account_id=$4
                   AND ((d.revision=1 AND d.revoked_at IS NULL AND d.not_before <= $5 AND d.expires_at > $5)
                     OR (d.revision=2 AND d.revoked_at IS NOT NULL))
                 ORDER BY sort_at DESC, d.delegation_id ASC LIMIT $6 OFFSET $7",
        }
    }
}

#[derive(PartialEq, Eq)]
struct Candidate {
    id: ReviewDelegationId,
    sort_at: i64,
    revoked: bool,
    // A send can change the unread badge without changing a second-precision timestamp.
    message_count: i64,
}

pub(crate) struct PendingReviewPage {
    schema: SchemaPin,
    pub(crate) peer: ReviewParticipantRef,
    pair: PagePair,
    offset: u32,
    observed: i64,
    candidates: Vec<Candidate>,
    rows: Vec<Selected>,
}

impl PendingReviewPage {
    pub(crate) fn records(&self) -> impl Iterator<Item = (&StoredReviewDelegation, i64)> {
        self.rows
            .iter()
            .zip(&self.candidates)
            .map(|(row, candidate)| (&row.record, candidate.sort_at))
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
        pair: &PagePair,
        offset: u32,
        observed: i64,
    ) -> Result<Vec<Candidate>> {
        let (owner, reviewer) = (pair.owner, pair.reviewer);
        if !self
            .retained_participants()
            .is_some_and(|people| people.includes(owner, reviewer))
        {
            return Err(invalid());
        }
        // Filter both account incarnations before reading payloads, even for the lookahead.
        let mut query = sqlx::query(pair.query())
            .bind(owner.principal().principal_id.as_uuid())
            .bind(owner.account_id().as_uuid())
            .bind(reviewer.principal().principal_id.as_uuid())
            .bind(reviewer.account_id().as_uuid())
            .bind(observed)
            .bind(i64::from(REVIEW_PAGE_SIZE) + 1)
            .bind(i64::from(offset));
        if let ReviewPageView::Conversations { reads, messages } = pair.view {
            // Pin even for the lookahead and empty pages, on both candidate reads.
            self.lock_thread_table(tx, ThreadTable::Reads, reads, false)
                .await?;
            self.lock_messages(tx, messages, false).await?;
            query = query
                .bind(self.installation_id)
                .bind(i64::from(MAX_THREAD_MESSAGES) + 1);
        }
        let rows = query.fetch_all(&mut **tx).await?;
        if !rows.is_empty() && offset as usize + rows.len() > self.max_delegations as usize {
            return Err(invalid());
        }
        rows.into_iter()
            .map(|row| {
                let message_count = match pair.view {
                    ReviewPageView::Conversations { .. } => row.try_get("message_count")?,
                    _ => 0,
                };
                if message_count > i64::from(MAX_THREAD_MESSAGES) {
                    return Err(invalid());
                }
                Ok(Candidate {
                    id: ReviewDelegationId::try_from(row.try_get::<Uuid, _>("delegation_id")?)
                        .map_err(|_| invalid())?,
                    sort_at: row.try_get("sort_at")?,
                    revoked: row.try_get("revoked")?,
                    message_count,
                })
            })
            .collect()
    }

    async fn page_row(
        &self,
        tx: &mut Tx<'_>,
        pair: &PagePair,
        candidate: &Candidate,
    ) -> Result<Selected> {
        let selector = pair.selector(candidate.revoked)?;
        selector.validate(self)?;
        let row = self
            .read_filtered(tx, candidate.id, Some(selector))
            .await?
            .ok_or_else(invalid)?;
        // An owner selector can address the whole retained roster. Pin the selected
        // reviewer again after decoding the exact history under the metadata fence.
        if row.record.intent().owner() != pair.owner
            || row.record.intent().reviewer() != pair.reviewer
            || row.record.revoked_at().is_some() != candidate.revoked
        {
            return Err(invalid());
        }
        Ok(row)
    }

    pub(crate) async fn pending_review_page(
        &self,
        tx: &mut Tx<'_>,
        side: ReviewPageSide,
        actor: ReviewParticipantRef,
        offset: u32,
        reviewer_id: Option<PrincipalId>,
        view: ReviewPageView,
    ) -> Result<Option<PendingReviewPage>> {
        if offset >= MAX_REVIEW_DELEGATIONS || !offset.is_multiple_of(REVIEW_PAGE_SIZE) {
            return Err(ReviewDelegationStoreError::InvalidInput);
        }
        let Some(peer) = self.page_peer(side, actor, reviewer_id) else {
            return Ok(None);
        };
        let (owner, reviewer) = match side {
            ReviewPageSide::Inbox => (peer, actor),
            ReviewPageSide::Outbox => (actor, peer),
        };
        let pair = PagePair {
            owner,
            reviewer,
            side,
            view,
        };
        self.fence_metadata_read(tx).await?;
        let schema = self.check_schema(tx, false).await?;
        let observed = sqlx::query(
            "SELECT pg_catalog.floor(extract(epoch FROM pg_catalog.clock_timestamp()))::bigint AS observed",
        ).fetch_one(&mut **tx).await?.try_get("observed")?;
        let candidates = self.page_candidates(tx, &pair, offset, observed).await?;
        let mut rows = Vec::new();
        for candidate in candidates.iter().take(REVIEW_PAGE_SIZE as usize) {
            rows.push(self.page_row(tx, &pair, candidate).await?);
        }
        Ok(Some(PendingReviewPage {
            schema,
            peer,
            pair,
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
            .page_candidates(tx, &page.pair, page.offset, page.observed)
            .await?;
        if candidates != page.candidates {
            return Err(invalid());
        }
        for (row, candidate) in page.rows.iter().zip(&page.candidates) {
            let current = self.page_row(tx, &page.pair, candidate).await?;
            if current != *row || current.fingerprint()? != row.fingerprint()? {
                return Err(invalid());
            }
        }
        page.schema.verify(self, tx, false).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn participant(authority_id: AuthorityId) -> ReviewParticipantRef {
        ReviewParticipantRef::new(
            PrincipalRef {
                authority_id,
                principal_id: Uuid::new_v4().try_into().unwrap(),
            },
            Uuid::new_v4().try_into().unwrap(),
        )
    }

    #[test]
    fn only_sent_activity_can_select_revocation_metadata() {
        let owner = participant(Uuid::new_v4().try_into().unwrap());
        let reviewer = participant(owner.principal().authority_id);
        for side in [ReviewPageSide::Inbox, ReviewPageSide::Outbox] {
            for view in [
                ReviewPageView::Mailbox,
                ReviewPageView::Activity,
                ReviewPageView::Conversations {
                    reads: 1,
                    messages: ThreadMessageTables {
                        messages: 2,
                        receipts: 3,
                    },
                },
            ] {
                let pair = PagePair {
                    owner,
                    reviewer,
                    side,
                    view,
                };
                let active = pair.selector(false).unwrap();
                assert!(active.matches(owner, reviewer, records::revision(1).unwrap(), None));
                assert!(!active.matches(
                    owner,
                    reviewer,
                    records::revision(2).unwrap(),
                    Some(records::timestamp(120).unwrap())
                ));
                let revoked = pair.selector(true);
                if side == ReviewPageSide::Outbox && view == ReviewPageView::Activity {
                    assert!(matches!(revoked, Ok(ReadSelector::Owner(actor)) if actor == owner));
                } else {
                    assert!(matches!(
                        revoked,
                        Err(ReviewDelegationStoreError::InvalidRecord)
                    ));
                }
            }
        }
    }
}
