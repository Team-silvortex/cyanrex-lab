//! Bounded canonical intent plus complete immutable two-entry history, not provenance proof.
use super::*;
use sha2::{Digest, Sha256};

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct Change {
    pub(super) revision: RevisionNumber,
    pub(super) actor: ReviewParticipantRef,
    pub(super) recorded_at: UtcTimestamp,
    pub(super) intent: TaskReviewDelegationIntent,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct Selected {
    pub(super) record: StoredReviewDelegation,
    pub(super) changes: Vec<Change>,
}

pub(super) fn invalid() -> ReviewDelegationStoreError {
    ReviewDelegationStoreError::InvalidRecord
}

pub(super) fn revision(value: i64) -> Result<RevisionNumber> {
    let value = u64::try_from(value).map_err(|_| invalid())?;
    if !(1..=2).contains(&value) {
        return Err(invalid());
    }
    value.try_into().map_err(|_| invalid())
}

pub(super) fn timestamp(value: i64) -> Result<UtcTimestamp> {
    if !(0..=MAX_REVIEW_DELEGATION_UNIX_SECONDS as i64).contains(&value) {
        return Err(invalid());
    }
    UtcTimestamp::from_unix_parts(value, 0).ok_or_else(invalid)
}

pub(super) fn canonical(intent: &TaskReviewDelegationIntent) -> Result<Vec<u8>> {
    let raw = serde_json::to_vec(intent).map_err(|_| invalid())?;
    if raw.len() > MAX_REVIEW_DELEGATION_JSON_BYTES {
        return Err(invalid());
    }
    Ok(raw)
}

fn intent(raw: Option<Vec<u8>>) -> Result<TaskReviewDelegationIntent> {
    let raw = raw.ok_or_else(invalid)?;
    let intent = TaskReviewDelegationIntent::from_json(&raw).map_err(|_| invalid())?;
    if canonical(&intent)? != raw {
        return Err(invalid());
    }
    Ok(intent)
}

impl Selected {
    pub(super) fn fingerprint(&self) -> Result<[u8; 32]> {
        let mut hash = Sha256::new();
        hash.update(b"cyanrex.review-delegation.record.v1\0");
        hash.update(self.record.id.as_uuid().as_bytes());
        hash.update(u64::from(self.record.revision).to_be_bytes());
        hash.update(self.record.issued_at.unix_seconds().to_be_bytes());
        match self.record.revoked_at {
            Some(value) => {
                hash.update([1]);
                hash.update(value.unix_seconds().to_be_bytes());
            }
            None => hash.update([0]),
        }
        hash_intent(&mut hash, &self.record.intent)?;
        hash.update((self.changes.len() as u32).to_be_bytes());
        for change in &self.changes {
            hash.update(u64::from(change.revision).to_be_bytes());
            hash.update(change.actor.principal().authority_id.as_uuid().as_bytes());
            hash.update(change.actor.principal().principal_id.as_uuid().as_bytes());
            hash.update(change.actor.account_id().as_uuid().as_bytes());
            hash.update(change.recorded_at.unix_seconds().to_be_bytes());
            hash_intent(&mut hash, &change.intent)?;
        }
        Ok(hash.finalize().into())
    }
}

fn hash_intent(hash: &mut Sha256, intent: &TaskReviewDelegationIntent) -> Result<()> {
    let raw = canonical(intent)?;
    hash.update((raw.len() as u32).to_be_bytes());
    hash.update(raw);
    Ok(())
}

impl ReviewDelegationStore {
    fn decode_account(&self, principal: Uuid, account: Uuid) -> Result<ReviewParticipantRef> {
        Ok(ReviewParticipantRef::new(
            PrincipalRef {
                authority_id: self.scope.authority_id,
                principal_id: PrincipalId::try_from(principal).map_err(|_| invalid())?,
            },
            LegacyAccountId::try_from(account).map_err(|_| invalid())?,
        ))
    }

    pub(super) async fn read_selected(
        &self,
        tx: &mut Tx<'_>,
        id: ReviewDelegationId,
        owner: Option<ReviewParticipantRef>,
    ) -> Result<Option<Selected>> {
        // Exact owner principal AND incarnation filter before decoding any selected payload.
        let row = sqlx::query("SELECT delegation_id,owner_id,owner_account_id,reviewer_id,
            reviewer_account_id,task_id,task_revision,revision,not_before,expires_at,issued_at,revoked_at,
            CASE WHEN octet_length(intent_payload)<=$4 THEN intent_payload ELSE NULL END AS intent_payload
            FROM collaboration_review_delegations WHERE delegation_id=$1
            AND ($2::uuid IS NULL OR owner_id=$2) AND ($3::uuid IS NULL OR owner_account_id=$3)")
            .bind(id.as_uuid()).bind(owner.map(|owner| owner.principal().principal_id.as_uuid()))
            .bind(owner.map(|owner| owner.account_id().as_uuid()))
            .bind(MAX_REVIEW_DELEGATION_JSON_BYTES as i32).fetch_optional(&mut **tx).await?;
        let Some(row) = row else {
            return Ok(None);
        };
        let selected_id = ReviewDelegationId::try_from(row.try_get::<Uuid, _>("delegation_id")?)
            .map_err(|_| invalid())?;
        let selected_owner =
            self.decode_account(row.try_get("owner_id")?, row.try_get("owner_account_id")?)?;
        let reviewer = self.decode_account(
            row.try_get("reviewer_id")?,
            row.try_get("reviewer_account_id")?,
        )?;
        let selected_revision = revision(row.try_get("revision")?)?;
        let issued_at = timestamp(row.try_get("issued_at")?)?;
        let revoked_at = row
            .try_get::<Option<i64>, _>("revoked_at")?
            .map(timestamp)
            .transpose()?;
        let selected_intent = intent(row.try_get("intent_payload")?)?;
        let task_revision =
            u64::try_from(row.try_get::<i64, _>("task_revision")?).map_err(|_| invalid())?;
        if selected_id != id
            || selected_intent.task().workspace != self.scope
            || selected_intent.owner() != selected_owner
            || selected_intent.reviewer() != reviewer
            || selected_intent.task().task_id.as_uuid() != row.try_get::<Uuid, _>("task_id")?
            || u64::from(selected_intent.task_revision()) != task_revision
            || selected_intent.validity().not_before() as i64
                != row.try_get::<i64, _>("not_before")?
            || selected_intent.validity().expires_at() as i64
                != row.try_get::<i64, _>("expires_at")?
            || (u64::from(selected_revision) == 1) != revoked_at.is_none()
            || owner.is_some_and(|owner| owner != selected_owner)
        {
            return Err(invalid());
        }
        let rows = sqlx::query("SELECT delegation_id,revision,actor_id,actor_account_id,recorded_at,
            CASE WHEN octet_length(intent_payload)<=$2 THEN intent_payload ELSE NULL END AS intent_payload
            FROM collaboration_review_delegation_changes WHERE delegation_id=$1 ORDER BY revision LIMIT 3")
            .bind(id.as_uuid()).bind(MAX_REVIEW_DELEGATION_JSON_BYTES as i32).fetch_all(&mut **tx).await?;
        if rows.len() != u64::from(selected_revision) as usize {
            return Err(invalid());
        }
        let mut changes = Vec::with_capacity(rows.len());
        for (position, row) in rows.into_iter().enumerate() {
            let history_id = ReviewDelegationId::try_from(row.try_get::<Uuid, _>("delegation_id")?)
                .map_err(|_| invalid())?;
            let history_revision = revision(row.try_get("revision")?)?;
            let actor =
                self.decode_account(row.try_get("actor_id")?, row.try_get("actor_account_id")?)?;
            let recorded_at = timestamp(row.try_get("recorded_at")?)?;
            let history_intent = intent(row.try_get("intent_payload")?)?;
            let expected_time = if position == 0 {
                Some(issued_at)
            } else {
                revoked_at
            };
            if history_id != id
                || u64::from(history_revision) != position as u64 + 1
                || actor != selected_owner
                || history_intent != selected_intent
                || Some(recorded_at) != expected_time
            {
                return Err(invalid());
            }
            changes.push(Change {
                revision: history_revision,
                actor,
                recorded_at,
                intent: history_intent,
            });
        }
        Ok(Some(Selected {
            record: StoredReviewDelegation {
                id,
                revision: selected_revision,
                intent: selected_intent,
                issued_at,
                revoked_at,
            },
            changes,
        }))
    }

    pub(super) async fn database_now(&self, tx: &mut Tx<'_>) -> Result<UtcTimestamp> {
        // Guard the fresh whole UTC Unix second before bigint casting, not after overflow.
        let row = sqlx::query(
            "SELECT CASE WHEN now BETWEEN 0 AND 253402300799
            THEN now::bigint ELSE NULL END AS now
            FROM (SELECT floor(extract(epoch FROM pg_catalog.clock_timestamp())) AS now) observed",
        )
        .fetch_one(&mut **tx)
        .await?;
        timestamp(row.try_get::<Option<i64>, _>("now")?.ok_or_else(invalid)?)
    }

    pub(super) async fn insert_change(
        &self,
        tx: &mut Tx<'_>,
        id: ReviewDelegationId,
        change: &Change,
    ) -> Result<()> {
        confirmed_one(
            sqlx::query(
                "INSERT INTO collaboration_review_delegation_changes
            (delegation_id,revision,actor_id,actor_account_id,recorded_at,intent_payload)
            VALUES($1,$2,$3,$4,$5,$6)",
            )
            .bind(id.as_uuid())
            .bind(u64::from(change.revision) as i64)
            .bind(change.actor.principal().principal_id.as_uuid())
            .bind(change.actor.account_id().as_uuid())
            .bind(change.recorded_at.unix_seconds())
            .bind(canonical(&change.intent)?)
            .execute(&mut **tx)
            .await?
            .rows_affected(),
        )
    }
}
