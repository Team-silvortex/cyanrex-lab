//! Personal read markers for the existing immutable review events. Each participant
//! receives at most one event per grant (the share or the submitted opinion).
//! Row presence acknowledges that event only. No content or Session token is copied.
use super::{thread_tables::ThreadTable, *};
use ReviewDelegationStoreError::{InvalidInput, UnsupportedSchema};

pub(super) fn key(
    installation: Uuid,
    record: &StoredReviewDelegation,
    actor: ReviewParticipantRef,
) -> Result<[Uuid; 4]> {
    let intent = record.intent();
    if u64::from(record.revision()) != 1
        || record.revoked_at().is_some()
        || (actor != intent.owner() && actor != intent.reviewer())
    {
        return Err(InvalidInput);
    }
    Ok([
        installation,
        record.id().as_uuid(),
        actor.principal().principal_id.as_uuid(),
        actor.account_id().as_uuid(),
    ])
}

impl ReviewDelegationStore {
    /// The caller verifies the grant, work and current Session on this transaction.
    pub(crate) async fn thread_seen(
        &self,
        tx: &mut Tx<'_>,
        table_oid: u32,
        record: &StoredReviewDelegation,
        actor: ReviewParticipantRef,
    ) -> Result<bool> {
        self.retained_participants().ok_or(UnsupportedSchema)?;
        self.check_intent(record.intent())?;
        let [installation, id, principal, account] = key(self.installation_id, record, actor)?;
        self.lock_thread_table(tx, ThreadTable::Reads, table_oid, false)
            .await?;
        let seen = sqlx::query(
            "SELECT 1 FROM ONLY collaboration_review_thread_reads
             WHERE installation_id=$1 AND delegation_id=$2 AND actor_id=$3 AND actor_account_id=$4",
        )
        .bind(installation)
        .bind(id)
        .bind(principal)
        .bind(account)
        .fetch_optional(&mut **tx)
        .await?;
        Ok(seen.is_some())
    }

    /// Caller holds the Session writer fence and checks an incoming event exists.
    /// A repeated acknowledgement leaves the original marker untouched.
    pub(crate) async fn mark_thread_seen(
        &self,
        tx: &mut Tx<'_>,
        table_oid: u32,
        record: &StoredReviewDelegation,
        actor: ReviewParticipantRef,
    ) -> Result<()> {
        self.retained_participants().ok_or(UnsupportedSchema)?;
        self.check_intent(record.intent())?;
        let [installation, id, principal, account] = key(self.installation_id, record, actor)?;
        self.lock_thread_table(tx, ThreadTable::Reads, table_oid, true)
            .await?;
        sqlx::query(
            "INSERT INTO collaboration_review_thread_reads
             (installation_id,delegation_id,actor_id,actor_account_id) VALUES ($1,$2,$3,$4)
             ON CONFLICT (installation_id,delegation_id,actor_id,actor_account_id) DO NOTHING",
        )
        .bind(installation)
        .bind(id)
        .bind(principal)
        .bind(account)
        .execute(&mut **tx)
        .await?;
        if !self.thread_seen(tx, table_oid, record, actor).await? {
            return Err(records::invalid());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seen_keys_belong_to_one_active_share_and_exact_account() {
        let scope = WorkspaceRef {
            authority_id: Uuid::new_v4().try_into().unwrap(),
            workspace_id: Uuid::new_v4().try_into().unwrap(),
        };
        let participant = || {
            ReviewParticipantRef::new(
                PrincipalRef {
                    authority_id: scope.authority_id,
                    principal_id: Uuid::new_v4().try_into().unwrap(),
                },
                Uuid::new_v4().try_into().unwrap(),
            )
        };
        let (owner, reviewer) = (participant(), participant());
        let mut share = StoredReviewDelegation {
            id: Uuid::new_v4().try_into().unwrap(),
            revision: 1.try_into().unwrap(),
            intent: TaskReviewDelegationIntent::new(
                TaskRef {
                    workspace: scope,
                    task_id: Uuid::new_v4().try_into().unwrap(),
                },
                1.try_into().unwrap(),
                owner,
                reviewer,
                vec![],
                VersionedName {
                    name: "test.review".parse().unwrap(),
                    version: 1.try_into().unwrap(),
                },
                ReviewDelegationValidity::new(100, 200).unwrap(),
            )
            .unwrap(),
            issued_at: records::timestamp(101).unwrap(),
            revoked_at: None,
        };
        let installation = Uuid::new_v4();
        for actor in [owner, reviewer] {
            assert_eq!(
                key(installation, &share, actor).unwrap(),
                [
                    installation,
                    share.id().as_uuid(),
                    actor.principal().principal_id.as_uuid(),
                    actor.account_id().as_uuid(),
                ]
            );
            for stranger in [
                participant(),
                ReviewParticipantRef::new(actor.principal(), participant().account_id()),
                ReviewParticipantRef::new(participant().principal(), actor.account_id()),
            ] {
                assert!(key(installation, &share, stranger).is_err());
            }
        }
        share.revoked_at = Some(records::timestamp(102).unwrap());
        assert!(key(installation, &share, reviewer).is_err());
        assert!(key(installation, &share, owner).is_err());
    }
}
