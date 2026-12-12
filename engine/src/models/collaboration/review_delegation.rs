//! R0 supplied-value intent, not an issued grant, current authority or acceptance receipt.
//! No IO, clocks, identity allocation or changes to the existing owner-private Review path.
//! A delegation's identity cannot be substituted for an opinion identity:
//!
//! ```compile_fail
//! use cyanrex_engine::models::collaboration::{ReviewId, ReviewDelegationId};
//! let opinion: ReviewId = "8b075b0b-8118-4c37-9224-337ba22f40c6".parse().unwrap();
//! let delegation: ReviewDelegationId = opinion;
//! ```
use super::{
    file_transfer::MapOnly, ArtifactId, ArtifactRef, ArtifactRevisionId, ContractError,
    CoreSchemaVersion, LegacyAccountId, PrincipalRef, RevisionNumber, Sha256Digest, TaskId,
    TaskRef, TaskSnapshot, VersionedName, WorkspaceRef,
};
use serde::{
    de::{DeserializeSeed, SeqAccess, Visitor},
    Deserialize, Deserializer, Serialize,
};
use std::{collections::HashSet, fmt};

pub const MAX_REVIEW_DELEGATION_TARGETS: usize = 32;
pub const MAX_REVIEW_DELEGATION_JSON_BYTES: usize = 32 * 1024;
pub const MAX_REVIEW_DELEGATION_SECONDS: u64 = 7 * 24 * 60 * 60;
pub const MAX_REVIEW_DELEGATION_UNIX_SECONDS: u64 = 253_402_300_799;
const INVALID: ContractError = ContractError("invalid review delegation intent");

/// Claimed exact account incarnation, not authentication or proof of a human participant.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "MapOnly<RawParticipant>")]
pub struct ReviewParticipantRef {
    principal: PrincipalRef,
    account_id: LegacyAccountId,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawParticipant {
    principal: MapOnly<PrincipalRef>,
    account_id: LegacyAccountId,
}

impl TryFrom<MapOnly<RawParticipant>> for ReviewParticipantRef {
    type Error = ContractError;

    fn try_from(value: MapOnly<RawParticipant>) -> Result<Self, Self::Error> {
        Ok(Self::new(value.0.principal.0, value.0.account_id))
    }
}

impl ReviewParticipantRef {
    pub fn new(principal: PrincipalRef, account_id: LegacyAccountId) -> Self {
        Self {
            principal,
            account_id,
        }
    }

    pub fn principal(&self) -> PrincipalRef {
        self.principal
    }

    pub fn account_id(&self) -> LegacyAccountId {
        self.account_id
    }
}

/// Whole UTC Unix seconds, [not_before, expires_at); checking supplied values samples no clock.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "MapOnly<RawValidity>")]
pub struct ReviewDelegationValidity {
    not_before: u64,
    expires_at: u64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawValidity {
    not_before: u64,
    expires_at: u64,
}

impl TryFrom<MapOnly<RawValidity>> for ReviewDelegationValidity {
    type Error = ContractError;

    fn try_from(value: MapOnly<RawValidity>) -> Result<Self, Self::Error> {
        Self::new(value.0.not_before, value.0.expires_at)
    }
}

impl ReviewDelegationValidity {
    pub fn new(not_before: u64, expires_at: u64) -> Result<Self, ContractError> {
        if not_before >= expires_at
            || expires_at > MAX_REVIEW_DELEGATION_UNIX_SECONDS
            || expires_at - not_before > MAX_REVIEW_DELEGATION_SECONDS
        {
            return Err(INVALID);
        }
        Ok(Self {
            not_before,
            expires_at,
        })
    }

    pub fn not_before(&self) -> u64 {
        self.not_before
    }

    pub fn expires_at(&self) -> u64 {
        self.expires_at
    }

    pub fn contains(&self, now: u64) -> bool {
        now >= self.not_before && now < self.expires_at
    }
}

/// Describes claimed sharing/reviewer intent only. It has no active/revoked state or grant ID.
/// Account lifecycle, current Sessions/memberships, bytes and commit require a future transaction.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "MapOnly<RawIntent>")]
pub struct TaskReviewDelegationIntent {
    schema_version: CoreSchemaVersion,
    task: TaskRef,
    task_revision: RevisionNumber,
    owner: ReviewParticipantRef,
    reviewer: ReviewParticipantRef,
    targets: Vec<ArtifactRef>,
    policy: VersionedName,
    validity: ReviewDelegationValidity,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawTask {
    workspace: MapOnly<WorkspaceRef>,
    task_id: TaskId,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawArtifact {
    workspace: MapOnly<WorkspaceRef>,
    artifact_id: ArtifactId,
    revision_id: ArtifactRevisionId,
    sha256: Sha256Digest,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawIntent {
    schema_version: CoreSchemaVersion,
    task: MapOnly<RawTask>,
    task_revision: RevisionNumber,
    owner: ReviewParticipantRef,
    reviewer: ReviewParticipantRef,
    targets: BoundedTargets,
    policy: MapOnly<VersionedName>,
    validity: ReviewDelegationValidity,
}

struct BoundedTargets(Vec<ArtifactRef>);

impl<'de> Deserialize<'de> for BoundedTargets {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct TargetsVisitor;
        struct RejectExtra;

        impl<'de> DeserializeSeed<'de> for RejectExtra {
            type Value = ();

            fn deserialize<D: Deserializer<'de>>(self, _: D) -> Result<(), D::Error> {
                Err(serde::de::Error::custom(INVALID))
            }
        }

        impl<'de> Visitor<'de> for TargetsVisitor {
            type Value = BoundedTargets;

            fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str("a bounded exact target sequence")
            }

            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
                // Never reserve an attacker-controlled size hint or decode a 33rd item.
                let mut targets = Vec::new();
                while targets.len() < MAX_REVIEW_DELEGATION_TARGETS {
                    match seq.next_element::<MapOnly<RawArtifact>>()? {
                        Some(MapOnly(raw)) => targets.push(ArtifactRef {
                            workspace: raw.workspace.0,
                            artifact_id: raw.artifact_id,
                            revision_id: raw.revision_id,
                            sha256: raw.sha256,
                        }),
                        None => return Ok(BoundedTargets(targets)),
                    }
                }
                let _ = seq.next_element_seed(RejectExtra)?;
                Ok(BoundedTargets(targets))
            }
        }

        deserializer.deserialize_seq(TargetsVisitor)
    }
}

impl TryFrom<MapOnly<RawIntent>> for TaskReviewDelegationIntent {
    type Error = ContractError;

    fn try_from(value: MapOnly<RawIntent>) -> Result<Self, Self::Error> {
        let raw = value.0;
        let _ = raw.schema_version;
        Self::new(
            TaskRef {
                workspace: raw.task.0.workspace.0,
                task_id: raw.task.0.task_id,
            },
            raw.task_revision,
            raw.owner,
            raw.reviewer,
            raw.targets.0,
            raw.policy.0,
            raw.validity,
        )
    }
}

impl TaskReviewDelegationIntent {
    pub(crate) fn validate_targets(
        workspace: WorkspaceRef,
        targets: &[ArtifactRef],
    ) -> Result<(), ContractError> {
        if targets.len() > MAX_REVIEW_DELEGATION_TARGETS {
            return Err(INVALID);
        }
        let mut identities = HashSet::new();
        for target in targets {
            if target.workspace != workspace || !identities.insert(target.artifact_id) {
                return Err(INVALID);
            }
        }
        Ok(())
    }

    pub fn new(
        task: TaskRef,
        task_revision: RevisionNumber,
        owner: ReviewParticipantRef,
        reviewer: ReviewParticipantRef,
        targets: Vec<ArtifactRef>,
        policy: VersionedName,
        validity: ReviewDelegationValidity,
    ) -> Result<Self, ContractError> {
        if owner.principal.authority_id != task.workspace.authority_id
            || reviewer.principal.authority_id != task.workspace.authority_id
            || owner.principal == reviewer.principal
            || owner.account_id == reviewer.account_id
        {
            return Err(INVALID);
        }
        Self::validate_targets(task.workspace, &targets)?;
        Ok(Self {
            schema_version: CoreSchemaVersion,
            task,
            task_revision,
            owner,
            reviewer,
            targets,
            policy,
            validity,
        })
    }

    /// Bounded untrusted-byte entry. Never retain/return the input or nested parser errors.
    /// Generic Deserialize callers own their outer byte limit and safe error projection.
    pub fn from_json(bytes: &[u8]) -> Result<Self, ContractError> {
        if bytes.len() > MAX_REVIEW_DELEGATION_JSON_BYTES {
            return Err(INVALID);
        }
        serde_json::from_slice(bytes).map_err(|_| INVALID)
    }

    pub fn task(&self) -> TaskRef {
        self.task
    }
    pub fn task_revision(&self) -> RevisionNumber {
        self.task_revision
    }
    pub fn owner(&self) -> ReviewParticipantRef {
        self.owner
    }
    pub fn reviewer(&self) -> ReviewParticipantRef {
        self.reviewer
    }
    pub fn targets(&self) -> &[ArtifactRef] {
        &self.targets
    }
    pub fn policy(&self) -> &VersionedName {
        &self.policy
    }
    pub fn validity(&self) -> ReviewDelegationValidity {
        self.validity
    }

    /// Supplied-value comparison ONLY, not current authority or a reusable capability.
    /// Does not validate the snapshot, account incarnations, status, definition, policy or bytes.
    pub fn describes_task_snapshot(&self, snapshot: &TaskSnapshot) -> bool {
        self.task == snapshot.reference
            && self.task_revision == snapshot.revision
            && self.owner.principal == snapshot.owner
            && self.targets == snapshot.input_refs
    }
}
