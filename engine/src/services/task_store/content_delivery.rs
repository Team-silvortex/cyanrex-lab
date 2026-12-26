//! Read-only evidence of an exact one-item append. Never return historical content or
//! infer a successful save from a matching title, a blob on disk or a later Task head.
use super::*;
use sha2::{Digest, Sha256};

#[derive(serde::Serialize)]
pub(crate) struct TaskDeliveryReceipt {
    schema_version: CoreSchemaVersion,
    reference: TaskRef,
    owner: PrincipalRef,
    revision: RevisionNumber,
    // A different, valid edit consumed this revision when this is null.
    fingerprint: Option<String>,
}

// Ordered UTF-8 JSON tuple shared with the host's delivery contract. The two immutable
// IDs allocated for this particular append distinguish repeated copies of identical bytes.
fn fingerprint(snapshot: &TaskContentSnapshot) -> Result<String> {
    let task = &snapshot.task;
    let scope = task.reference.workspace;
    let items: Vec<_> = snapshot
        .manifest
        .payload()
        .iter()
        .map(|item| {
            let artifact = item.artifact();
            (
                item.filename(),
                item.language(),
                artifact.artifact_id,
                artifact.revision_id,
                &artifact.sha256,
            )
        })
        .collect();
    let bytes = serde_json::to_vec(&(
        "cyanrex.delivery",
        1u8,
        scope.authority_id,
        scope.workspace_id,
        task.owner.principal_id,
        task.reference.task_id,
        task.revision,
        &task.title,
        items,
    ))
    .map_err(|_| TaskStoreError::InvalidRecord)?;
    Ok(format!("{:x}", Sha256::digest(bytes)))
}

fn receipt_for(
    before: &TaskContentSnapshot,
    after: &TaskContentSnapshot,
) -> Result<TaskDeliveryReceipt> {
    let task = &after.task;
    let scope = task.reference.workspace;
    validate_content_record(scope, None, before)?;
    validate_content_record(scope, None, after)?;
    let expected = if task.status == TaskStatus::Draft {
        prepare_replacement(
            before,
            before.task.revision,
            after.manifest.clone(),
            task.updated_at,
        )
    } else {
        prepare_transition(before, before.task.revision, task.status, task.updated_at)
    }
    .map_err(|_| TaskStoreError::InvalidRecord)?;
    if expected != *after {
        return Err(TaskStoreError::InvalidRecord);
    }
    let prior = before.manifest.payload();
    let updated = after.manifest.payload();
    let appended = task.status == TaskStatus::Draft
        && before.task.title == task.title
        && updated.len() == prior.len() + 1
        && updated.starts_with(prior);
    Ok(TaskDeliveryReceipt {
        schema_version: CoreSchemaVersion,
        reference: task.reference,
        owner: task.owner,
        revision: task.revision,
        fingerprint: appended.then(|| fingerprint(after)).transpose()?,
    })
}

pub(crate) async fn read_delivery_in_transaction(
    tx: &mut Tx<'_>,
    scope: WorkspaceRef,
    reference: TaskRef,
    owner: PrincipalRef,
    revision: RevisionNumber,
) -> Result<Option<TaskDeliveryReceipt>> {
    let target = u64::from(revision);
    if target < 2 {
        return Err(TaskStoreError::InvalidInput);
    }
    // Lock and validate the owner's current head before reading the append-only event pair.
    let Some(head) = get_content_in_transaction(tx, scope, None, reference, owner).await? else {
        return Ok(None);
    };
    if target > u64::from(head.task.revision) {
        return Ok(None);
    }
    let events = sqlx::query(
        "SELECT event_id, actor_id, revision, event_type,
            CASE WHEN octet_length(snapshot) <= 32768 THEN snapshot END AS snapshot,
            CASE WHEN octet_length(manifest) <= 65536 THEN manifest END AS manifest
         FROM collaboration_task_outbox
         WHERE task_id = $1 AND revision BETWEEN $2 AND $3 ORDER BY revision LIMIT 3",
    )
    .bind(reference.task_id.as_uuid())
    .bind(target as i64 - 1)
    .bind(target as i64)
    .fetch_all(&mut **tx)
    .await?;
    if events.len() != 2 {
        return Err(TaskStoreError::InvalidRecord);
    }
    let decode = |index: usize| -> Result<TaskContentSnapshot> {
        let event = &events[index];
        let record = records::decode(
            scope,
            None,
            event.try_get("snapshot")?,
            event.try_get("manifest")?,
        )?;
        let number = target - 1 + index as u64;
        if record.task.reference != reference
            || record.task.owner != owner
            || record.task.created_at != head.task.created_at
            || u64::from(record.task.revision) != number
            || event.try_get::<uuid::Uuid, _>("event_id")?.is_nil()
            || event.try_get::<uuid::Uuid, _>("actor_id")? != owner.principal_id.as_uuid()
            || event.try_get::<i64, _>("revision")? != number as i64
            || event.try_get::<String, _>("event_type")? != records::event_type(&record.task)
        {
            return Err(TaskStoreError::InvalidRecord);
        }
        Ok(record)
    };
    let before = decode(0)?;
    let after = decode(1)?;
    if revision == head.task.revision && after != head {
        return Err(TaskStoreError::InvalidRecord);
    }
    receipt_for(&before, &after).map(Some)
}

#[cfg(test)]
#[path = "content_delivery_tests.rs"]
mod tests;
