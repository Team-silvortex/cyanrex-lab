//! The host supplies both account incarnations and the sole workspace.
//! A selector is never a credential. Keep every object strict, including nested pins.
use crate::{
    models::collaboration::{
        ArtifactId, ArtifactRef, ArtifactRevisionId, CoreSchemaVersion, HumanReviewVerdict,
        PrincipalId, ReviewDelegationId, ReviewDelegationValidity, ReviewId, ReviewRef,
        RevisionNumber, Sha256Digest, TaskId, TaskRef, TaskReviewDelegationIntent, VersionedName,
        WorkspaceRef,
    },
    platform_host::PlatformReviewRoster,
    platform_http::{
        contract::{parse, MapOnly},
        errors::HttpError,
    },
    services::{
        auth_service::durable_source::{SessionTaskAcceptanceRequest, REVIEW_PAGE_SIZE},
        review_delegation_store::MAX_REVIEW_DELEGATIONS,
        review_store::HumanReviewEdit,
    },
};
use serde::{Deserialize, Deserializer};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PageRequest {
    schema_version: CoreSchemaVersion,
    offset: u32,
}

pub(super) fn page_offset(bytes: &[u8]) -> Result<u32, HttpError> {
    let request: PageRequest = parse(bytes)?;
    let _ = request.schema_version;
    checked_offset(request.offset)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ReviewerPageRequest {
    schema_version: CoreSchemaVersion,
    offset: u32,
    reviewer_id: PrincipalId,
}

pub(super) fn reviewer_page(bytes: &[u8]) -> Result<(u32, PrincipalId), HttpError> {
    let request: ReviewerPageRequest = parse(bytes)?;
    let _ = request.schema_version;
    Ok((checked_offset(request.offset)?, request.reviewer_id))
}

fn checked_offset(offset: u32) -> Result<u32, HttpError> {
    if offset >= MAX_REVIEW_DELEGATIONS || !offset.is_multiple_of(REVIEW_PAGE_SIZE) {
        return Err(HttpError::invalid_request());
    }
    Ok(offset)
}

pub(super) fn reviewers(bytes: &[u8]) -> Result<(), HttpError> {
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct List {
        schema_version: CoreSchemaVersion,
    }
    let _ = parse::<List>(bytes)?.schema_version;
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Pin {
    artifact_id: ArtifactId,
    revision_id: ArtifactRevisionId,
    sha256: Sha256Digest,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Intent {
    schema_version: CoreSchemaVersion,
    #[serde(default, deserialize_with = "present_id")]
    delegation_id: Option<ReviewDelegationId>,
    task_id: TaskId,
    task_revision: RevisionNumber,
    reviewer_id: PrincipalId,
    targets: Vec<MapOnly<Pin>>,
    policy: MapOnly<VersionedName>,
    validity: ReviewDelegationValidity,
}

// Only an omitted field defaults to None. Explicit null is invalid on both endpoints.
fn present_id<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<ReviewDelegationId>, D::Error> {
    ReviewDelegationId::deserialize(deserializer).map(Some)
}

pub(super) fn preflight(
    bytes: &[u8],
    workspace: WorkspaceRef,
    roster: &PlatformReviewRoster,
) -> Result<Option<TaskReviewDelegationIntent>, HttpError> {
    let request: Intent = parse(bytes)?;
    if request.delegation_id.is_some() {
        return Err(HttpError::invalid_request());
    }
    intent(request, workspace, roster)
}

pub(super) fn issue(
    bytes: &[u8],
    workspace: WorkspaceRef,
    roster: &PlatformReviewRoster,
) -> Result<(ReviewDelegationId, Option<TaskReviewDelegationIntent>), HttpError> {
    let request: Intent = parse(bytes)?;
    let id = request
        .delegation_id
        .ok_or_else(HttpError::invalid_request)?;
    Ok((id, intent(request, workspace, roster)?))
}

fn intent(
    request: Intent,
    workspace: WorkspaceRef,
    roster: &PlatformReviewRoster,
) -> Result<Option<TaskReviewDelegationIntent>, HttpError> {
    // The transport already bounds the entire request. The intent enforces <=32 distinct
    // ordered Artifact identities, independently of whether a payload is present.
    let _ = request.schema_version;
    let owner = roster.owner();
    let targets: Vec<_> = request
        .targets
        .into_iter()
        .map(|MapOnly(pin)| ArtifactRef {
            workspace,
            artifact_id: pin.artifact_id,
            revision_id: pin.revision_id,
            sha256: pin.sha256,
        })
        .collect();
    let Some(reviewer) = roster.lookup(request.reviewer_id) else {
        if !roster.is_listed() {
            return Err(HttpError::invalid_request());
        }
        // Validate the same payload shape for every selector. Only the authenticated
        // transaction may report a missing recipient. Never substitute another account.
        TaskReviewDelegationIntent::validate_targets(workspace, &targets)
            .map_err(|_| HttpError::invalid_request())?;
        return Ok(None);
    };
    TaskReviewDelegationIntent::new(
        TaskRef {
            workspace,
            task_id: request.task_id,
        },
        request.task_revision,
        owner,
        reviewer,
        targets,
        request.policy.0,
        request.validity,
    )
    .map(Some)
    .map_err(|_| HttpError::invalid_request())
}

// Require literal true for accept/revoke. Even null or false must not be silently ignored
// by the corresponding read operation.
#[derive(Default, PartialEq, Eq)]
pub(super) enum Mode {
    #[default]
    Inspect,
    Confirm,
}

impl<'de> Deserialize<'de> for Mode {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        if bool::deserialize(d)? {
            Ok(Self::Confirm)
        } else {
            Err(serde::de::Error::custom("confirmation required"))
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Select {
    schema_version: CoreSchemaVersion,
    delegation_id: ReviewDelegationId,
    delegation_revision: RevisionNumber,
    #[serde(default)]
    confirm: Mode,
}

pub(super) fn selection(
    bytes: &[u8],
    mode: Mode,
) -> Result<(ReviewDelegationId, RevisionNumber), HttpError> {
    let request: Select = parse(bytes)?;
    let _ = request.schema_version;
    if request.confirm != mode {
        return Err(HttpError::invalid_request());
    }
    Ok((request.delegation_id, request.delegation_revision))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Submit {
    schema_version: CoreSchemaVersion,
    delegation_id: ReviewDelegationId,
    delegation_revision: RevisionNumber,
    verdict: String,
    comment: String,
}

pub(super) fn submission(
    bytes: &[u8],
) -> Result<(ReviewDelegationId, RevisionNumber, HumanReviewEdit), HttpError> {
    let request: Submit = parse(bytes)?;
    let _ = request.schema_version;
    // An externally tagged enum can otherwise accept an object as a unit variant.
    let verdict = match request.verdict.as_str() {
        "approved" => HumanReviewVerdict::Approved,
        "changes_requested" => HumanReviewVerdict::ChangesRequested,
        "commented" => HumanReviewVerdict::Commented,
        _ => return Err(HttpError::invalid_request()),
    };
    let edit =
        HumanReviewEdit::new(verdict, request.comment).map_err(|_| HttpError::invalid_request())?;
    Ok((request.delegation_id, request.delegation_revision, edit))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Decision {
    schema_version: CoreSchemaVersion,
    delegation_id: ReviewDelegationId,
    delegation_revision: RevisionNumber,
    task_id: TaskId,
    task_revision: RevisionNumber,
    policy: MapOnly<VersionedName>,
    review_id: ReviewId,
    review_revision: RevisionNumber,
    #[serde(default)]
    confirm: Mode,
}

pub(super) fn decision(
    bytes: &[u8],
    workspace: WorkspaceRef,
    mode: Mode,
) -> Result<SessionTaskAcceptanceRequest, HttpError> {
    let request: Decision = parse(bytes)?;
    let _ = request.schema_version;
    if request.confirm != mode {
        return Err(HttpError::invalid_request());
    }
    Ok(SessionTaskAcceptanceRequest {
        delegation_id: request.delegation_id,
        delegation_revision: request.delegation_revision,
        task: TaskRef {
            workspace,
            task_id: request.task_id,
        },
        task_revision: request.task_revision,
        policy: request.policy.0,
        review: ReviewRef {
            workspace,
            review_id: request.review_id,
            revision: request.review_revision,
        },
    })
}
