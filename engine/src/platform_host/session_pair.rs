//! Internal capability split, never public storage duplication or a newly observed baseline.
use super::{
    PlatformLoginConnector, PlatformSessionConnector, PlatformStorageConnector,
    PlatformTaskContentConnector, PlatformTaskCreateConnector, PlatformTaskIndexConnector,
    PlatformTaskReplaceConnector, PlatformTaskTextArtifactConnector, PlatformTextArtifactConnector,
};
use std::sync::Arc;

pub(crate) fn split_platform_session_connectors(
    storage: PlatformStorageConnector,
) -> (PlatformLoginConnector, PlatformSessionConnector) {
    session(Arc::new(storage))
}

fn session(
    storage: Arc<PlatformStorageConnector>,
) -> (PlatformLoginConnector, PlatformSessionConnector) {
    (
        PlatformLoginConnector::from_shared(Arc::clone(&storage)),
        PlatformSessionConnector::from_shared(storage),
    )
}

/// The six capabilities common to every workspace. A Session-only host never creates these.
pub(crate) struct WorkspaceConnectors {
    pub(crate) login: PlatformLoginConnector,
    pub(crate) lifecycle: PlatformSessionConnector,
    pub(crate) index: PlatformTaskIndexConnector,
    pub(crate) content: PlatformTaskContentConnector,
    pub(crate) create: PlatformTaskCreateConnector,
    pub(crate) replace: PlatformTaskReplaceConnector,
}

fn workspace(storage: Arc<PlatformStorageConnector>) -> WorkspaceConnectors {
    let (login, lifecycle) = session(Arc::clone(&storage));
    WorkspaceConnectors {
        login,
        lifecycle,
        index: PlatformTaskIndexConnector::from_shared(Arc::clone(&storage)),
        content: PlatformTaskContentConnector::from_shared(Arc::clone(&storage)),
        create: PlatformTaskCreateConnector::from_shared(Arc::clone(&storage)),
        replace: PlatformTaskReplaceConnector::from_shared(storage),
    }
}

pub(crate) fn split_platform_task_replace_connectors(
    storage: PlatformStorageConnector,
) -> WorkspaceConnectors {
    workspace(Arc::new(storage))
}

/// Text publication and Task-bound publication each allocate their own worker budget, on opt-in only.
pub(crate) struct PublicationConnectors {
    pub(crate) base: WorkspaceConnectors,
    pub(crate) text: PlatformTextArtifactConnector,
}

fn publication(storage: Arc<PlatformStorageConnector>) -> PublicationConnectors {
    PublicationConnectors {
        base: workspace(Arc::clone(&storage)),
        text: PlatformTextArtifactConnector::from_shared(storage),
    }
}

pub(crate) fn split_platform_text_publication_connectors(
    storage: PlatformStorageConnector,
) -> PublicationConnectors {
    publication(Arc::new(storage))
}

pub(crate) fn split_platform_task_text_publication_connectors(
    storage: Arc<PlatformStorageConnector>,
) -> (PublicationConnectors, PlatformTaskTextArtifactConnector) {
    (
        publication(Arc::clone(&storage)),
        PlatformTaskTextArtifactConnector::from_shared(storage),
    )
}
