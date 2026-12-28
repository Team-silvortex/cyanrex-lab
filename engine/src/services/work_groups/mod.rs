//! Independent, bounded, single-writer group ledger. The caller owns an exclusive storage
//! handle for the entire lifetime of this service. No grant is inferred from an account,
//! a paired device, another group, a document checksum or a previous challenge.
pub mod exchange;
mod proof;
mod rules;

use crate::models::collaboration::{
    group::{Action, Request, WorkKey},
    AuthorityId, EventId, WorkspaceId,
};
use data_encoding::HEXLOWER;
use proof::Challenges;
pub use proof::{Challenge, Signed};
use rules::{Book, Context, Group};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::time::{SystemTime, UNIX_EPOCH};

pub const MAX_BYTES: usize = 20 * 1024 * 1024;
const MAX_ENTRIES: usize = 6144;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    Invalid,
    Proof,
    Denied,
    Stale,
    Full,
    Busy,
    Unavailable,
    Unknown,
}
type Result<T> = std::result::Result<T, Error>;

#[derive(Debug)]
pub struct StorageError;

/// The install operation is create-only. Success requires sync and byte-for-byte
/// verification of the published value. Any uncertain write poisons the live service.
pub trait Journal {
    fn load(&mut self) -> std::result::Result<Vec<u8>, StorageError>;
    fn check(&self) -> std::result::Result<(), StorageError>;
    fn save(&mut self, bytes: &[u8], create: bool) -> std::result::Result<(), StorageError>;
}

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub authority: AuthorityId,
    pub origin: String,
    pub founder: WorkKey,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    at: u64,
    proof: Signed,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Ledger {
    schema_version: u8,
    config: Config,
    entries: Vec<Entry>,
}

// Only the last authorized trial per immutable archive is live (at most 16 × 32).
// A restart loses unconfirmed reads. Signed confirmations survive journal replay.
#[derive(PartialEq)]
struct Trial {
    offer: EventId,
    term: EventId,
    token: EventId,
}

pub struct Service<J> {
    exchange: Option<exchange::Desk>,
    trials: BTreeMap<(WorkspaceId, EventId), Trial>,
    journal: J,
    ledger: Ledger,
    challenges: Challenges,
    book: Book,
    failed: bool,
    last_time: u64,
}

fn digest(bytes: &[u8]) -> String {
    HEXLOWER.encode(&Sha256::digest(bytes))
}

impl Ledger {
    fn encode(&self) -> Result<Vec<u8>> {
        let mut bytes = vec![0; 65];
        serde_json::to_writer(&mut bytes, self).map_err(|_| Error::Unavailable)?;
        let checksum = digest(&bytes[65..]);
        bytes[..64].copy_from_slice(checksum.as_bytes());
        bytes[64] = b'\n';
        Ok(bytes)
    }
    fn decode(bytes: &[u8], expected: &Config) -> Result<Self> {
        if bytes.len() > MAX_BYTES
            || bytes.len() <= 65
            || bytes[64] != b'\n'
            || digest(&bytes[65..]).as_bytes() != &bytes[..64]
        {
            return Err(Error::Unavailable);
        }
        let ledger: Ledger =
            serde_json::from_slice(&bytes[65..]).map_err(|_| Error::Unavailable)?;
        if ledger.schema_version != 1
            || &ledger.config != expected
            || ledger.entries.len() > MAX_ENTRIES
            || ledger.encode()? != bytes
        {
            return Err(Error::Unavailable);
        }
        Ok(ledger)
    }
}

struct Pending {
    scope: Context,
    group: Group,
    digest: String,
    cleanup: bool,
}
impl Book {
    fn prepare_write(&self, config: &Config, entry: &Entry, request: Request) -> Result<Pending> {
        let Request::Change {
            operation,
            group,
            term,
            audience,
            action,
        } = request
        else {
            return Err(Error::Invalid);
        };
        if matches!(&action,Action::Quote{source,..} if source.authority == config.authority) {
            return Err(Error::Invalid);
        }
        let scope = Context {
            actor: entry.proof.actor,
            operation,
            group,
            term,
            audience,
            now: entry.at,
        };
        // Reserve the last part of the ledger for reducing access. A full discussion or
        // maliciously large document must not lock out removals or withdrawals.
        let cleanup = matches!(
            action,
            Action::Leave {}
                | Action::Remove { .. }
                | Action::CancelInvite { .. }
                | Action::Decline { .. }
                | Action::Withdraw { .. }
                | Action::CancelOffer { .. }
                | Action::Attest { .. }
                | Action::Accept { .. }
        );
        if cleanup {
            // Including JSON whitespace. At most 32 recipients + invitations, 32 mandates
            // and one in-progress handover with up to 32 checks per group can remain
            // when the ordinary quota is exhausted. A *new* offer requires ordinary space.
            let max = if matches!(action, Action::Accept { .. }) {
                8192
            } else {
                512
            };
            if entry.proof.payload.len() > max {
                return Err(Error::Invalid);
            }
        }
        let group = self.prepare(config.founder, scope, action)?;
        if self.receipts.contains_key(&operation) {
            return Err(Error::Stale);
        }
        Ok(Pending {
            scope,
            group,
            digest: digest(entry.proof.payload.as_bytes()),
            cleanup,
        })
    }
    fn publish(&mut self, p: Pending) {
        self.receipts
            .insert(p.scope.operation, (p.scope.actor, p.digest));
        self.groups.insert(p.scope.group, p.group);
    }
    fn room(&self, id: WorkspaceId) -> Result<&Group> {
        self.groups.get(&id).ok_or(Error::Denied)
    }

    fn receipt(&self, actor: WorkKey, operation: EventId, hash: &str) -> Result<Value> {
        if hash.len() != 64 || HEXLOWER.decode(hash.as_bytes()).is_err() {
            return Err(Error::Invalid);
        }
        let matched = self
            .receipts
            .get(&operation)
            .is_some_and(|(key, d)| *key == actor && d == hash);
        Ok(
            json!({"operation":operation,"digest":hash,"result":if matched {"committed"} else {"unknown"}}),
        )
    }
}

fn now() -> Result<u64> {
    Ok(SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| Error::Unavailable)?
        .as_secs())
}

impl<J: Journal> Service<J> {
    pub fn initialize(config: Config, mut journal: J) -> Result<()> {
        let bytes = Ledger {
            schema_version: 1,
            config,
            entries: vec![],
        }
        .encode()?;
        journal.save(&bytes, true).map_err(|_| Error::Unavailable)
    }
    pub fn open(config: Config, mut journal: J) -> Result<Self> {
        let bytes = journal.load().map_err(|_| Error::Unavailable)?;
        let ledger = Ledger::decode(&bytes, &config)?;
        let mut book = Book::default();
        let mut last_time = 0;
        let current = now()?;
        for entry in &ledger.entries {
            if entry.at < last_time || entry.at > current {
                return Err(Error::Unavailable);
            }
            let request = entry
                .proof
                .verify(&config)
                .map_err(|_| Error::Unavailable)?;
            let plan = book
                .prepare_write(&config, entry, request)
                .map_err(|_| Error::Unavailable)?;
            book.publish(plan);
            last_time = entry.at;
        }
        journal.check().map_err(|_| Error::Unavailable)?;
        Ok(Self {
            journal,
            ledger,
            challenges: Challenges::default(),
            trials: BTreeMap::new(),
            exchange: None,
            book,
            failed: false,
            last_time,
        })
    }
    fn check(&mut self) -> Result<()> {
        if self.failed || self.journal.check().is_err() {
            self.failed = true;
            return Err(Error::Unavailable);
        }
        Ok(())
    }
    pub fn challenge(&mut self, actor: WorkKey) -> Result<Challenge> {
        self.check()?;
        self.challenges.issue(&self.ledger.config, actor)
    }
    pub fn apply(&mut self, proof: Signed) -> Result<Value> {
        self.check()?;
        self.challenges.consume(&proof)?;
        let actor = proof.actor;
        let request = proof.verify(&self.ledger.config)?;
        let at = now()?;
        if at < self.last_time {
            return Err(Error::Unavailable);
        }
        self.last_time = at;
        let response = match request {
            Request::Home {} => self.book.home(actor, self.ledger.config.founder, at),
            Request::Open { group } => {
                let room = self.book.room(group)?;
                let mut data = room.open(actor, at)?;
                if self
                    .exchange
                    .as_ref()
                    .is_some_and(|d| d.visible(room, actor, group, at))
                {
                    data["exchange"] = json!(true);
                }
                Ok(data)
            }
            Request::Exchange { .. } => self.exchange_step(actor, at, request),
            Request::Sync {
                group,
                term,
                version,
                after,
            } => self
                .book
                .room(group)?
                .sync(actor, term, &version, after, at),
            Request::Read {
                group,
                term,
                archive,
            } => {
                let room = self.book.room(group)?;
                let mut response = room.read(actor, term, archive, at)?;
                let trial = if let Some(offer) = room.trial_for(term, archive, at) {
                    let token = uuid::Uuid::new_v4()
                        .try_into()
                        .map_err(|_| Error::Unavailable)?;
                    self.trials
                        .insert((group, archive), Trial { offer, term, token });
                    Some(token)
                } else {
                    None
                };
                response["trial"] = json!(trial);
                Ok(response)
            }
            Request::Receipt { operation, digest } => self.book.receipt(actor, operation, &digest),
            Request::Change { .. } => return self.commit(Entry { at, proof }, request),
        };
        self.check()?;
        response
    }
    fn commit(&mut self, entry: Entry, request: Request) -> Result<Value> {
        if let Request::Change {
            group,
            term: Some(term),
            action:
                Action::Attest {
                    offer,
                    archive,
                    trial,
                    ..
                },
            ..
        } = &request
        {
            let expected = Trial {
                offer: *offer,
                term: *term,
                token: *trial,
            };
            if self.trials.get(&(*group, *archive)) != Some(&expected) {
                return Err(Error::Stale);
            }
        }
        let approval = self.approval(entry.proof.actor, entry.at, &request)?;
        let plan = self
            .book
            .prepare_write(&self.ledger.config, &entry, request)?;
        let count = self.ledger.entries.len();
        if count >= MAX_ENTRIES || !plan.cleanup && count >= 4096 {
            return Err(Error::Full);
        }
        self.ledger.entries.push(entry);
        let encoded = self.ledger.encode();
        let bytes = match encoded {
            Ok(bytes)
                if bytes.len() <= MAX_BYTES
                    && (plan.cleanup || bytes.len() <= 16 * 1024 * 1024) =>
            {
                bytes
            }
            other => {
                self.ledger.entries.pop();
                other?;
                return Err(Error::Full);
            }
        };
        if let Err(e) = self.check().and_then(|()| self.recheck(&approval)) {
            self.ledger.entries.pop();
            return Err(e);
        }
        if self.journal.save(&bytes, false).is_err() || self.journal.check().is_err() {
            self.failed = true;
            return Err(Error::Unknown);
        }
        let result =
            json!({"operation":plan.scope.operation,"digest":plan.digest,"result":"committed"});
        let scope = plan.scope;
        self.book.publish(plan);
        self.after_publish(scope, approval);
        Ok(result)
    }
}
