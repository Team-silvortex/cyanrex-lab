//! Private, explicit companion to a format-3 workspace. Only pinned provisioning
//! data are accepted. No user lookup, enrollment or migration happens here.
use super::{canonical_path, MapOnly};
use cyanrex_engine::{
    models::collaboration::{
        AuthorityId, FileGrantId, LegacyAccountId, PrincipalId, PrincipalRef, ReviewParticipantRef,
        VersionedName,
    },
    platform_host::{
        PlatformFileNamespace, PlatformReviewFiles, PlatformReviewLedgerExpectation,
        PlatformReviewProvision, PlatformReviewRoster,
    },
};
use serde::Deserialize;
use std::path::{Path, PathBuf};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Input {
    format_version: u8,
    pub(crate) workspace_config: PathBuf,
    commands: MapOnly<Commands>,
    task: MapOnly<Task>,
    artifacts: MapOnly<Artifacts>,
    ledger: MapOnly<Ledger>,
    owner: MapOnly<Member>,
    reviewers: Vec<MapOnly<Reviewer>>,
    policy: MapOnly<VersionedName>,
    #[serde(default, deserialize_with = "file_settings")]
    files: Option<Files>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Commands {
    role: String,
    role_oid: u32,
    password: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Task {
    relation_oids: [u32; 3],
    relation_owner_oids: [u32; 3],
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Artifacts {
    relation_oids: [u32; 4],
    relation_owner_oids: [u32; 4],
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Ledger {
    namespace: String,
    namespace_oid: u32,
    namespace_owner_oid: u32,
    installation_id: String,
    max_delegations: u32,
    session_binding: String,
    relation_oids: [u32; 5],
    relation_owner_oids: [u32; 5],
    thread_oids: [u32; 3],
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Member {
    principal_id: PrincipalId,
    account_id: LegacyAccountId,
}
impl Member {
    fn bind(self, authority_id: AuthorityId) -> ReviewParticipantRef {
        ReviewParticipantRef::new(
            PrincipalRef {
                authority_id,
                principal_id: self.principal_id,
            },
            self.account_id,
        )
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Reviewer {
    member: MapOnly<Member>,
    label: String,
}

pub(crate) fn load(path: &Path) -> Result<Input, ()> {
    let bytes = crate::private_input::read(path)?;
    parse(&bytes)
}

fn parse(bytes: &[u8]) -> Result<Input, ()> {
    let input = serde_json::from_slice::<MapOnly<Input>>(bytes)
        .map_err(|_| ())?
        .0;
    if input.format_version != if input.files.is_some() { 2 } else { 1 }
        || !canonical_path(input.workspace_config.to_str().ok_or(())?)
    {
        return Err(());
    }
    Ok(input)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Files {
    root: PathBuf,
    thread_oid: u32,
    publisher_grant_id: FileGrantId,
    max_bytes: u64,
    max_files: u32,
    max_chunks: u32,
    max_grants: u32,
    uploads: MapOnly<Store>,
    journal: MapOnly<Store>,
    publications: MapOnly<Store>,
    publishers: MapOnly<Store>,
    recipients: MapOnly<Store>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Store {
    namespace: String,
    namespace_oid: u32,
    installation_id: String,
    relation_oids: Vec<u32>,
}

impl Store {
    fn bind(self) -> Result<PlatformFileNamespace, ()> {
        let id = uuid::Uuid::parse_str(&self.installation_id).map_err(|_| ())?;
        if self.installation_id != id.to_string() {
            return Err(());
        }
        Ok(PlatformFileNamespace {
            namespace: self.namespace,
            namespace_oid: self.namespace_oid,
            installation_id: id,
            relation_oids: self.relation_oids,
        })
    }
}

// Missing selects v1. A present value must be a map, never null or positional.
fn file_settings<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Files>, D::Error> {
    MapOnly::<Files>::deserialize(d).map(|value| Some(value.0))
}

impl Input {
    pub(crate) fn take_files(&mut self) -> Result<Option<PlatformReviewFiles>, ()> {
        let Some(f) = self.files.take() else {
            return Ok(None);
        };
        if !canonical_path(f.root.to_str().ok_or(())?) {
            return Err(());
        }
        Ok(Some(PlatformReviewFiles {
            root: f.root,
            thread_oid: f.thread_oid,
            publisher_grant_id: f.publisher_grant_id,
            max_bytes: f.max_bytes,
            max_files: f.max_files,
            max_chunks: f.max_chunks,
            max_grants: f.max_grants,
            uploads: f.uploads.0.bind()?,
            journal: f.journal.0.bind()?,
            publications: f.publications.0.bind()?,
            publishers: f.publishers.0.bind()?,
            recipients: f.recipients.0.bind()?,
        }))
    }

    pub(crate) fn bind(self, authority: AuthorityId) -> Result<PlatformReviewProvision, ()> {
        let ledger = self.ledger.0;
        let mut binding = [0; 64];
        if ledger.session_binding.len() != 128
            || !ledger
                .session_binding
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        {
            return Err(());
        }
        for (index, byte) in binding.iter_mut().enumerate() {
            let start = index * 2;
            *byte = u8::from_str_radix(&ledger.session_binding[start..start + 2], 16)
                .map_err(|_| ())?;
        }
        let installation = uuid::Uuid::parse_str(&ledger.installation_id).map_err(|_| ())?;
        if ledger.installation_id != installation.to_string() {
            return Err(());
        }
        let expected = PlatformReviewLedgerExpectation::new(
            &ledger.namespace,
            ledger.namespace_oid,
            ledger.namespace_owner_oid,
            ledger.relation_oids,
            ledger.relation_owner_oids,
            installation,
            ledger.max_delegations,
            binding,
        )
        .map_err(|_| ())?;
        let roster = PlatformReviewRoster::new(
            self.owner.0.bind(authority),
            self.reviewers
                .into_iter()
                .map(|MapOnly(row)| (row.member.0.bind(authority), row.label))
                .collect(),
        )
        .map_err(|_| ())?;
        let commands = self.commands.0;
        let task = self.task.0;
        let artifacts = self.artifacts.0;
        Ok(PlatformReviewProvision {
            role: commands.role,
            role_oid: commands.role_oid,
            password: commands.password,
            task: (task.relation_oids, task.relation_owner_oids),
            artifacts: (artifacts.relation_oids, artifacts.relation_owner_oids),
            threads: ledger.thread_oids,
            ledger: expected,
            roster,
            policy: self.policy.0,
        })
    }
}
