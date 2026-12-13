//! F2d: explicit, bilateral pairing approval after a completed dedicated TLS proof.
//! The host closes that transport and conveys each detached signature separately.
//! A local result has no registry, delivery, user authentication or access semantics.
use super::{
    super::{storage, NodeIdentityError},
    boot_time, NodeFingerprint, NodePublicIdentity, ProofError, Result, TlsPeerProof, Transcript,
    Window,
};
use ring::signature::{UnparsedPublicKey, ED25519};
use std::{path::Path, time::Duration};
use zeroize::Zeroizing;

const DOMAIN: &[u8] = b"cyanrex.federation.pairing-approval.v1\0ed25519\0";
/// A local upper bound shared by operator review, signing and accepting the peer signature.
pub const APPROVAL_LIFETIME: Duration = Duration::from_secs(120);
pub const APPROVAL_BYTES: usize = 64;

// Always reconstruct the message from the completed round. Only the signature is exchanged.
fn message(
    proof: &TlsPeerProof,
    signer: &NodePublicIdentity,
    recipient: &NodePublicIdentity,
) -> Transcript {
    Transcript(Zeroizing::new(
        [
            DOMAIN,
            &proof.protocol().to_be_bytes(),
            signer.public_key(),
            recipient.public_key(),
            proof.comparison_code().as_bytes(),
        ]
        .concat(),
    ))
}

impl TlsPeerProof {
    /// Consume a negative decision without reading storage or sending a signed message.
    ///
    /// ```compile_fail,E0382
    /// use cyanrex_engine::services::federation_identity::proof::tls::TlsPeerProof;
    /// fn change_decision(proof: TlsPeerProof) {
    ///     proof.decline();
    ///     proof.decline();
    /// }
    /// ```
    pub fn decline(self) {}

    /// Only call after an explicit operator decision. The host must compare the full code
    /// via an independent trusted channel and supply the actual selection reviewed.
    /// Calling this automatically with the fields of this proof would bypass human review.
    ///
    /// ```compile_fail,E0599
    /// use cyanrex_engine::services::federation_identity::proof::PeerKeyProof;
    /// fn offline(proof: PeerKeyProof, path: &std::path::Path, code: &str) {
    ///     let pin = proof.peer().fingerprint().clone();
    ///     let _ = proof.approve(path, &pin, 3, code);
    /// }
    /// ```
    pub fn approve<'a>(
        self,
        directory: &'a Path,
        expected_peer: &NodeFingerprint,
        protocol: u16,
        compared_code: &str,
    ) -> Result<(PendingApproval<'a>, [u8; APPROVAL_BYTES])> {
        self.approve_with_clock(directory, expected_peer, protocol, compared_code, boot_time)
    }

    fn approve_with_clock<'a>(
        self,
        directory: &'a Path,
        expected_peer: &NodeFingerprint,
        protocol: u16,
        compared_code: &str,
        mut now: impl FnMut() -> Result<Duration>,
    ) -> Result<(PendingApproval<'a>, [u8; APPROVAL_BYTES])> {
        let mut window = Window::new(self.0.verified_at, APPROVAL_LIFETIME);
        window.observe(now()?)?;
        if expected_peer != self.peer().fingerprint()
            || protocol != self.protocol()
            || compared_code != self.comparison_code()
        {
            return Err(ProofError::ConfirmationMismatch);
        }
        let outgoing = message(&self, self.local(), self.peer());
        let signature = storage::sign_proof(directory, self.local(), &outgoing)?;
        window.observe(now()?)?;
        Ok((
            PendingApproval {
                directory,
                proof: self,
                window,
            },
            signature,
        ))
    }
}

/// Only a positive local decision can wait for one peer signature.
/// Dropping this state stops local processing but cannot retract a signature already sent.
#[must_use]
pub struct PendingApproval<'a> {
    directory: &'a Path,
    proof: TlsPeerProof,
    window: Window,
}

impl PendingApproval<'_> {
    /// A malformed, missing, late or invalid response consumes the attempt too.
    ///
    /// ```compile_fail,E0382
    /// use cyanrex_engine::services::federation_identity::proof::tls::approval::PendingApproval;
    /// fn retry(waiting: PendingApproval<'_>, signature: &[u8]) {
    ///     let _ = waiting.verify(&[]);
    ///     let _ = waiting.verify(signature);
    /// }
    /// ```
    pub fn verify(self, peer_signature: &[u8]) -> Result<MutualApproval> {
        self.verify_with_clock(peer_signature, boot_time)
    }

    fn verify_with_clock(
        mut self,
        peer_signature: &[u8],
        mut now: impl FnMut() -> Result<Duration>,
    ) -> Result<MutualApproval> {
        self.window.observe(now()?)?;
        if peer_signature.len() != APPROVAL_BYTES {
            return Err(ProofError::InvalidApproval);
        }
        let incoming = message(&self.proof, self.proof.peer(), self.proof.local());
        UnparsedPublicKey::new(&ED25519, self.proof.peer().public_key())
            .verify(incoming.as_bytes(), peer_signature)
            .map_err(|_| ProofError::InvalidApproval)?;
        // The operator may have replaced or disabled the local key while awaiting the peer.
        if &storage::read(self.directory)? != self.proof.local() {
            return Err(NodeIdentityError::InvalidKey.into());
        }
        self.window.observe(now()?)?;
        Ok(MutualApproval(self.proof, self.window))
    }
}

/// Historical evidence of two decisions for this round. The peer may never have received ours.
#[must_use]
pub struct MutualApproval(TlsPeerProof, Window);

impl MutualApproval {
    // Saving a decision cannot extend the original operator confirmation window.
    pub(in crate::services::federation_identity) fn check_fresh(&mut self) -> Result<()> {
        self.1.observe(boot_time()?)
    }

    pub fn local(&self) -> &NodePublicIdentity {
        self.0.local()
    }
    pub fn peer(&self) -> &NodePublicIdentity {
        self.0.peer()
    }
    pub fn protocol(&self) -> u16 {
        self.0.protocol()
    }
    pub fn comparison_code(&self) -> &str {
        self.0.comparison_code()
    }
}

#[cfg(test)]
#[path = "proof_approval_tests.rs"]
mod tests;
