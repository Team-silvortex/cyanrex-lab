//! F2c: one key proof on an owned, dedicated rustls connection. No socket or TLS policy setup.
//! Only ciphertext crosses this API. Drop the round and close the underlying transport on
//! cancellation or failure. Never reuse the transport, including after successful completion.

use super::{
    boot_time, Frame, Mode, NodeFingerprint, NodePublicIdentity, PeerKeyProof, PendingVerification,
    ProofChallenge, ProofError, Result, Transcript, Window, CHALLENGE_BYTES, RESPONSE_BYTES,
};
use data_encoding::HEXLOWER;
use rustls::{Connection, HandshakeKind, ProtocolVersion};
use sha2::{Digest, Sha256};
use std::{
    io::{ErrorKind, Read, Write},
    path::Path,
};
use zeroize::Zeroizing;

#[path = "proof_approval.rs"]
pub mod approval;

pub const ALPN: &[u8] = b"cyanrex-node-proof/2";
/// Total ciphertext ceiling per direction after the handshake, including close_notify.
pub const MAX_TLS_BYTES: usize = 8192;
pub(super) const HEADER: &[u8; 5] = b"CXNP\x02";
const PROOF_DOMAIN: &[u8] = b"cyanrex.federation.node-proof.v2\0ed25519\0";
const COMPARISON_DOMAIN: &[u8] = b"cyanrex.federation.node-comparison.v2\0";
const PAYLOAD_BYTES: usize = CHALLENGE_BYTES + RESPONSE_BYTES;

pub(super) struct Binding {
    client: bool,
    exporter: Zeroizing<[u8; 32]>,
}

impl Binding {
    fn new(connection: &mut Connection) -> Result<Self> {
        use ProofError::ChannelRejected;
        if connection.is_handshaking()
            || connection.protocol_version() != Some(ProtocolVersion::TLSv1_3)
            || connection.alpn_protocol() != Some(ALPN)
            || !matches!(
                connection.handshake_kind(),
                Some(HandshakeKind::Full | HandshakeKind::FullWithHelloRetryRequest)
            )
        {
            return Err(ChannelRejected);
        }
        let state = connection
            .process_new_packets()
            .map_err(|_| ChannelRejected)?;
        if state.peer_has_closed()
            || connection.wants_write()
            || !matches!(connection.reader().into_first_chunk(), Err(e) if e.kind() == ErrorKind::WouldBlock)
        {
            return Err(ChannelRejected);
        }
        // RFC 9266 §2. No early exporter, caller-supplied bytes or offline fallback.
        let exporter = connection
            .export_keying_material(
                Zeroizing::new([0; 32]),
                b"EXPORTER-Channel-Binding",
                Some(b""),
            )
            .map_err(|_| ChannelRejected)?;
        Ok(Self {
            client: matches!(connection, Connection::Client(_)),
            exporter,
        })
    }

    pub(super) fn material(
        &self,
        local: &Frame,
        remote: &Frame,
    ) -> (Transcript, Transcript, String) {
        let (client, server) = if self.client {
            (local, remote)
        } else {
            (remote, local)
        };
        let response = |role: u8, signer: &Frame, recipient: &Frame| {
            Transcript(Zeroizing::new(
                [PROOF_DOMAIN, &[role], &self.exporter[..], signer, recipient].concat(),
            ))
        };
        let from_client = response(b'C', client, server);
        let from_server = response(b'S', server, client);
        let digest = Sha256::new()
            .chain_update(COMPARISON_DOMAIN)
            .chain_update(&self.exporter[..])
            .chain_update(client)
            .chain_update(server)
            .finalize();
        let code = HEXLOWER.encode(&digest);
        if self.client {
            (from_client, from_server, code)
        } else {
            (from_server, from_client, code)
        }
    }
}

/// Output is local evidence for this closed channel only. It grants no permission and
/// does not prove delivery of our own response or acceptance by the operator.
pub struct TlsPeerProof(PeerKeyProof);

impl TlsPeerProof {
    pub(in crate::services::federation_identity) fn check_fresh(&self) -> super::Result<()> {
        super::Window::new(self.0.verified_at, super::LIFETIME).observe(super::boot_time()?)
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

#[must_use]
pub enum Progress<'a> {
    More(TlsProof<'a>),
    Complete(TlsPeerProof),
}

enum Phase {
    Challenge(ProofChallenge),
    Reply(PendingVerification),
}

impl Phase {
    fn window(&mut self) -> &mut Window {
        match self {
            Self::Challenge(value) => &mut value.window,
            Self::Reply(value) => &mut value.window,
        }
    }
}

struct Round<'a> {
    phase: Phase,
    directory: &'a Path,
    channel: Channel,
}

/// Pending states cannot be cloned, exported, or detached from their TLS connection.
///
/// ```compile_fail,E0382
/// use cyanrex_engine::services::federation_identity::proof::tls::TlsProof;
/// fn replay(round: TlsProof<'_>, input: &[u8]) {
///     let _ = round.receive(input);
///     let _ = round.receive(input);
/// }
/// ```
#[must_use]
pub struct TlsProof<'a>(Box<Round<'a>>);

impl<'a> TlsProof<'a> {
    /// Supply a newly handshaken, dedicated connection at a TLS record boundary with all
    /// handshake output drained. Keep any read-ahead proof bytes outside rustls for receive.
    /// The host owns certificate validation, trusted endpoints and handshake deadlines.
    /// Forward the returned ciphertext to the peer on the same transport.
    pub fn begin(
        mut connection: Connection,
        directory: &'a Path,
        local: &NodePublicIdentity,
        expected: &NodeFingerprint,
        protocol: u16,
    ) -> Result<(Self, Vec<u8>)> {
        let binding = Binding::new(&mut connection)?;
        let mut challenge =
            ProofChallenge::begin_inner(local, expected, protocol, Mode::Bound(binding))?;
        let mut channel = Channel::new(connection);
        channel.send(challenge.as_bytes())?;
        let output = channel.drain()?;
        challenge.window.observe(boot_time()?)?;
        Ok((
            Self(Box::new(Round {
                phase: Phase::Challenge(challenge),
                directory,
                channel,
            })),
            output,
        ))
    }

    /// Accept the next nonempty ciphertext fragment. Empty input is premature EOF.
    /// Forward every returned record in order. On More, continue reading even after a local
    /// close_notify. On Complete, send any last output then close the transport. On failure
    /// or cancellation close immediately. There is no retry or continuation after failure.
    pub fn receive(self, input: &[u8]) -> Result<(Progress<'a>, Vec<u8>)> {
        use ProofError::InvalidRecord;
        let mut round = self.0;
        round.phase.window().observe(boot_time()?)?;
        let channel = &mut round.channel;
        let closed = channel.ingest(input)?;
        if closed && channel.received != PAYLOAD_BYTES {
            return Err(InvalidRecord);
        }
        let output = match round.phase {
            Phase::Challenge(challenge) if channel.received >= CHALLENGE_BYTES => {
                let (pending, reply) =
                    challenge.respond(round.directory, &channel.plain[..CHALLENGE_BYTES])?;
                round.phase = Phase::Reply(pending);
                channel.send(&reply)?;
                channel.close_output()?
            }
            _ => channel.drain()?,
        };
        if closed {
            let Phase::Reply(pending) = round.phase else {
                return Err(InvalidRecord);
            };
            let proof = pending.verify(&channel.plain[CHALLENGE_BYTES..])?;
            return Ok((Progress::Complete(TlsPeerProof(proof)), output));
        }
        round.phase.window().observe(boot_time()?)?;
        Ok((Progress::More(Self(round)), output))
    }
}

// Split only at the outer TLS record length so trailing bytes after close_notify
// cannot be silently consumed. rustls alone authenticates and decodes each record.
fn next_record(wire: &[u8], consumed: usize) -> Result<Option<&[u8]>> {
    const HEADER_LEN: usize = 5;
    // A peer close notification still needs its own nonempty record. Do not ask
    // the caller for more input if even the header and one byte would not fit.
    if consumed + HEADER_LEN >= MAX_TLS_BYTES {
        return Err(ProofError::InvalidRecord);
    }
    let remaining = &wire[consumed..];
    let Some(header) = remaining.get(..HEADER_LEN) else {
        return Ok(None);
    };
    let size = HEADER_LEN + usize::from(u16::from_be_bytes([header[3], header[4]]));
    if size > MAX_TLS_BYTES - consumed {
        return Err(ProofError::InvalidRecord);
    }
    Ok(remaining.get(..size))
}

struct Channel {
    connection: Connection,
    wire: Vec<u8>,
    consumed: usize,
    sent: usize,
    plain: [u8; PAYLOAD_BYTES],
    received: usize,
}

impl Channel {
    fn new(connection: Connection) -> Self {
        Self {
            connection,
            wire: Vec::new(),
            consumed: 0,
            sent: 0,
            plain: [0; PAYLOAD_BYTES],
            received: 0,
        }
    }

    fn send(&mut self, bytes: &[u8]) -> Result<()> {
        self.connection
            .writer()
            .write_all(bytes)
            .map_err(|_| ProofError::InvalidRecord)
    }

    fn close_output(&mut self) -> Result<Vec<u8>> {
        let mut output = self.drain()?;
        // rustls treats a second close_notify as a no-op, even after the first alert
        // has been drained. Require a fresh local alert before releasing the reply.
        self.connection.send_close_notify();
        if !self.connection.wants_write() {
            return Err(ProofError::ChannelRejected);
        }
        output.extend(self.drain()?);
        Ok(output)
    }

    fn drain(&mut self) -> Result<Vec<u8>> {
        let mut output = Vec::new();
        while self.connection.wants_write() {
            let n = self
                .connection
                .write_tls(&mut output)
                .map_err(|_| ProofError::InvalidRecord)?;
            if n == 0 || n > MAX_TLS_BYTES - self.sent {
                return Err(ProofError::InvalidRecord);
            }
            self.sent += n;
        }
        Ok(output)
    }

    fn ingest(&mut self, input: &[u8]) -> Result<bool> {
        use ProofError::InvalidRecord;
        if input.is_empty() || input.len() > MAX_TLS_BYTES - self.wire.len() {
            return Err(InvalidRecord);
        }
        self.wire.extend_from_slice(input);
        while let Some(mut record) = next_record(&self.wire, self.consumed)? {
            self.consumed += record.len();
            while !record.is_empty() {
                if self
                    .connection
                    .read_tls(&mut record)
                    .map_err(|_| InvalidRecord)?
                    == 0
                {
                    return Err(InvalidRecord);
                }
                let state = self
                    .connection
                    .process_new_packets()
                    .map_err(|_| InvalidRecord)?;
                let count = state.plaintext_bytes_to_read();
                if count > PAYLOAD_BYTES - self.received {
                    return Err(InvalidRecord);
                }
                let next = self.received + count;
                self.connection
                    .reader()
                    .read_exact(&mut self.plain[self.received..next])
                    .map_err(|_| InvalidRecord)?;
                self.received = next;
                if state.peer_has_closed() {
                    if !record.is_empty() || self.consumed != self.wire.len() {
                        return Err(InvalidRecord);
                    }
                    return Ok(true);
                }
            }
        }
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn incomplete_last_record_cannot_outlive_the_remaining_budget() {
        let mut wire = [0; MAX_TLS_BYTES];
        let offset = MAX_TLS_BYTES - 29;
        wire[offset..offset + 5].copy_from_slice(&[23, 3, 3, 0, 24]);
        assert!(next_record(&wire[..offset + 4], offset).unwrap().is_none());
        assert!(next_record(&wire[..MAX_TLS_BYTES - 1], offset)
            .unwrap()
            .is_none());
        assert_eq!(next_record(&wire, offset).unwrap().unwrap().len(), 29);
        wire[offset + 4] += 1;
        assert_eq!(
            next_record(&wire[..offset + 5], offset),
            Err(ProofError::InvalidRecord)
        );
        for remaining in 0..=5 {
            let consumed = MAX_TLS_BYTES - remaining;
            assert_eq!(
                next_record(&wire[..consumed], consumed),
                Err(ProofError::InvalidRecord)
            );
        }
    }
}
