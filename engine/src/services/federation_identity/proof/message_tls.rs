//! Proof for one dedicated text stream. No address selection, connection
//! setup, Session handling, or work permission is provided by a pairing.
use super::{boot_time, storage, NodeFingerprint, NodePublicIdentity, Transcript, Window};
use crate::services::federation_identity::pairing::{Pairings, PeerState};
use curve25519_dalek::edwards::CompressedEdwardsY;
use ring::{
    rand::{SecureRandom, SystemRandom},
    signature::{UnparsedPublicKey, ED25519},
};
use rustls::{ConnectionCommon, HandshakeKind, ProtocolVersion};
use std::{
    io::ErrorKind,
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio_rustls::TlsStream;
use zeroize::Zeroizing;

pub const ALPN: &[u8] = b"cyanrex-review-sync/1";
const DOMAIN: &[u8] = b"cyanrex.federation.review-sync-proof.v1\0ed25519\0";
pub(crate) const GROUP_ALPN: &[u8] = b"cyanrex-group-text/1";
const GROUP_DOMAIN: &[u8] = b"cyanrex.federation.group-text-proof.v1\0ed25519\0";
const LIFETIME: Duration = Duration::from_secs(15);

type Exporter = Zeroizing<[u8; 32]>;

fn channel<Data>(conn: &mut ConnectionCommon<Data>, alpn: &[u8]) -> Result<Exporter, ()> {
    if conn.is_handshaking()
        || conn.protocol_version() != Some(ProtocolVersion::TLSv1_3)
        || conn.alpn_protocol() != Some(alpn)
        || !matches!(
            conn.handshake_kind(),
            Some(HandshakeKind::Full | HandshakeKind::FullWithHelloRetryRequest)
        )
        || conn
            .process_new_packets()
            .map_err(|_| ())?
            .peer_has_closed()
        || conn.wants_write()
        || !matches!(conn.reader().into_first_chunk(), Err(e) if e.kind() == ErrorKind::WouldBlock)
    {
        return Err(());
    }
    // RFC 9266 §2. Never accept a channel binding supplied by a peer.
    conn.export_keying_material(
        Zeroizing::new([0; 32]),
        b"EXPORTER-Channel-Binding",
        Some(b""),
    )
    .map_err(|_| ())
}

fn binding<S>(tls: &mut TlsStream<S>, server: bool, alpn: &[u8]) -> Result<Exporter, ()> {
    match tls {
        TlsStream::Server(stream) if server => channel(stream.get_mut().1, alpn),
        TlsStream::Client(stream) if !server => channel(stream.get_mut().1, alpn),
        _ => Err(()),
    }
}

struct Round<'a> {
    domain: &'static [u8],
    exporter: Exporter,
    scope: &'a [u8; 32],
    client_key: &'a [u8; 32],
    server_key: &'a [u8; 32],
    client_nonce: [u8; 32],
    server_nonce: [u8; 32],
    protocol: u16,
}

impl Round<'_> {
    fn transcript(&self, server: bool) -> Transcript {
        Transcript(Zeroizing::new(
            [
                self.domain,
                if server { b"S" } else { b"C" },
                &self.protocol.to_be_bytes(),
                self.client_key,
                self.server_key,
                self.scope,
                &self.exporter[..],
                &self.server_nonce,
                &self.client_nonce,
            ]
            .concat(),
        ))
    }

    fn verify(&self, server: bool, signature: &[u8; 64]) -> Result<(), ()> {
        let key = if server {
            self.server_key
        } else {
            self.client_key
        };
        UnparsedPublicKey::new(&ED25519, key)
            .verify(self.transcript(server).as_bytes(), signature)
            .map_err(|_| ())
    }
}

/// Selection for a single sync operation. A change anywhere in the local
/// registry requires the caller to review the link again.
pub(crate) struct Link {
    directory: PathBuf,
    book: Pairings,
    peer: NodePublicIdentity,
    protocol: u16,
}

impl Link {
    pub(crate) fn open(
        directory: &Path,
        local: &NodeFingerprint,
        peer: &NodeFingerprint,
        protocol: u16,
    ) -> Result<Self, ()> {
        let book = Pairings::read(directory).map_err(|_| ())?;
        let record = book.find(peer).ok_or(())?;
        if book.local().fingerprint() != local
            || local == peer
            || protocol == 0
            || record.protocol() != protocol
            || record.state() != PeerState::Active
            || CompressedEdwardsY(*record.identity().public_key())
                .decompress_nist_full()
                .is_none()
        {
            return Err(());
        }
        Ok(Self {
            directory: directory.to_owned(),
            peer: record.identity().clone(),
            book,
            protocol,
        })
    }

    pub(crate) fn revision(&self) -> u64 {
        self.book.revision()
    }

    pub(crate) fn check(&self) -> Result<(), ()> {
        let current = Pairings::read(&self.directory).map_err(|_| ())?;
        (current == self.book).then_some(()).ok_or(())
    }

    fn observe(&self, window: &mut Window) -> Result<(), ()> {
        self.check()?;
        window.observe(boot_time().map_err(|_| ())?).map_err(|_| ())
    }

    /// The host supplies a fresh, certificate-validated TLS stream, a local
    /// scope digest and a deadline for the entire operation. Drop the stream
    /// on error or cancellation. Local registry reads and signing are synchronous.
    pub(crate) async fn prove<S: AsyncRead + AsyncWrite + Unpin>(
        &self,
        tls: &mut TlsStream<S>,
        scope: &[u8; 32],
        server: bool,
    ) -> Result<(), ()> {
        self.authenticate(tls, scope, server, ALPN, DOMAIN).await
    }

    pub(crate) async fn prove_group<S: AsyncRead + AsyncWrite + Unpin>(
        &self,
        tls: &mut TlsStream<S>,
        scope: &[u8; 32],
        server: bool,
    ) -> Result<(), ()> {
        self.authenticate(tls, scope, server, GROUP_ALPN, GROUP_DOMAIN)
            .await
    }

    async fn authenticate<S: AsyncRead + AsyncWrite + Unpin>(
        &self,
        tls: &mut TlsStream<S>,
        scope: &[u8; 32],
        server: bool,
        alpn: &'static [u8],
        domain: &'static [u8],
    ) -> Result<(), ()> {
        let mut window = Window::new(boot_time().map_err(|_| ())?, LIFETIME);
        let exporter = binding(tls, server, alpn)?;
        self.observe(&mut window)?;
        let local = self.book.local();
        let (client_key, server_key) = if server {
            (self.peer.public_key(), local.public_key())
        } else {
            (local.public_key(), self.peer.public_key())
        };
        let mut nonce = [0; 32];
        SystemRandom::new().fill(&mut nonce).map_err(|_| ())?;
        if nonce == [0; 32] {
            return Err(());
        }
        // Server challenge, client challenge + proof, then server proof.
        // No caller data, fingerprints or scope values are sent as fields.
        if server {
            tls.write_all(&nonce).await.map_err(|_| ())?;
            tls.flush().await.map_err(|_| ())?;
        }
        let mut remote = [0; 32];
        tls.read_exact(&mut remote).await.map_err(|_| ())?;
        if remote == [0; 32] || remote == nonce {
            return Err(());
        }
        let round = Round {
            domain,
            exporter,
            client_key,
            server_key,
            scope,
            server_nonce: if server { nonce } else { remote },
            client_nonce: if server { remote } else { nonce },
            protocol: self.protocol,
        };
        let mut reply = [0; 64];
        if server {
            tls.read_exact(&mut reply).await.map_err(|_| ())?;
            round.verify(false, &reply)?;
        }
        self.observe(&mut window)?;
        let proof = storage::sign_proof(&self.directory, local, &round.transcript(server))
            .map_err(|_| ())?;
        self.observe(&mut window)?;
        if !server {
            tls.write_all(&nonce).await.map_err(|_| ())?;
        }
        tls.write_all(&proof).await.map_err(|_| ())?;
        tls.flush().await.map_err(|_| ())?;
        if !server {
            tls.read_exact(&mut reply).await.map_err(|_| ())?;
            round.verify(true, &reply)?;
        }
        self.observe(&mut window)
    }
}

#[cfg(test)]
#[path = "message_tls_tests.rs"]
mod tests;
