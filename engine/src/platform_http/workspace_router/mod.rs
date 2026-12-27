//! One retained storage binding for Session, private Task and opt-in text publication commands.
use super::{
    config, errors::HttpError, security, session_lifecycle, session_login, task_content_read,
    task_content_replace, task_create, task_index, task_text_artifact_publish,
    text_artifact_publish, SessionLifecycleHttpState, SessionLoginHttpState,
    TaskContentHttpConfigError, TaskContentIndexHttpState, TaskContentReadHttpState,
    TaskContentReplaceHttpState, TaskCreateHttpState, TaskTextArtifactPublishHttpState,
    TextArtifactPublishHttpState,
};
use crate::platform_host::{
    split_platform_task_replace_connectors, split_platform_task_text_publication_connectors,
    split_platform_text_publication_connectors, PlatformStorageConnector, PublicationConnectors,
    WorkspaceConnectors,
};
use axum::{
    http::StatusCode,
    middleware,
    response::{IntoResponse, Response},
    Router,
};

#[cfg(test)]
mod publication_tests;
#[cfg(test)]
mod task_publication_tests;
#[cfg(test)]
mod test_support;
#[cfg(test)]
mod tests;

/// Trusted construction only. Publication is a separate explicit opt-in, never an old default.
#[derive(Clone)]
pub struct PlatformWorkspaceHttpState {
    login: SessionLoginHttpState,
    lifecycle: SessionLifecycleHttpState,
    index: TaskContentIndexHttpState,
    content: TaskContentReadHttpState,
    create: TaskCreateHttpState,
    replace: TaskContentReplaceHttpState,
    text: Option<TextArtifactPublishHttpState>,
    task_text: Option<TaskTextArtifactPublishHttpState>,
}

impl PlatformWorkspaceHttpState {
    pub fn new(storage: PlatformStorageConnector) -> Result<Self, TaskContentHttpConfigError> {
        Self::with_capacities(storage, 4, 4, 4)
    }

    pub fn with_capacities(
        storage: PlatformStorageConnector,
        login_capacity: usize,
        lifecycle_capacity: usize,
        index_capacity: usize,
    ) -> Result<Self, TaskContentHttpConfigError> {
        Self::with_content_capacities(
            storage,
            login_capacity,
            lifecycle_capacity,
            index_capacity,
            4,
        )
    }

    /// Configure the content-read lane without changing the original three-budget constructor.
    pub fn with_content_capacities(
        storage: PlatformStorageConnector,
        login_capacity: usize,
        lifecycle_capacity: usize,
        index_capacity: usize,
        content_capacity: usize,
    ) -> Result<Self, TaskContentHttpConfigError> {
        Self::with_create_capacities(
            storage,
            login_capacity,
            lifecycle_capacity,
            index_capacity,
            content_capacity,
            4,
        )
    }

    /// Add an independently bounded empty-Task create lane, preserving earlier constructors.
    pub fn with_create_capacities(
        storage: PlatformStorageConnector,
        login_capacity: usize,
        lifecycle_capacity: usize,
        index_capacity: usize,
        content_capacity: usize,
        create_capacity: usize,
    ) -> Result<Self, TaskContentHttpConfigError> {
        Self::with_replace_capacities(
            storage,
            login_capacity,
            lifecycle_capacity,
            index_capacity,
            content_capacity,
            create_capacity,
            4,
        )
    }

    /// Add a separately bounded manifest-replacement lane, preserving earlier constructors.
    pub fn with_replace_capacities(
        storage: PlatformStorageConnector,
        login_capacity: usize,
        lifecycle_capacity: usize,
        index_capacity: usize,
        content_capacity: usize,
        create_capacity: usize,
        replace_capacity: usize,
    ) -> Result<Self, TaskContentHttpConfigError> {
        let capacities = [
            login_capacity,
            lifecycle_capacity,
            index_capacity,
            content_capacity,
            create_capacity,
            replace_capacity,
        ];
        config::validate(storage.origin(), &capacities)?;
        Self::bind_workspace(split_platform_task_replace_connectors(storage), capacities)
    }

    /// Explicitly enable new-text publication with a seventh independently bounded lane.
    /// All capabilities retain one original storage binding; no new baseline is observed.
    pub fn with_text_publication_capacities(
        storage: PlatformStorageConnector,
        login_capacity: usize,
        lifecycle_capacity: usize,
        index_capacity: usize,
        content_capacity: usize,
        create_capacity: usize,
        replace_capacity: usize,
        publish_capacity: usize,
    ) -> Result<Self, TaskContentHttpConfigError> {
        let capacities = [
            login_capacity,
            lifecycle_capacity,
            index_capacity,
            content_capacity,
            create_capacity,
            replace_capacity,
            publish_capacity,
        ];
        config::validate(storage.origin(), &capacities)?;
        Self::bind_publication(
            split_platform_text_publication_connectors(storage),
            capacities,
        )
    }

    /// Explicit Task-bound publication with an eighth independent response lane. Earlier
    /// constructors still omit this route; both text commands retain separate actual workers.
    pub fn with_task_text_publication_capacities(
        storage: PlatformStorageConnector,
        login_capacity: usize,
        lifecycle_capacity: usize,
        index_capacity: usize,
        content_capacity: usize,
        create_capacity: usize,
        replace_capacity: usize,
        publish_capacity: usize,
        task_publish_capacity: usize,
    ) -> Result<Self, TaskContentHttpConfigError> {
        Self::with_shared_publication(
            std::sync::Arc::new(storage),
            [
                login_capacity,
                lifecycle_capacity,
                index_capacity,
                content_capacity,
                create_capacity,
                replace_capacity,
                publish_capacity,
                task_publish_capacity,
            ],
        )
    }

    pub(super) fn with_shared_publication(
        storage: std::sync::Arc<PlatformStorageConnector>,
        capacities: [usize; 8],
    ) -> Result<Self, TaskContentHttpConfigError> {
        config::validate(storage.origin(), &capacities)?;
        let (publication, task_text) = split_platform_task_text_publication_connectors(storage);
        let [base @ .., task_publish_capacity] = capacities;
        let mut state = Self::bind_publication(publication, base)?;
        state.task_text = Some(TaskTextArtifactPublishHttpState::with_capacity(
            task_text,
            task_publish_capacity,
        )?);
        Ok(state)
    }

    // The public entry points validate the entire profile before the first split.
    // Peel off only the extra lane so the remaining limits keep their original order.
    fn bind_publication(
        PublicationConnectors { base, text }: PublicationConnectors,
        capacities: [usize; 7],
    ) -> Result<Self, TaskContentHttpConfigError> {
        let [workspace @ .., publish_capacity] = capacities;
        let mut state = Self::bind_workspace(base, workspace)?;
        state.text = Some(TextArtifactPublishHttpState::with_capacity(
            text,
            publish_capacity,
        )?);
        Ok(state)
    }

    fn bind_workspace(
        WorkspaceConnectors {
            login,
            lifecycle,
            index,
            content,
            create,
            replace,
        }: WorkspaceConnectors,
        [login_capacity, lifecycle_capacity, index_capacity, content_capacity, create_capacity, replace_capacity]: [usize; 6],
    ) -> Result<Self, TaskContentHttpConfigError> {
        Ok(Self {
            login: SessionLoginHttpState::with_capacity(login, login_capacity)?,
            lifecycle: SessionLifecycleHttpState::with_platform_connector(
                lifecycle,
                lifecycle_capacity,
            )?,
            index: TaskContentIndexHttpState::with_platform_connector(index, index_capacity)?,
            content: TaskContentReadHttpState::with_capacity(content, content_capacity)?,
            create: TaskCreateHttpState::with_capacity(create, create_capacity)?,
            replace: TaskContentReplaceHttpState::with_capacity(replace, replace_capacity)?,
            text: None,
            task_text: None,
        })
    }
}

/// Explicit composition only. Earlier constructors omit publication; no Engine or listener.
pub fn build_platform_workspace_router(state: PlatformWorkspaceHttpState) -> Router {
    let router = Router::new()
        .merge(session_login::routes().with_state(state.login))
        .merge(session_lifecycle::routes().with_state(state.lifecycle))
        .merge(task_index::routes().with_state(state.index))
        .merge(task_content_read::routes().with_state(state.content))
        .merge(task_create::routes().with_state(state.create))
        .merge(task_content_replace::routes().with_state(state.replace));
    let router = if let Some(text) = state.text {
        router.merge(text_artifact_publish::routes().with_state(text))
    } else {
        router
    };
    let router = if let Some(task_text) = state.task_text {
        router.merge(task_text_artifact_publish::routes().with_state(task_text))
    } else {
        router
    };
    router
        .fallback(not_found)
        .layer(middleware::from_fn(security::response_headers))
}

async fn not_found() -> Response {
    HttpError::new(StatusCode::NOT_FOUND, "not_found").into_response()
}
