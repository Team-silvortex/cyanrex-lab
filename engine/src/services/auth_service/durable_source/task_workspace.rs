//! Borrowed configuration for retained Task commands. No actor, grant or transaction state.
use super::{private_work::valid_namespace, SessionTaskError};
use crate::{models::collaboration::WorkspaceRef, services::task_store::TaskStoreError};

/// Only the host's original names and scope. Commands keep their own reader or writer
/// and still check current ownership, namespace pins and Session in the transaction.
pub(crate) struct TaskWorkspace<'a> {
    task: &'a str,
    artifacts: &'a str,
    scope: WorkspaceRef,
}

impl<'a> TaskWorkspace<'a> {
    pub(crate) fn new(
        task: &'a str,
        artifacts: &'a str,
        scope: WorkspaceRef,
    ) -> Result<Self, SessionTaskError> {
        if !valid_namespace(task) || !valid_namespace(artifacts) || task == artifacts {
            return Err(SessionTaskError::InvalidNamespace);
        }
        Ok(Self {
            task,
            artifacts,
            scope,
        })
    }

    pub(super) fn with_content(
        task: &'a str,
        artifacts: &'a str,
        scope: WorkspaceRef,
        content_scope: WorkspaceRef,
    ) -> Result<Self, SessionTaskError> {
        let target = Self::new(task, artifacts, scope)?;
        if content_scope != scope {
            return Err(TaskStoreError::ScopeMismatch.into());
        }
        Ok(target)
    }

    pub(super) fn task(&self) -> &'a str {
        self.task
    }

    pub(super) fn artifacts(&self) -> &'a str {
        self.artifacts
    }

    pub(super) fn scope(&self) -> WorkspaceRef {
        self.scope
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn scope(authority: u128, workspace: u128) -> WorkspaceRef {
        WorkspaceRef {
            authority_id: Uuid::from_u128(authority).try_into().unwrap(),
            workspace_id: Uuid::from_u128(workspace).try_into().unwrap(),
        }
    }

    #[test]
    fn rejects_invalid_or_aliasing_names_before_comparing_storage_scope() {
        let here = scope(1, 2);
        for (task, artifacts) in [
            ("", "artifacts"),
            ("tasks", "pg_catalog"),
            ("public", "artifacts"),
            ("tasks", "tasks"),
            ("tasks", "not.a.name"),
            ("tasks", &"x".repeat(64)),
        ] {
            assert!(matches!(
                TaskWorkspace::new(task, artifacts, here),
                Err(SessionTaskError::InvalidNamespace)
            ));
            assert!(matches!(
                TaskWorkspace::with_content(task, artifacts, here, scope(3, 4)),
                Err(SessionTaskError::InvalidNamespace)
            ));
        }
    }

    #[test]
    fn reader_or_writer_must_match_both_workspace_and_authority() {
        let here = scope(1, 2);
        for other in [scope(1, 3), scope(3, 2), scope(3, 4)] {
            assert!(matches!(
                TaskWorkspace::with_content("tasks", "artifacts", here, other),
                Err(SessionTaskError::Task(TaskStoreError::ScopeMismatch))
            ));
        }
    }

    #[test]
    fn distinct_names_are_borrowed_in_original_order_without_copying() {
        let here = scope(1, 2);
        let task = "t".repeat(63);
        let artifacts = String::from("archive_1");
        for target in [
            TaskWorkspace::new(&task, &artifacts, here).unwrap(),
            TaskWorkspace::with_content(&task, &artifacts, here, here).unwrap(),
        ] {
            assert!(std::ptr::eq(target.task(), task.as_str()));
            assert!(std::ptr::eq(target.artifacts(), artifacts.as_str()));
            assert_eq!(target.scope(), here);
        }
    }
}
