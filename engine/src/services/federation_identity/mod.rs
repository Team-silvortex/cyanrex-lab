//! F2a: explicit local signing-key persistence, not pairing or an encrypted transport.
//! No secret handles, signing oracle, authority conversion, network or automatic initialization.
use super::federation_discovery::NodeFingerprint;
use ring::signature::{Ed25519KeyPair, KeyPair};
use sha2::{Digest, Sha256};
use std::path::Path;

mod filesystem;
mod storage;
#[cfg(test)]
mod tests;

const MAGIC: &[u8] = b"cyanrex.federation.node-identity.ed25519.v1\0";
const FINGERPRINT_DOMAIN: &[u8] = b"cyanrex.federation.node-fingerprint.v1\0ed25519\0";
const MAX_KEY_BYTES: usize = 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum NodeIdentityError {
    #[error("node identity storage rejected")]
    StorageRejected,
    #[error("node identity storage already occupied")]
    Occupied,
    #[error("node identity key rejected")]
    InvalidKey,
    #[error("node identity generation failed")]
    GenerationFailed,
    #[error("node identity write unconfirmed; retain storage and do not retry")]
    UnconfirmedWrite,
}

type Result<T> = std::result::Result<T, NodeIdentityError>;

/// Locally derived public metadata. Not a peer-possession proof, pairing or resource permission.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NodePublicIdentity {
    public_key: [u8; 32],
    fingerprint: NodeFingerprint,
}

impl NodePublicIdentity {
    pub fn public_key(&self) -> &[u8; 32] {
        &self.public_key
    }
    pub fn fingerprint(&self) -> &NodeFingerprint {
        &self.fingerprint
    }
}

fn public_identity(key: &Ed25519KeyPair) -> Result<NodePublicIdentity> {
    let public_key: [u8; 32] = key
        .public_key()
        .as_ref()
        .try_into()
        .map_err(|_| NodeIdentityError::InvalidKey)?;
    let mut hash = Sha256::new();
    hash.update(FINGERPRINT_DOMAIN);
    hash.update(public_key);
    let fingerprint = data_encoding::HEXLOWER
        .encode(&hash.finalize())
        .parse()
        .map_err(|_| NodeIdentityError::InvalidKey)?;
    Ok(NodePublicIdentity {
        public_key,
        fingerprint,
    })
}

fn decode(bytes: &[u8]) -> Result<NodePublicIdentity> {
    if bytes.len() > MAX_KEY_BYTES {
        return Err(NodeIdentityError::InvalidKey);
    }
    let der = bytes
        .strip_prefix(MAGIC)
        .ok_or(NodeIdentityError::InvalidKey)?;
    // Checked PKCS#8 v2 parsing verifies that its private and included public key agree.
    // ring also accepts its documented legacy v2 tag; this is not a canonical DER claim.
    let key = Ed25519KeyPair::from_pkcs8(der).map_err(|_| NodeIdentityError::InvalidKey)?;
    public_identity(&key)
}

/// Creates only in an explicitly prepared, owned 0700 directory. Never load-or-create/overwrite.
/// After reservation, any failure is uncertain and retains files for operator inspection.
/// Synchronous filesystem work has no deadline, automatic cleanup, rotation or recovery path.
pub fn create_node_identity(directory: &Path) -> Result<NodePublicIdentity> {
    storage::create(directory)
}

/// Reads one existing private identity without repairing permissions or creating any files.
pub fn read_node_identity(directory: &Path) -> Result<NodePublicIdentity> {
    storage::read(directory)
}
