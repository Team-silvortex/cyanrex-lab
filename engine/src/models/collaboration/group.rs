//! Work keys are portable. Group, operation and membership references are local to one
//! authority. Parsing a work key or holding an invitation is not a membership check.
use super::{AuthorityId, ContractError, EventId, WorkspaceId};
use curve25519_dalek::edwards::CompressedEdwardsY;
use data_encoding::HEXLOWER;
use serde::{Deserialize, Serialize};
use std::str::FromStr;

/// The entire public key is the identifier. Labels and short display hints never select a key.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct WorkKey([u8; 32]);

impl WorkKey {
    pub fn bytes(&self) -> &[u8; 32] {
        &self.0
    }
}

impl FromStr for WorkKey {
    type Err = ContractError;
    fn from_str(input: &str) -> Result<Self, Self::Err> {
        let error = ContractError("invalid work key");
        if input.len() != 64 {
            return Err(error);
        }
        let mut bytes = [0; 32];
        HEXLOWER
            .decode_mut(input.as_bytes(), &mut bytes)
            .map_err(|_| error.clone())?;
        if CompressedEdwardsY(bytes).decompress_nist_full().is_none() {
            return Err(error);
        }
        Ok(Self(bytes))
    }
}
impl TryFrom<String> for WorkKey {
    type Error = ContractError;
    fn try_from(input: String) -> Result<Self, Self::Error> {
        input.parse()
    }
}
impl From<WorkKey> for String {
    fn from(key: WorkKey) -> Self {
        HEXLOWER.encode(&key.0)
    }
}

/// New term and invitation references are the distinct operation IDs of their creation.
/// All requests, including reads, are signed. There is no client supplied role.
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Request {
    Home {},
    Open {
        group: WorkspaceId,
    },
    Sync {
        group: WorkspaceId,
        term: EventId,
        version: String,
        after: Option<EventId>,
    },
    Read {
        group: WorkspaceId,
        term: EventId,
        archive: EventId,
    },
    Exchange {
        group: WorkspaceId,
        term: EventId,
        audience: u32,
        viewer: EventId,
        step: Step,
    },
    Receipt {
        operation: EventId,
        digest: String,
    },
    Change {
        operation: EventId,
        group: WorkspaceId,
        term: Option<EventId>,
        audience: u32,
        action: Action,
    },
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Action {
    Create {
        name: String,
        alias: String,
    },
    Invite {
        recipient: WorkKey,
    },
    CancelInvite {
        invitation: EventId,
    },
    Join {
        invitation: EventId,
        alias: String,
    },
    Decline {
        invitation: EventId,
    },
    Leave {},
    Remove {
        target: EventId,
    },
    Post {
        text: String,
        mandate: Option<EventId>,
    },
    Quote {
        source: QuoteSource,
        text: String,
        viewer: EventId,
        version: EventId,
    },
    Delegate {
        target: EventId,
    },
    Withdraw {
        mandate: EventId,
    },
    Deliver {
        copy: TextCopy,
    },
    Offer {
        target: EventId,
        archives: Vec<EventId>,
    },
    CancelOffer {
        offer: EventId,
    },
    Attest {
        offer: EventId,
        archive: EventId,
        trial: EventId,
        checksum: String,
    },
    Accept {
        offer: EventId,
        verified: Vec<Verified>,
    },
}

/// Only the local host can bind a tuple to a live, approved preview.
#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct QuoteSource {
    pub authority: AuthorityId,
    pub group: WorkspaceId,
    pub message: EventId,
}

/// The browser can choose one existing post. There is no address or payload input.
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Step {
    View {},
    Start { version: EventId },
    End { connection: EventId },
    Offer { version: EventId, message: EventId },
    Lookup { version: EventId, message: EventId },
    Allow { version: EventId },
    Decline { version: EventId },
    Send { version: EventId },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Verified {
    pub archive: EventId,
    pub checksum: String,
}

/// Mirrors the portable personal draft handoff. The checksum identifies one exact copy,
/// not the author of the original document. The verified sender attests to this delivery.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TextCopy {
    pub format: String,
    pub version: u8,
    pub revision: u64,
    pub filename: String,
    pub language: String,
    pub text: String,
    pub checksum: String,
}
