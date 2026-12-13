//! F2e: explicit decisions in one local identity directory. No delivery or resource grants.
//! Each operator makes and saves a separate decision. A snapshot is never a live permission.
use super::{
    proof::tls::{approval::MutualApproval, TlsPeerProof},
    storage::registry,
    NodeFingerprint, NodePublicIdentity,
};
use std::path::Path;

#[path = "pairing_format.rs"]
pub(super) mod format;

pub const MAX_PEERS: usize = 256;
pub const MAX_LOCAL_ROTATIONS: usize = 32;

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum PairingError {
    #[error("local identity directory busy")]
    Busy,
    #[error("pairing storage rejected or unavailable")]
    Storage,
    #[error("pairing registry already initialized")]
    Occupied,
    #[error("pairing registry not initialized")]
    Uninitialized,
    #[error("pairing snapshot changed")]
    Stale,
    #[error("local identity mismatch")]
    Identity,
    #[error("peer key or state conflict")]
    Conflict,
    #[error("node protocol mismatch")]
    Protocol,
    #[error("node proof or approval expired")]
    Expired,
    #[error("local pairing history full")]
    Capacity,
    #[error("node key generation failed")]
    Generation,
    #[error("pairing write unconfirmed; retain all files and do not retry")]
    UnconfirmedWrite,
}
pub(super) type Result<T> = std::result::Result<T, PairingError>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PeerState {
    Active,
    /// The local key changed. The existing peer must approve the new identity.
    NeedsApproval,
    /// Terminal. A replacement was explicitly accepted.
    Rotated,
    /// Terminal. No remote signature is needed to revoke a peer locally.
    Revoked,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PeerRecord {
    identity: NodePublicIdentity,
    protocol: u16,
    state: PeerState,
    successor: Option<NodeFingerprint>,
}

impl PeerRecord {
    pub fn identity(&self) -> &NodePublicIdentity {
        &self.identity
    }
    pub fn protocol(&self) -> u16 {
        self.protocol
    }
    pub fn state(&self) -> PeerState {
        self.state
    }
    pub fn successor(&self) -> Option<&NodeFingerprint> {
        self.successor.as_ref()
    }
}

/// Snapshot of one local registry. Writes compare the entire expected snapshot under lock.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Pairings {
    registry_id: [u8; 16],
    revision: u64,
    local: NodePublicIdentity,
    retired: Vec<NodePublicIdentity>,
    peers: Vec<PeerRecord>,
}

impl Pairings {
    /// Only for an existing identity, never implicit on read or on a storage failure.
    pub fn initialize(directory: &Path, expected_local: &NodeFingerprint) -> Result<Self> {
        registry::initialize(directory, expected_local)
    }

    pub fn read(directory: &Path) -> Result<Self> {
        registry::read(directory)
    }
    pub fn local(&self) -> &NodePublicIdentity {
        &self.local
    }
    pub fn revision(&self) -> u64 {
        self.revision
    }
    pub fn retired_local_keys(&self) -> &[NodePublicIdentity] {
        &self.retired
    }
    pub fn peers(&self) -> &[PeerRecord] {
        &self.peers
    }
    pub fn find(&self, pin: &NodeFingerprint) -> Option<&PeerRecord> {
        self.peers
            .iter()
            .find(|entry| entry.identity.fingerprint() == pin)
    }

    /// Consume a fresh TLS proof and consult current storage, never an earlier list result.
    /// Success describes this observation only. The proof connection has already ended.
    pub fn verify_peer(directory: &Path, proof: TlsPeerProof) -> Result<()> {
        let book = Self::read(directory)?;
        proof.check_fresh().map_err(|_| PairingError::Expired)?;
        if proof.local() != &book.local {
            return Err(PairingError::Identity);
        }
        let peer = book
            .find(proof.peer().fingerprint())
            .ok_or(PairingError::Conflict)?;
        if peer.state != PeerState::Active || peer.identity() != proof.peer() {
            return Err(PairingError::Conflict);
        }
        if peer.protocol != proof.protocol() {
            return Err(PairingError::Protocol);
        }
        Ok(())
    }

    /// Register a new peer, or approve the same peer again after local rotation.
    ///
    /// ```compile_fail,E0308
    /// use cyanrex_engine::services::federation_identity::{pairing::Pairings, proof::tls::TlsPeerProof};
    /// fn without_consent(book: Pairings, dir: &std::path::Path, proof: TlsPeerProof) {
    ///     let _ = book.pair(dir, proof);
    /// }
    /// ```
    pub fn pair(&self, directory: &Path, approval: MutualApproval) -> Result<Self> {
        self.approved_update(directory, None, approval)
    }

    /// Explicit operator-directed replacement, not a claim of continuity by the old key.
    /// Check both the old selection and the new peer out of band before calling.
    pub fn rotate_peer_key(
        &self,
        directory: &Path,
        old: &NodeFingerprint,
        approval: MutualApproval,
    ) -> Result<Self> {
        self.approved_update(directory, Some(old), approval)
    }

    fn approved_update(
        &self,
        directory: &Path,
        old: Option<&NodeFingerprint>,
        mut approval: MutualApproval,
    ) -> Result<Self> {
        if approval.local() != &self.local {
            return Err(PairingError::Identity);
        }
        let mut next = self.clone();
        let peer = approval.peer();
        let pin = peer.fingerprint();
        let protocol = approval.protocol();
        match (old, self.find(pin)) {
            (Some(previous), None) => {
                next.retire(previous, Some((pin, protocol)))?;
                next.add(peer.clone(), protocol)?;
            }
            (None, None) => next.add(peer.clone(), protocol)?,
            (None, Some(entry)) if entry.state == PeerState::NeedsApproval => {
                if protocol < entry.protocol {
                    return Err(PairingError::Protocol);
                }
                let record = next.record_mut(pin)?;
                record.state = PeerState::Active;
                record.protocol = protocol;
            }
            _ => return Err(PairingError::Conflict),
        }
        registry::update(directory, self, next, || {
            approval.check_fresh().map_err(|_| PairingError::Expired)
        })
    }

    pub fn revoke(&self, directory: &Path, peer: &NodeFingerprint) -> Result<Self> {
        let mut next = self.clone();
        next.retire(peer, None)?;
        registry::update(directory, self, next, || Ok(()))
    }

    /// Generate a fresh key locally. No import, key overwrite or automatic transfer of trust.
    pub fn rotate_local_key(&self, directory: &Path) -> Result<Self> {
        if self.retired.len() == MAX_LOCAL_ROTATIONS {
            return Err(PairingError::Capacity);
        }
        registry::rotate_local(directory, self)
    }

    pub(super) fn empty(local: NodePublicIdentity, registry_id: [u8; 16]) -> Self {
        Self {
            registry_id,
            revision: 0,
            local,
            retired: Vec::new(),
            peers: Vec::new(),
        }
    }

    pub(super) fn replace_local(&mut self, identity: NodePublicIdentity) -> Result<()> {
        self.require_unused(identity.fingerprint())?;
        self.retired
            .push(std::mem::replace(&mut self.local, identity));
        for peer in &mut self.peers {
            if peer.state == PeerState::Active {
                peer.state = PeerState::NeedsApproval;
            }
        }
        Ok(())
    }

    pub(super) fn advance(&mut self) -> Result<()> {
        self.revision = self.revision.checked_add(1).ok_or(PairingError::Capacity)?;
        Ok(())
    }

    fn require_unused(&self, pin: &NodeFingerprint) -> Result<()> {
        if pin == self.local.fingerprint()
            || self.find(pin).is_some()
            || self.retired.iter().any(|id| id.fingerprint() == pin)
        {
            return Err(PairingError::Conflict);
        }
        Ok(())
    }

    fn add(&mut self, identity: NodePublicIdentity, protocol: u16) -> Result<()> {
        self.require_unused(identity.fingerprint())?;
        if self.peers.len() == MAX_PEERS {
            return Err(PairingError::Capacity);
        }
        self.peers.push(PeerRecord {
            identity,
            protocol,
            state: PeerState::Active,
            successor: None,
        });
        Ok(())
    }

    fn record_mut(&mut self, pin: &NodeFingerprint) -> Result<&mut PeerRecord> {
        self.peers
            .iter_mut()
            .find(|entry| entry.identity.fingerprint() == pin)
            .ok_or(PairingError::Conflict)
    }

    fn retire(
        &mut self,
        pin: &NodeFingerprint,
        replacement: Option<(&NodeFingerprint, u16)>,
    ) -> Result<()> {
        let record = self.record_mut(pin)?;
        if !matches!(record.state, PeerState::Active | PeerState::NeedsApproval) {
            return Err(PairingError::Conflict);
        }
        if let Some((next, protocol)) = replacement {
            if protocol < record.protocol {
                return Err(PairingError::Protocol);
            }
            record.state = PeerState::Rotated;
            record.successor = Some(next.clone());
        } else {
            record.state = PeerState::Revoked;
        }
        Ok(())
    }
}

#[cfg(test)]
#[path = "pairing_tests.rs"]
mod tests;
