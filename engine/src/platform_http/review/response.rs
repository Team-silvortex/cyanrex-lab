//! Project committed values only. Do not serialize a raw grant, account incarnation,
//! Artifact history, engine error or reusable Session data.
use super::errors::unavailable;
use crate::{
    models::collaboration::{
        ArtifactId, ArtifactRevisionId, HumanReviewVerdict, PrincipalId, ReviewDelegationId,
        ReviewId, ReviewJudgment, ReviewParticipantRef, RevisionNumber, Sha256Digest,
        TaskContentManifest, TaskDefinition, TaskId, TaskReviewDelegationIntent, TaskStatus,
        VersionedName,
    },
    platform_host::PlatformReviewRoster,
    platform_http::errors::HttpError,
    services::{
        auth_service::durable_source::{
            SessionDelegatedReview, SessionReviewAccess, SessionReviewPage, SessionReviewPageItem,
            SessionReviewProgress as Progress, SessionReviewSide as Side, SessionReviewSummary,
            SessionReviewWork, SessionTaskAcceptance,
        },
        review_delegation_store::StoredReviewDelegation,
    },
    timestamp::UtcTimestamp,
};
use axum::{
    http::{header, StatusCode},
    response::{IntoResponse, Response},
};
use serde::Serialize;

type Reply = Result<Response, HttpError>;

fn json(status: StatusCode, body: impl Serialize) -> Reply {
    let bytes = serde_json::to_vec(&body).map_err(|_| unavailable())?;
    Ok((status, [(header::CONTENT_TYPE, "application/json")], bytes).into_response())
}

pub(super) fn reviewers(roster: &PlatformReviewRoster, active: &[ReviewParticipantRef]) -> Reply {
    #[derive(Serialize)]
    struct Reviewer<'a> {
        reviewer_id: PrincipalId,
        label: &'a str,
    }
    #[derive(Serialize)]
    struct List<'a> {
        schema_version: u8,
        reviewers: Vec<Reviewer<'a>>,
    }
    let mut reviewers = Vec::with_capacity(active.len());
    for &member in active {
        reviewers.push(Reviewer {
            reviewer_id: member.principal().principal_id,
            label: roster.label(member).ok_or_else(unavailable)?,
        });
    }
    json(
        StatusCode::OK,
        List {
            schema_version: 1,
            reviewers,
        },
    )
}

#[derive(Serialize)]
struct Eligibility<'a> {
    schema_version: u8,
    eligible: bool,
    task_id: TaskId,
    task_revision: RevisionNumber,
    reviewer_id: PrincipalId,
    policy: &'a VersionedName,
}

pub(super) fn eligible(intent: &TaskReviewDelegationIntent) -> Reply {
    json(
        StatusCode::OK,
        Eligibility {
            schema_version: 1,
            eligible: true,
            task_id: intent.task().task_id,
            task_revision: intent.task_revision(),
            reviewer_id: intent.reviewer().principal().principal_id,
            policy: intent.policy(),
        },
    )
}

#[derive(Serialize)]
struct Selector {
    schema_version: u8,
    delegation_id: ReviewDelegationId,
    delegation_revision: RevisionNumber,
}
impl Selector {
    fn new(delegation_id: ReviewDelegationId, delegation_revision: RevisionNumber) -> Self {
        Self {
            schema_version: 1,
            delegation_id,
            delegation_revision,
        }
    }
}

pub(super) fn grant(status: StatusCode, record: StoredReviewDelegation) -> Reply {
    json(status, Selector::new(record.id(), record.revision()))
}

fn access_fields(access: SessionReviewAccess) -> (&'static str, Option<VersionedName>) {
    match access {
        SessionReviewAccess::ReadOnly => ("read_only", None),
        SessionReviewAccess::Invited(policy) => ("invited", Some(policy)),
        SessionReviewAccess::Submitted(policy) => ("submitted", Some(policy)),
    }
}

#[derive(Serialize)]
#[serde(untagged)]
enum Summary {
    Received {
        owner_id: PrincipalId,
        review_state: &'static str,
    },
    Sent {
        reviewer_id: PrincipalId,
        review_state: &'static str,
    },
}

#[derive(Serialize)]
struct PageItem {
    #[serde(flatten)]
    selector: Selector,
    task_id: TaskId,
    task_revision: RevisionNumber,
    title: String,
    #[serde(flatten)]
    summary: Summary,
}

impl PageItem {
    fn new(side: Side, item: SessionReviewPageItem) -> Result<Self, HttpError> {
        // Reject a mismatched row before serializing any part of the page.
        let summary = match (side, item.summary) {
            (
                Side::Inbox,
                SessionReviewSummary::Received {
                    owner_id,
                    review_state,
                },
            ) => Summary::Received {
                owner_id,
                review_state: access_fields(review_state).0,
            },
            (
                Side::Outbox,
                SessionReviewSummary::Sent {
                    reviewer_id,
                    progress,
                },
            ) => Summary::Sent {
                reviewer_id,
                review_state: match progress {
                    Progress::ReadOnly => "read_only",
                    Progress::Invited => "invited",
                    Progress::Commented => "commented",
                    Progress::ChangesRequested => "changes_requested",
                    Progress::Approved => "approved",
                    Progress::Accepted => "accepted",
                },
            },
            _ => return Err(unavailable()),
        };
        Ok(Self {
            selector: Selector::new(item.delegation_id, item.delegation_revision),
            task_id: item.task_id,
            task_revision: item.task_revision,
            title: item.title,
            summary,
        })
    }
}

#[derive(Serialize)]
struct Page {
    schema_version: u8,
    offset: u32,
    next_offset: Option<u32>,
    items: Vec<PageItem>,
}

pub(super) fn page(side: Side, offset: u32, page: SessionReviewPage) -> Reply {
    json(
        StatusCode::OK,
        Page {
            schema_version: 1,
            offset,
            next_offset: page.next_offset,
            items: page
                .items
                .into_iter()
                .map(|item| PageItem::new(side, item))
                .collect::<Result<_, _>>()?,
        },
    )
}

#[derive(Serialize)]
struct Input<'a> {
    artifact_id: ArtifactId,
    revision_id: ArtifactRevisionId,
    sha256: &'a Sha256Digest,
    #[serde(serialize_with = "encode_input")]
    bytes_base64: &'a [u8],
}

// Keep only one temporary encoded input in memory as the JSON response is built.
fn encode_input<S: serde::Serializer>(bytes: &[u8], serializer: S) -> Result<S::Ok, S::Error> {
    serializer.serialize_str(&data_encoding::BASE64.encode(bytes))
}

#[derive(Serialize)]
struct Open<'a> {
    #[serde(flatten)]
    selector: Selector,
    task_id: TaskId,
    task_revision: RevisionNumber,
    title: &'a str,
    definition: Option<&'a TaskDefinition>,
    owner_id: PrincipalId,
    review_state: &'static str,
    policy: Option<VersionedName>,
    status: TaskStatus,
    manifest: Option<&'a TaskContentManifest>,
    inputs: Vec<Input<'a>>,
}

pub(super) fn open(
    id: ReviewDelegationId,
    revision: RevisionNumber,
    work: SessionReviewWork,
    access: SessionReviewAccess,
) -> Reply {
    let task = work.task();
    let (review_state, policy) = access_fields(access);
    if task.input_refs.len() != work.inputs().len() {
        return Err(unavailable());
    }
    let inputs = task
        .input_refs
        .iter()
        .zip(work.inputs())
        .map(|(pin, bytes)| Input {
            artifact_id: pin.artifact_id,
            revision_id: pin.revision_id,
            sha256: &pin.sha256,
            bytes_base64: bytes,
        })
        .collect();
    json(
        StatusCode::OK,
        Open {
            selector: Selector::new(id, revision),
            task_id: task.reference.task_id,
            task_revision: task.revision,
            title: &task.title,
            definition: task.definition.as_ref(),
            owner_id: task.owner.principal_id,
            review_state,
            policy,
            status: task.status,
            manifest: work.manifest(),
            inputs,
        },
    )
}

#[derive(Serialize)]
struct Decision<'a> {
    #[serde(flatten)]
    selector: Selector,
    task_id: TaskId,
    task_revision: RevisionNumber,
    policy: &'a VersionedName,
    review_id: ReviewId,
    review_revision: RevisionNumber,
}

#[derive(Serialize)]
struct Opinion<'a> {
    #[serde(flatten)]
    decision: Decision<'a>,
    reviewer_id: PrincipalId,
    verdict: HumanReviewVerdict,
    comment: &'a str,
}

pub(super) fn opinion(revision: RevisionNumber, result: SessionDelegatedReview) -> Reply {
    let review = result.review();
    let ReviewJudgment::Human {
        policy,
        verdict,
        comment,
    } = &review.judgment
    else {
        return Err(unavailable());
    };
    json(
        StatusCode::OK,
        Opinion {
            decision: Decision {
                selector: Selector::new(result.delegation_id(), revision),
                task_id: result.task().task_id,
                task_revision: result.task_revision(),
                policy,
                review_id: review.reference.review_id,
                review_revision: review.reference.revision,
            },
            reviewer_id: review.reviewer.principal_id,
            verdict: *verdict,
            comment,
        },
    )
}

#[derive(Serialize)]
struct Acceptance<'a> {
    #[serde(flatten)]
    decision: Decision<'a>,
    accepted_at: UtcTimestamp,
}

pub(super) fn acceptance(result: SessionTaskAcceptance) -> Reply {
    let request = result.request();
    json(
        StatusCode::OK,
        Acceptance {
            decision: Decision {
                selector: Selector::new(request.delegation_id, request.delegation_revision),
                task_id: request.task.task_id,
                task_revision: request.task_revision,
                policy: &request.policy,
                review_id: request.review.review_id,
                review_revision: request.review.revision,
            },
            accepted_at: result.accepted_at(),
        },
    )
}
