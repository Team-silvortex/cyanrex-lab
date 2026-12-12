//! Complete bounded inventory including orphan history coordinates; retain fingerprints only.
use super::*;
use records::{revision, Selected};

#[derive(PartialEq, Eq)]
pub(super) struct Ledger {
    entries: Vec<(ReviewDelegationId, [u8; 32])>,
    changes: Vec<(ReviewDelegationId, u64)>,
    #[cfg(unix)]
    pub(super) reviews: std::collections::BTreeMap<ReviewDelegationId, opinion::ReviewStamp>,
    #[cfg(unix)]
    pub(super) acceptances: std::collections::BTreeMap<(TaskId, u64), acceptance::AcceptanceStamp>,
}

impl Ledger {
    pub(super) fn len(&self) -> usize {
        self.entries.len()
    }
    pub(super) fn contains(&self, id: ReviewDelegationId) -> bool {
        self.entries
            .binary_search_by_key(&id, |entry| entry.0)
            .is_ok()
    }
    pub(super) fn add(&mut self, selected: &Selected) -> Result<()> {
        let id = selected.record.id;
        let Err(position) = self.entries.binary_search_by_key(&id, |entry| entry.0) else {
            return Err(ReviewDelegationStoreError::InvalidRecord);
        };
        self.entries.insert(position, (id, selected.fingerprint()?));
        self.changes.extend(
            selected
                .changes
                .iter()
                .map(|change| (id, u64::from(change.revision))),
        );
        self.changes.sort_unstable();
        Ok(())
    }
    pub(super) fn replace(&mut self, selected: &Selected) -> Result<()> {
        let id = selected.record.id;
        let position = self
            .entries
            .binary_search_by_key(&id, |entry| entry.0)
            .map_err(|_| ReviewDelegationStoreError::InvalidRecord)?;
        self.entries[position].1 = selected.fingerprint()?;
        self.changes.retain(|entry| entry.0 != id);
        self.changes.extend(
            selected
                .changes
                .iter()
                .map(|change| (id, u64::from(change.revision))),
        );
        self.changes.sort_unstable();
        Ok(())
    }
}

impl ReviewDelegationStore {
    pub(super) async fn ledger(&self, tx: &mut Tx<'_>) -> Result<Ledger> {
        let heads = sqlx::query("SELECT delegation_id FROM collaboration_review_delegations ORDER BY delegation_id LIMIT $1")
            .bind(i64::from(self.max_delegations) + 1).fetch_all(&mut **tx).await?;
        if heads.len() > self.max_delegations as usize {
            return Err(ReviewDelegationStoreError::InvalidRecord);
        }
        let mut ledger = Ledger {
            entries: Vec::with_capacity(heads.len()),
            changes: Vec::new(),
            #[cfg(unix)]
            reviews: Default::default(),
            #[cfg(unix)]
            acceptances: Default::default(),
        };
        let mut previous = None;
        for head in heads {
            let id = ReviewDelegationId::try_from(head.try_get::<Uuid, _>("delegation_id")?)
                .map_err(|_| ReviewDelegationStoreError::InvalidRecord)?;
            if previous.is_some_and(|previous| id <= previous) {
                return Err(ReviewDelegationStoreError::InvalidRecord);
            }
            previous = Some(id);
            let selected = self
                .read_selected(tx, id, None)
                .await?
                .ok_or(ReviewDelegationStoreError::InvalidRecord)?;
            ledger.add(&selected)?;
        }
        let changes = sqlx::query("SELECT delegation_id,revision FROM collaboration_review_delegation_changes ORDER BY delegation_id,revision LIMIT $1")
            .bind(i64::from(self.max_delegations) * 2 + 1).fetch_all(&mut **tx).await?;
        if changes.len() > self.max_delegations as usize * 2 {
            return Err(ReviewDelegationStoreError::InvalidRecord);
        }
        let mut coordinates = Vec::with_capacity(changes.len());
        for change in changes {
            let id = ReviewDelegationId::try_from(change.try_get::<Uuid, _>("delegation_id")?)
                .map_err(|_| ReviewDelegationStoreError::InvalidRecord)?;
            coordinates.push((id, u64::from(revision(change.try_get("revision")?)?)));
        }
        if coordinates != ledger.changes {
            return Err(ReviewDelegationStoreError::InvalidRecord);
        }
        #[cfg(unix)]
        if self.session_binding.is_some() {
            ledger.read_review_stamps(tx, self.max_delegations).await?;
            ledger.read_acceptances(tx, self.max_delegations).await?;
        }
        Ok(ledger)
    }
}
