//! One owner invitation and at most one immutable human opinion per exact delegation.
//! No detached commands. The Source holds the original ledger fence and confirms the transaction.
use super::{ledger::Ledger, records::invalid, *};
use crate::services::review_store::HumanReviewEdit;
use sha2::{Digest, Sha256};

pub(crate) enum ReviewInvitation {
    Open,
    Submitted(Box<ReviewRecord>),
}

pub(super) struct Opinion {
    pub(super) id: ReviewId,
    pub(super) recorded_at: UtcTimestamp,
    pub(super) verdict: HumanReviewVerdict,
    pub(super) comment: String,
}

fn code(verdict: HumanReviewVerdict) -> i32 {
    match verdict {
        HumanReviewVerdict::Approved => 1,
        HumanReviewVerdict::ChangesRequested => 2,
        HumanReviewVerdict::Commented => 3,
    }
}

impl Opinion {
    fn into_record(self, grant: &StoredReviewDelegation) -> Result<ReviewRecord> {
        let intent = grant.intent();
        Ok(ReviewRecord {
            schema_version: CoreSchemaVersion,
            reference: ReviewRef {
                workspace: intent.task().workspace,
                review_id: self.id,
                revision: records::revision(1)?,
            },
            reviewer: intent.reviewer().principal(),
            targets: intent.targets().to_vec(),
            evidence: Vec::new(),
            judgment: ReviewJudgment::Human {
                policy: intent.policy().clone(),
                verdict: self.verdict,
                comment: self.comment,
            },
            supersedes: None,
            created_at: self.recorded_at,
        })
    }
}

// Whole-ledger comparisons must catch unrelated edits even when a faulty trigger leaves
// the stored binding untouched. No other participant's comment is fetched for that check.
#[derive(PartialEq, Eq)]
pub(super) struct ReviewStamp {
    binding: Vec<u8>,
    id: Option<Uuid>,
    seconds: Option<i64>,
    verdict: Option<i32>,
    digest: Option<Vec<u8>>,
}

impl ReviewStamp {
    pub(super) fn has_review(&self, id: ReviewId) -> bool {
        self.id == Some(id.as_uuid())
    }

    pub(super) fn expected(binding: [u8; 32], opinion: Option<&Opinion>) -> Self {
        Self {
            binding: binding.to_vec(),
            id: opinion.map(|item| item.id.as_uuid()),
            seconds: opinion.map(|item| item.recorded_at.unix_seconds()),
            verdict: opinion.map(|item| code(item.verdict)),
            digest: opinion.map(|item| Sha256::digest(item.comment.as_bytes()).to_vec()),
        }
    }
}

impl Ledger {
    pub(super) async fn read_review_stamps(&mut self, tx: &mut Tx<'_>, max: u32) -> Result<()> {
        let rows = sqlx::query(
            "SELECT delegation_id, CASE WHEN octet_length(binding)=32 THEN binding END AS binding,
             review_id, recorded_at, verdict, pg_catalog.sha256(comment) AS digest
             FROM collaboration_delegated_reviews ORDER BY delegation_id LIMIT $1",
        )
        .bind(i64::from(max) + 1)
        .fetch_all(&mut **tx)
        .await?;
        for row in rows {
            let id = ReviewDelegationId::try_from(row.try_get::<Uuid, _>("delegation_id")?)
                .map_err(|_| invalid())?;
            let stamp = ReviewStamp {
                binding: row.try_get("binding")?,
                id: row.try_get("review_id")?,
                seconds: row.try_get("recorded_at")?,
                verdict: row.try_get("verdict")?,
                digest: row.try_get("digest")?,
            };
            if !self.contains(id) || self.reviews.insert(id, stamp).is_some() {
                return Err(invalid());
            }
        }
        Ok(())
    }
}

impl ReviewDelegationStore {
    /// Fix the full invitation contents at issuance, before the reviewer can see the work.
    /// This also catches inconsistent storage that changes the manifest under the same pins.
    pub(crate) fn review_snapshot(
        &self,
        task: &TaskSnapshot,
        manifest: Option<&TaskContentManifest>,
    ) -> Result<[u8; 32]> {
        if task.reference.workspace != self.scope {
            return Err(invalid());
        }
        let mut hash = Sha256::new();
        hash.update(b"cyanrex.review-snapshot.v1\0");
        hash.update(serde_json::to_vec(&(task, manifest)).map_err(|_| invalid())?);
        Ok(hash.finalize().into())
    }

    /// Bind both states to the exact installation, account pair, Task, policy and issuance.
    /// This detects accidental copies or drift. It is not a signature by the reviewer.
    pub(super) fn review_binding(
        &self,
        grant: &StoredReviewDelegation,
        snapshot: &[u8; 32],
        opinion: Option<&Opinion>,
    ) -> Result<[u8; 32]> {
        if self.session_binding.is_none() {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
        if u64::from(grant.revision) != 1 || grant.revoked_at.is_some() {
            return Err(invalid());
        }
        let mut hash = Sha256::new();
        hash.update(b"cyanrex.delegated-review.v1\0");
        hash.update(snapshot);
        hash.update(self.encode_intent(grant.id, &grant.intent, grant.issued_at)?);
        if let Some(item) = opinion {
            let seconds = item.recorded_at.unix_seconds();
            if item.recorded_at < grant.issued_at
                || !u64::try_from(seconds).is_ok_and(|s| grant.intent.validity().contains(s))
            {
                return Err(invalid());
            }
            hash.update([1]);
            hash.update(item.id.as_uuid().as_bytes());
            hash.update(seconds.to_be_bytes());
            hash.update(code(item.verdict).to_be_bytes());
            hash.update(item.comment.as_bytes());
        } else {
            hash.update([0]);
        }
        Ok(hash.finalize().into())
    }

    /// Check for the separate permission before opening work. Do not load a comment here.
    pub(crate) async fn has_review_invitation(
        &self,
        tx: &mut Tx<'_>,
        grant: &StoredReviewDelegation,
    ) -> Result<bool> {
        if self.session_binding.is_none() {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
        Ok(sqlx::query(
            "SELECT EXISTS(SELECT 1 FROM collaboration_delegated_reviews
            WHERE delegation_id=$1) AS invited",
        )
        .bind(grant.id.as_uuid())
        .fetch_one(&mut **tx)
        .await?
        .try_get("invited")?)
    }

    /// Only after actor-filtered selection under the original schema and ledger locks.
    pub(crate) async fn review_invitation(
        &self,
        tx: &mut Tx<'_>,
        grant: &StoredReviewDelegation,
        snapshot: &[u8; 32],
    ) -> Result<Option<ReviewInvitation>> {
        let open = self.review_binding(grant, snapshot, None)?;
        let Some(row) = sqlx::query(
            "SELECT CASE WHEN octet_length(binding)=32 THEN binding END AS binding,
             review_id, recorded_at, verdict, comment IS NULL AS absent,
             CASE WHEN octet_length(comment)<=8192 THEN comment END AS comment
             FROM collaboration_delegated_reviews WHERE delegation_id=$1",
        )
        .bind(grant.id.as_uuid())
        .fetch_optional(&mut **tx)
        .await?
        else {
            return Ok(None);
        };
        let binding = row
            .try_get::<Option<Vec<u8>>, _>("binding")?
            .ok_or_else(invalid)?;
        let recorded_at: Option<i64> = row.try_get("recorded_at")?;
        let verdict: Option<i32> = row.try_get("verdict")?;
        let Some(id) = row.try_get::<Option<Uuid>, _>("review_id")? else {
            if binding != open
                || recorded_at.is_some()
                || verdict.is_some()
                || !row.try_get::<bool, _>("absent")?
            {
                return Err(invalid());
            }
            return Ok(Some(ReviewInvitation::Open));
        };
        let verdict = match verdict {
            Some(1) => HumanReviewVerdict::Approved,
            Some(2) => HumanReviewVerdict::ChangesRequested,
            Some(3) => HumanReviewVerdict::Commented,
            _ => return Err(invalid()),
        };
        let bytes = row
            .try_get::<Option<Vec<u8>>, _>("comment")?
            .ok_or_else(invalid)?;
        let comment = String::from_utf8(bytes).map_err(|_| invalid())?;
        let (verdict, comment) = HumanReviewEdit::new(verdict, comment)
            .map_err(|_| invalid())?
            .into_parts();
        let item = Opinion {
            id: id.try_into().map_err(|_| invalid())?,
            recorded_at: records::timestamp(recorded_at.ok_or_else(invalid)?)?,
            verdict,
            comment,
        };
        if self.review_binding(grant, snapshot, Some(&item))? != binding.as_slice() {
            return Err(invalid());
        }
        Ok(Some(ReviewInvitation::Submitted(Box::new(
            item.into_record(grant)?,
        ))))
    }
}

impl ReviewDelegationStore {
    /// The initial writer fence is already held. Capture every row before changing one slot.
    pub(crate) async fn submit_opinion(
        &self,
        tx: &mut Tx<'_>,
        grant: &StoredReviewDelegation,
        snapshot: &[u8; 32],
        edit: HumanReviewEdit,
    ) -> Result<(ReviewRecord, PendingReviewDelegationMutation)> {
        let open = self.review_binding(grant, snapshot, None)?;
        let schema = self.check_schema(tx, true).await?;
        let selected = self
            .read_selected(tx, grant.id, None)
            .await?
            .ok_or_else(invalid)?;
        if selected.record != *grant {
            return Err(invalid());
        }
        let mut ledger = self.ledger(tx).await?;
        if ledger.reviews.get(&grant.id) != Some(&ReviewStamp::expected(open, None)) {
            return Err(invalid());
        }
        let (verdict, comment) = edit.into_parts();
        let opinion = Opinion {
            id: Uuid::new_v4().try_into().map_err(|_| invalid())?,
            recorded_at: self.database_now(tx).await?,
            verdict,
            comment,
        };
        let binding = self.review_binding(grant, snapshot, Some(&opinion))?;
        ledger
            .reviews
            .insert(grant.id, ReviewStamp::expected(binding, Some(&opinion)));
        confirmed_one(
            sqlx::query(
                "UPDATE collaboration_delegated_reviews
                SET binding=$3, review_id=$4, recorded_at=$5, verdict=$6, comment=$7
                WHERE delegation_id=$1 AND binding=$2 AND review_id IS NULL
                AND recorded_at IS NULL AND verdict IS NULL AND comment IS NULL",
            )
            .bind(grant.id.as_uuid())
            .bind(open.as_slice())
            .bind(binding.as_slice())
            .bind(opinion.id.as_uuid())
            .bind(opinion.recorded_at.unix_seconds())
            .bind(code(opinion.verdict))
            .bind(opinion.comment.as_bytes())
            .execute(&mut **tx)
            .await?
            .rows_affected(),
        )?;
        let pending = PendingReviewDelegationMutation::for_review_action(schema, selected, ledger)?;
        Ok((opinion.into_record(grant)?, pending))
    }
}
