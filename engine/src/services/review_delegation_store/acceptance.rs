//! Immutable owner decisions in the original Session ledger. No Task status transition.
use super::{ledger::Ledger, records::invalid, *};
use sha2::{Digest, Sha256};
use sqlx_postgres::PgRow;

type TaskVersion = (TaskId, u64);

/// Private comparison material. The original transaction must still check both accounts,
/// the opinion, the work, the ledger and the time window before returning anything.
pub(crate) struct AcceptanceBasis {
    key: TaskVersion,
    delegation: ReviewDelegationId,
    review: ReviewId,
    reviewed_at: UtcTimestamp,
    window: ReviewDelegationValidity,
    digest: [u8; 32],
}

pub(crate) enum AcceptanceState {
    Vacant,
    OtherOpinion,
    Recorded(UtcTimestamp),
}

impl AcceptanceBasis {
    pub(super) fn binding(&self, at: UtcTimestamp) -> Result<[u8; 32]> {
        let seconds = at.unix_seconds();
        if at < self.reviewed_at
            || !u64::try_from(seconds).is_ok_and(|value| self.window.contains(value))
        {
            return Err(invalid());
        }
        let mut hash = Sha256::new();
        hash.update(b"cyanrex.task-acceptance.v1\0");
        hash.update(self.digest);
        hash.update(seconds.to_be_bytes());
        Ok(hash.finalize().into())
    }
}

#[derive(PartialEq, Eq)]
pub(super) struct AcceptanceStamp {
    delegation: ReviewDelegationId,
    review: ReviewId,
    at: UtcTimestamp,
    binding: [u8; 32],
}

const ROWS: &str = "SELECT task_id,task_revision,delegation_id,review_id,accepted_at,
    CASE WHEN octet_length(binding)=32 THEN binding END AS binding
    FROM collaboration_task_acceptances";

fn decode(row: PgRow) -> Result<(TaskVersion, AcceptanceStamp)> {
    let task = TaskId::try_from(row.try_get::<Uuid, _>("task_id")?).map_err(|_| invalid())?;
    let revision = u64::try_from(row.try_get::<i64, _>("task_revision")?).map_err(|_| invalid())?;
    RevisionNumber::try_from(revision).map_err(|_| invalid())?;
    let stamp = AcceptanceStamp {
        delegation: row
            .try_get::<Uuid, _>("delegation_id")?
            .try_into()
            .map_err(|_| invalid())?,
        review: row
            .try_get::<Uuid, _>("review_id")?
            .try_into()
            .map_err(|_| invalid())?,
        at: records::timestamp(row.try_get("accepted_at")?)?,
        binding: row
            .try_get::<Option<Vec<u8>>, _>("binding")?
            .ok_or_else(invalid)?
            .try_into()
            .map_err(|_| invalid())?,
    };
    Ok(((task, revision), stamp))
}

impl Ledger {
    /// Compare the entire bounded set across every ledger mutation, including after revocation.
    pub(super) async fn read_acceptances(&mut self, tx: &mut Tx<'_>, max: u32) -> Result<()> {
        let rows = sqlx::query(&format!("{ROWS} ORDER BY task_id,task_revision LIMIT $1"))
            .bind(i64::from(max) + 1)
            .fetch_all(&mut **tx)
            .await?;
        for row in rows {
            let (key, stamp) = decode(row)?;
            if !self
                .reviews
                .get(&stamp.delegation)
                .is_some_and(|s| s.has_review(stamp.review))
                || self.acceptances.insert(key, stamp).is_some()
            {
                return Err(invalid());
            }
        }
        Ok(())
    }
}

impl ReviewDelegationStore {
    /// Only checked records from the current transaction are eligible. A private Review or
    /// an approval of another version must never be substituted for the invited judgment.
    pub(crate) fn acceptance_basis(
        &self,
        grant: &StoredReviewDelegation,
        task: &TaskSnapshot,
        manifest: Option<&TaskContentManifest>,
        review: &ReviewRecord,
    ) -> Result<Option<AcceptanceBasis>> {
        if self.session_binding.is_none() {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
        let intent = grant.intent();
        if grant.revoked_at.is_some()
            || u64::from(grant.revision) != 1
            || task.status == TaskStatus::Cancelled
            || !intent.describes_task_snapshot(task)
            || task.reference.workspace != self.scope
            || review.reference.workspace != self.scope
            || u64::from(review.reference.revision) != 1
            || review.reviewer != intent.reviewer().principal()
            || review.reviewer == task.owner
            || review.targets != intent.targets()
            || !review.evidence.is_empty()
            || review.supersedes.is_some()
            || review.created_at < grant.issued_at
            || !u64::try_from(review.created_at.unix_seconds())
                .is_ok_and(|s| intent.validity().contains(s))
            || !matches!(&review.judgment, ReviewJudgment::Human {
                verdict: HumanReviewVerdict::Approved, policy, ..
            } if policy == intent.policy())
        {
            return Ok(None);
        }
        // Bind the installation and both account incarnations through the original issuance.
        // The canonical snapshots include the ordered Artifact pins, never the Artifact bodies.
        let mut hash = Sha256::new();
        hash.update(b"cyanrex.task-acceptance.basis.v1\0");
        hash.update(self.encode_intent(grant.id, intent, grant.issued_at)?);
        hash.update(u64::from(grant.revision).to_be_bytes());
        hash.update(serde_json::to_vec(&(task, manifest, review)).map_err(|_| invalid())?);
        Ok(Some(AcceptanceBasis {
            key: (task.reference.task_id, task.revision.into()),
            delegation: grant.id,
            review: review.reference.review_id,
            reviewed_at: review.created_at,
            window: intent.validity(),
            digest: hash.finalize().into(),
        }))
    }

    /// A different decision for this Task revision cannot be returned under this invitation.
    pub(crate) async fn acceptance_state(
        &self,
        tx: &mut Tx<'_>,
        basis: &AcceptanceBasis,
    ) -> Result<AcceptanceState> {
        let rows = sqlx::query(&format!(
            "{ROWS} WHERE (task_id=$1 AND task_revision=$2)
            OR delegation_id=$3 OR review_id=$4 LIMIT 2"
        ))
        .bind(basis.key.0.as_uuid())
        .bind(basis.key.1 as i64)
        .bind(basis.delegation.as_uuid())
        .bind(basis.review.as_uuid())
        .fetch_all(&mut **tx)
        .await?;
        let mut rows = rows.into_iter();
        let Some(row) = rows.next() else {
            return Ok(AcceptanceState::Vacant);
        };
        let (key, stamp) = decode(row)?;
        if rows.next().is_some() || key != basis.key {
            return Err(invalid());
        }
        if stamp.delegation != basis.delegation && stamp.review != basis.review {
            return Ok(AcceptanceState::OtherOpinion);
        }
        if stamp.delegation != basis.delegation
            || stamp.review != basis.review
            || stamp.binding != basis.binding(stamp.at)?
        {
            return Err(invalid());
        }
        Ok(AcceptanceState::Recorded(stamp.at))
    }

    /// Writer fence already held. The caller must flush deferred work, verify this delta
    /// and the original opinion and confirm the Source transaction.
    pub(crate) async fn insert_acceptance(
        &self,
        tx: &mut Tx<'_>,
        grant: &StoredReviewDelegation,
        basis: &AcceptanceBasis,
    ) -> Result<(UtcTimestamp, PendingReviewDelegationMutation)> {
        let schema = self.check_schema(tx, true).await?;
        let selected = self
            .read_selected(tx, grant.id, None)
            .await?
            .ok_or_else(invalid)?;
        if selected.record != *grant || basis.delegation != grant.id {
            return Err(invalid());
        }
        let mut ledger = self.ledger(tx).await?;
        if !ledger
            .reviews
            .get(&grant.id)
            .is_some_and(|stamp| stamp.has_review(basis.review))
        {
            return Err(invalid());
        }
        let at = self.database_now(tx).await?;
        let binding = basis.binding(at)?;
        let stamp = AcceptanceStamp {
            delegation: grant.id,
            review: basis.review,
            at,
            binding,
        };
        if ledger.acceptances.insert(basis.key, stamp).is_some() {
            return Err(invalid());
        }
        confirmed_one(sqlx::query("INSERT INTO collaboration_task_acceptances
            (task_id,task_revision,delegation_id,review_id,accepted_at,binding) VALUES($1,$2,$3,$4,$5,$6)")
            .bind(basis.key.0.as_uuid()).bind(basis.key.1 as i64).bind(grant.id.as_uuid())
            .bind(basis.review.as_uuid()).bind(at.unix_seconds()).bind(binding.as_slice())
            .execute(&mut **tx).await?.rows_affected())?;
        let pending = PendingReviewDelegationMutation::for_review_action(schema, selected, ledger)?;
        Ok((at, pending))
    }
}
