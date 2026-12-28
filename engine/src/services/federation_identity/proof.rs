//! One local observation of an explicitly selected peer's Ed25519 key possession (F2b).
//!
//! Each side creates its own challenge, exchanges the public frames, responds once, then
//! verifies the other response once. Drop either pending state to cancel. No message can
//! restore a pending state. For a dedicated encrypted connection use [tls] instead of the
//! offline exchange. Neither path authenticates an address or operator.

use super::{describe, storage, NodeFingerprint, NodeIdentityError, NodePublicIdentity};
use curve25519_dalek::edwards::CompressedEdwardsY;
use data_encoding::HEXLOWER;
use ring::{
    rand::{SecureRandom, SystemRandom},
    signature::{UnparsedPublicKey, ED25519},
};
use sha2::{Digest, Sha256};
use std::{path::Path, time::Duration};
use zeroize::Zeroizing;

pub(crate) mod message_tls;
#[path = "proof_tls.rs"]
pub mod tls;

const HEADER: &[u8; 5] = b"CXNP\x01";
const PROOF_DOMAIN: &[u8] = b"cyanrex.federation.node-proof.v1\0ed25519\0";
const COMPARISON_DOMAIN: &[u8] = b"cyanrex.federation.node-comparison.v1\0";
const LIFETIME: Duration = Duration::from_secs(30);
const KEY: std::ops::Range<usize> = 7..39;
const TARGET: std::ops::Range<usize> = 39..71;
const NONCE: std::ops::Range<usize> = 71..103;
pub const CHALLENGE_BYTES: usize = 103;
pub const RESPONSE_BYTES: usize = 64;
type Frame = [u8; CHALLENGE_BYTES];
type Result<T> = std::result::Result<T, ProofError>;

/// Static failures only. No caller input, peer bytes or storage paths are retained.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum ProofError {
    #[error("invalid node proof selection")]
    InvalidIntent,
    #[error("node challenge rejected")]
    InvalidChallenge,
    #[error("node response rejected")]
    InvalidProof,
    #[error("node verification window expired or clock unavailable")]
    Expired,
    #[error("node challenge generation failed")]
    GenerationFailed,
    #[error("node proof requires a fresh dedicated TLS channel")]
    ChannelRejected,
    #[error("node proof TLS exchange rejected")]
    InvalidRecord,
    #[error("node pairing confirmation does not match this round")]
    ConfirmationMismatch,
    #[error("node pairing approval rejected")]
    InvalidApproval,
    #[error(transparent)]
    Identity(#[from] NodeIdentityError),
}

// Use a local clock that includes suspend. No wall clock or peer timestamp is exchanged.
pub(crate) fn boot_time() -> Result<Duration> {
    let mut ts = libc::timespec {
        tv_sec: 0,
        tv_nsec: 0,
    };
    // SAFETY: ts is writable and valid for the duration of this synchronous call.
    if unsafe { libc::clock_gettime(libc::CLOCK_BOOTTIME, &mut ts) } != 0
        || ts.tv_sec < 0
        || !(0..1_000_000_000).contains(&ts.tv_nsec)
    {
        return Err(ProofError::Expired);
    }
    Ok(Duration::new(ts.tv_sec as u64, ts.tv_nsec as u32))
}

struct Window {
    started: Duration,
    last: Duration,
    lifetime: Duration,
}

impl Window {
    fn new(started: Duration, lifetime: Duration) -> Self {
        Self {
            started,
            last: started,
            lifetime,
        }
    }

    fn observe(&mut self, now: Duration) -> Result<()> {
        if now < self.last || now - self.started >= self.lifetime {
            return Err(ProofError::Expired);
        }
        self.last = now;
        Ok(())
    }
}

fn encode(
    header: &[u8; 5],
    local: &NodePublicIdentity,
    expected: &NodeFingerprint,
    protocol: u16,
    nonce: &[u8; 32],
) -> Result<Frame> {
    let mut frame = [0; CHALLENGE_BYTES];
    frame[..5].copy_from_slice(header);
    frame[5..7].copy_from_slice(&protocol.to_be_bytes());
    frame[KEY].copy_from_slice(local.public_key());
    HEXLOWER
        .decode_mut(expected.as_str().as_bytes(), &mut frame[TARGET])
        .map_err(|_| ProofError::InvalidIntent)?;
    frame[NONCE].copy_from_slice(nonce);
    Ok(frame)
}

// Only proof and pairing messages assembled by this module can reach the storage signer.
pub(super) struct Transcript(Zeroizing<Vec<u8>>);

impl Transcript {
    fn offline(signer: &Frame, recipient: &Frame) -> Self {
        Self(Zeroizing::new([PROOF_DOMAIN, signer, recipient].concat()))
    }

    pub(super) fn as_bytes(&self) -> &[u8] {
        &self.0
    }
}

enum Mode {
    Offline,
    Bound(tls::Binding),
}

/// One outstanding challenge. Only the public bytes can be copied, never the pending state.
///
/// ```compile_fail,E0382
/// use cyanrex_engine::services::federation_identity::proof::ProofChallenge;
/// fn reuse(round: ProofChallenge, path: &std::path::Path, frame: &[u8]) {
///     let _ = round.respond(path, frame);
///     let _ = round.respond(path, frame);
/// }
/// ```
#[must_use]
pub struct ProofChallenge {
    mode: Mode,
    window: Window,
    local: NodePublicIdentity,
    expected: NodeFingerprint,
    protocol: u16,
    frame: Frame,
}

impl ProofChallenge {
    /// The caller selects both the peer fingerprint and the exact compatible protocol.
    /// The selection is not approval. Discovery freshness and policy remain the caller's job.
    pub fn begin(
        local: &NodePublicIdentity,
        expected: &NodeFingerprint,
        protocol: u16,
    ) -> Result<Self> {
        Self::begin_inner(local, expected, protocol, Mode::Offline)
    }

    fn begin_inner(
        local: &NodePublicIdentity,
        expected: &NodeFingerprint,
        protocol: u16,
        mode: Mode,
    ) -> Result<Self> {
        if protocol == 0 || expected == local.fingerprint() {
            return Err(ProofError::InvalidIntent);
        }
        let mut window = Window::new(boot_time()?, LIFETIME);
        let mut nonce = [0; 32];
        SystemRandom::new()
            .fill(&mut nonce)
            .map_err(|_| ProofError::GenerationFailed)?;
        if nonce == [0; 32] {
            return Err(ProofError::GenerationFailed);
        }
        let header = match &mode {
            Mode::Offline => HEADER,
            Mode::Bound(_) => tls::HEADER,
        };
        let frame = encode(header, local, expected, protocol, &nonce)?;
        window.observe(boot_time()?)?;
        Ok(Self {
            mode,
            window,
            local: local.clone(),
            expected: expected.clone(),
            protocol,
            frame,
        })
    }

    pub fn as_bytes(&self) -> &[u8; CHALLENGE_BYTES] {
        &self.frame
    }

    fn check_peer(&self, incoming: &Frame) -> Result<NodePublicIdentity> {
        if incoming[..7] != self.frame[..7]
            || incoming[NONCE] == [0; 32]
            || incoming[NONCE] == self.frame[NONCE]
            || HEXLOWER.encode(&incoming[TARGET]) != self.local.fingerprint().as_str()
        {
            return Err(ProofError::InvalidChallenge);
        }
        let key = incoming[KEY]
            .try_into()
            .map_err(|_| ProofError::InvalidChallenge)?;
        let peer = describe(key).map_err(|_| ProofError::InvalidChallenge)?;
        if peer.fingerprint() != &self.expected
            || CompressedEdwardsY(key).decompress_nist_full().is_none()
        {
            return Err(ProofError::InvalidChallenge);
        }
        Ok(peer)
    }

    /// Bind the response to both challenges under the original local key. This method performs
    /// synchronous filesystem work. Expiry discards late output but cannot interrupt a syscall.
    pub fn respond(
        self,
        directory: &Path,
        challenge: &[u8],
    ) -> Result<(PendingVerification, [u8; RESPONSE_BYTES])> {
        self.respond_with_clock(directory, challenge, boot_time)
    }

    fn respond_with_clock(
        mut self,
        directory: &Path,
        challenge: &[u8],
        mut now: impl FnMut() -> Result<Duration>,
    ) -> Result<(PendingVerification, [u8; RESPONSE_BYTES])> {
        self.window.observe(now()?)?;
        let remote: &Frame = challenge
            .try_into()
            .map_err(|_| ProofError::InvalidChallenge)?;
        let peer = self.check_peer(remote)?;
        let (outgoing, incoming, comparison_code) = match &self.mode {
            Mode::Offline => (
                Transcript::offline(&self.frame, remote),
                Transcript::offline(remote, &self.frame),
                comparison_code(&self.frame, remote),
            ),
            Mode::Bound(binding) => binding.material(&self.frame, remote),
        };
        self.window.observe(now()?)?;
        let response = storage::sign_proof(directory, &self.local, &outgoing)?;
        let mut pending = PendingVerification {
            window: self.window,
            local: self.local,
            peer,
            protocol: self.protocol,
            incoming,
            comparison_code,
        };
        pending.window.observe(now()?)?;
        Ok((pending, response))
    }
}

// Comparison is symmetric. Signatures above are deliberately directional.
fn comparison_code(a: &Frame, b: &Frame) -> String {
    let (first, second) = if a < b { (a, b) } else { (b, a) };
    let digest = Sha256::new()
        .chain_update(COMPARISON_DOMAIN)
        .chain_update(first)
        .chain_update(second)
        .finalize();
    HEXLOWER.encode(&digest)
}

/// Keeps the original deadline and accepts at most one response, including a failed attempt.
///
/// ```compile_fail,E0382
/// use cyanrex_engine::services::federation_identity::proof::PendingVerification;
/// fn retry(round: PendingVerification, response: &[u8]) {
///     let _ = round.verify(&[]);
///     let _ = round.verify(response);
/// }
/// ```
#[must_use]
pub struct PendingVerification {
    window: Window,
    local: NodePublicIdentity,
    peer: NodePublicIdentity,
    protocol: u16,
    incoming: Transcript,
    comparison_code: String,
}

impl PendingVerification {
    /// Consume this round on success or failure. There is no second verification attempt.
    pub fn verify(self, response: &[u8]) -> Result<PeerKeyProof> {
        self.verify_with_clock(response, boot_time)
    }

    fn verify_with_clock(
        mut self,
        response: &[u8],
        mut now: impl FnMut() -> Result<Duration>,
    ) -> Result<PeerKeyProof> {
        self.window.observe(now()?)?;
        if response.len() != RESPONSE_BYTES {
            return Err(ProofError::InvalidProof);
        }
        UnparsedPublicKey::new(&ED25519, self.peer.public_key())
            .verify(self.incoming.as_bytes(), response)
            .map_err(|_| ProofError::InvalidProof)?;
        self.window.observe(now()?)?;
        Ok(PeerKeyProof {
            verified_at: self.window.last,
            local: self.local,
            peer: self.peer,
            protocol: self.protocol,
            comparison_code: self.comparison_code,
        })
    }
}

/// Historical, local evidence only. No statement about peer receipt, pairing or access.
pub struct PeerKeyProof {
    verified_at: Duration,
    local: NodePublicIdentity,
    peer: NodePublicIdentity,
    protocol: u16,
    comparison_code: String,
}

impl PeerKeyProof {
    pub fn local(&self) -> &NodePublicIdentity {
        &self.local
    }
    pub fn peer(&self) -> &NodePublicIdentity {
        &self.peer
    }
    pub fn protocol(&self) -> u16 {
        self.protocol
    }
    /// Full public round digest for independent comparison. Never use it as a credential.
    pub fn comparison_code(&self) -> &str {
        &self.comparison_code
    }
}

#[cfg(test)]
#[path = "proof_tests.rs"]
mod tests;
