//! Collapse missing, out-of-scope and no-longer-authorized records. An error after
//! dispatch never promises rollback or supplies instructions for resubmission.
use crate::{
    platform_http::errors::HttpError,
    services::{
        auth_service::durable_source::{
            DurableAuthError, SessionCommandError, SessionDelegatedReviewError as Opinion,
            SessionReviewDelegationIssueError as Issue,
            SessionReviewDelegationMetadataError as Metadata,
            SessionReviewDelegationPreflightError as Check, SessionReviewReadError as Read,
            SessionTaskAcceptanceError as Acceptance, SessionTaskError,
        },
        collaboration_identity_store::IdentityStoreError as Identity,
        review_delegation_store::ReviewDelegationStoreError as Store,
    },
};
use axum::http::StatusCode as S;

pub(super) fn absent() -> HttpError {
    HttpError::dispatched(S::NOT_FOUND, "not_found")
}

pub(super) fn unavailable() -> HttpError {
    HttpError::dispatched(S::SERVICE_UNAVAILABLE, "service_unavailable")
}

pub(super) fn conflict() -> HttpError {
    HttpError::dispatched(S::CONFLICT, "conflict")
}

fn session(error: SessionCommandError) -> HttpError {
    match error {
        SessionCommandError::InvalidSession
        | SessionCommandError::Authentication(DurableAuthError::InvalidCredentials) => {
            HttpError::dispatched(S::UNAUTHORIZED, "invalid_session")
        }
        SessionCommandError::AccountMismatch
        | SessionCommandError::Identity(
            Identity::AccessDenied
            | Identity::ScopeInactive
            | Identity::IdentityInactive
            | Identity::IdentityRetired
            | Identity::StaleIdentity,
        ) => absent(),
        _ => unavailable(),
    }
}

impl From<Issue> for HttpError {
    fn from(value: Issue) -> Self {
        match value {
            Issue::Session(e)
            | Issue::Check(Check::Session(e) | Check::Task(SessionTaskError::Session(e))) => {
                session(e)
            }
            Issue::Check(
                Check::OwnerMismatch
                | Check::ReviewerUnavailable
                | Check::TaskMismatch
                | Check::OutsideWindow
                | Check::PolicyMismatch,
            ) => absent(),
            Issue::Store(Store::Conflict | Store::QuotaExceeded) => conflict(),
            Issue::Check(Check::Task(e)) => e.into(),
            _ => unavailable(),
        }
    }
}

impl From<Metadata> for HttpError {
    fn from(value: Metadata) -> Self {
        match value {
            Metadata::Session(e) => session(e),
            Metadata::Store(Store::Conflict) => conflict(),
            _ => unavailable(),
        }
    }
}

impl From<Read> for HttpError {
    fn from(value: Read) -> Self {
        match value {
            Read::Session(e) => session(e),
            Read::Unavailable => unavailable(),
        }
    }
}

impl From<Opinion> for HttpError {
    fn from(value: Opinion) -> Self {
        match value {
            Opinion::Session(e) => session(e),
            Opinion::AlreadySubmitted => conflict(),
            Opinion::Unavailable => unavailable(),
        }
    }
}

impl From<Acceptance> for HttpError {
    fn from(value: Acceptance) -> Self {
        match value {
            Acceptance::Session(e) => session(e),
            Acceptance::AlreadyAccepted => conflict(),
            Acceptance::Unavailable => unavailable(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::to_bytes, response::IntoResponse};
    use serde_json::{json, Value};

    async fn check(error: HttpError, status: S, code: &str) {
        let response = error.into_response();
        assert_eq!(response.status(), status);
        assert!(!response.headers().contains_key("retry-after"));
        let bytes = to_bytes(response.into_body(), 256).await.unwrap();
        let body: Value = serde_json::from_slice(&bytes).unwrap();
        assert!(
            body == json!({"schema_version": 1, "error":{"code":code,"outcome":"unconfirmed"}})
        );
    }

    #[tokio::test]
    async fn every_operation_preserves_the_same_private_session_boundary() {
        for (cause, status, code) in [
            (
                SessionCommandError::InvalidSession,
                S::UNAUTHORIZED,
                "invalid_session",
            ),
            (
                SessionCommandError::Authentication(DurableAuthError::InvalidCredentials),
                S::UNAUTHORIZED,
                "invalid_session",
            ),
            (
                SessionCommandError::Identity(Identity::IdentityRetired),
                S::NOT_FOUND,
                "not_found",
            ),
            (
                SessionCommandError::Authentication(DurableAuthError::StorageUnavailable),
                S::SERVICE_UNAVAILABLE,
                "service_unavailable",
            ),
        ] {
            for error in [
                Issue::Session(cause).into(),
                Metadata::Session(cause).into(),
                Read::Session(cause).into(),
                Opinion::Session(cause).into(),
                Acceptance::Session(cause).into(),
                Issue::Check(Check::Task(SessionTaskError::Session(cause))).into(),
            ] {
                check(error, status, code).await;
            }
        }
    }

    #[tokio::test]
    async fn a_damaged_record_never_becomes_an_absent_or_duplicate_opinion() {
        for error in [
            Issue::Store(Store::InvalidRecord).into(),
            Metadata::Store(Store::SqlOriginMismatch).into(),
            Issue::InvalidConfiguration.into(),
            Read::Unavailable.into(),
            Opinion::Unavailable.into(),
            Acceptance::Unavailable.into(),
        ] {
            check(error, S::SERVICE_UNAVAILABLE, "service_unavailable").await;
        }
        for error in [
            Issue::Check(Check::ReviewerUnavailable).into(),
            Issue::Check(Check::TaskMismatch).into(),
            Issue::Check(Check::PolicyMismatch).into(),
            Issue::Check(Check::OutsideWindow).into(),
        ] {
            check(error, S::NOT_FOUND, "not_found").await;
        }
        for error in [
            Issue::Store(Store::Conflict).into(),
            Metadata::Store(Store::Conflict).into(),
            Opinion::AlreadySubmitted.into(),
            Acceptance::AlreadyAccepted.into(),
        ] {
            check(error, S::CONFLICT, "conflict").await;
        }
    }
}
