//! The host freezes participant incarnations before any Session request. This filter
//! narrows access, while installation, whole-ledger verification and quota remain shared.
use super::*;

impl ReviewDelegationStore {
    pub(crate) fn for_participants(
        self,
        owner: ReviewParticipantRef,
        reviewer: ReviewParticipantRef,
    ) -> Option<Self> {
        self.bind_participants(owner, &[reviewer], false)
    }

    pub(crate) fn for_reviewers(
        self,
        owner: ReviewParticipantRef,
        reviewers: &[ReviewParticipantRef],
    ) -> Option<Self> {
        self.bind_participants(owner, reviewers, true)
    }

    fn bind_participants(
        mut self,
        owner: ReviewParticipantRef,
        reviewers: &[ReviewParticipantRef],
        roster: bool,
    ) -> Option<Self> {
        self.session_binding?;
        self.check_owner(owner).ok()?;
        if !(1..=MAX_REVIEWERS).contains(&reviewers.len()) {
            return None;
        }
        for (index, &reviewer) in reviewers.iter().enumerate() {
            self.check_owner(reviewer).ok()?;
            if std::iter::once(&owner)
                .chain(&reviewers[..index])
                .any(|other| {
                    other.principal() == reviewer.principal()
                        || other.account_id() == reviewer.account_id()
                })
            {
                return None;
            }
        }
        let bound = Participants {
            owner,
            reviewers: reviewers.into(),
            roster,
        };
        if self
            .participants
            .as_ref()
            .is_some_and(|existing| *existing != bound)
        {
            return None;
        }
        self.participants = Some(bound);
        Some(self)
    }

    pub(super) fn retained_participants(&self) -> Option<&Participants> {
        self.session_binding?;
        self.pins?;
        self.participants.as_ref()
    }

    /// Caller checks current membership and holds the original Session transaction.
    pub(crate) fn reviewers_for(
        &self,
        owner: ReviewParticipantRef,
    ) -> Option<&[ReviewParticipantRef]> {
        let people = self.retained_participants()?;
        (people.roster && people.owner == owner).then_some(people.reviewers.as_ref())
    }

    pub(crate) async fn verify_review_roster(&self, tx: &mut Tx<'_>) -> Result<()> {
        if !self
            .retained_participants()
            .is_some_and(|people| people.roster)
        {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
        self.fence_metadata_read(tx).await?;
        self.check_schema(tx, false).await?;
        Ok(())
    }
}
