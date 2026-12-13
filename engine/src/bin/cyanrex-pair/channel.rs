//! One already-connected TCP stream, owned until failure or a complete F2c shutdown.
//! Dial/listen policy, operator review and detached approval are outside this module.
use cyanrex_engine::services::{
    federation_discovery::NodeFingerprint,
    federation_identity::{
        proof::tls::{Progress, TlsPeerProof, TlsProof, ALPN, MAX_TLS_BYTES},
        NodePublicIdentity,
    },
};
use rustls::{
    client::{verify_server_name, Resumption},
    pki_types::ServerName,
    server::{ClientHello, NoServerSessionStorage, ParsedCertificate, ResolvesServerCert},
    sign::CertifiedKey,
    ClientConfig, ClientConnection, Connection, RootCertStore, ServerConfig, ServerConnection,
};
use std::{
    fmt,
    io::{Read, Write},
    net::{IpAddr, Ipv4Addr, Shutdown, TcpStream},
    path::Path,
    sync::Arc,
    time::Duration,
};
use zeroize::Zeroizing;

#[path = "../cyanrex-platform/serve_loopback/tls/pem.rs"]
mod pem;

const TIMEOUT: Duration = Duration::from_secs(30);
const HANDSHAKE_BYTES: usize = 64 * 1024;
const MAX_FRAGMENT: usize = (1 << 14) + 256; // TLSCiphertext, RFC 8446 §5.2.
const HEADER: usize = 5;

pub(super) fn client(ca: &Path, remote: Ipv4Addr) -> Result<Connection, ()> {
    let mut trust = RootCertStore::empty();
    for cert in pem::certificates(&crate::private_input::read(ca)?)? {
        trust.add(cert).map_err(|_| ())?;
    }
    let mut config =
        ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
            .with_protocol_versions(&[&rustls::version::TLS13])
            .map_err(|_| ())?
            .with_root_certificates(trust)
            .with_no_client_auth();
    config.resumption = Resumption::disabled();
    config.enable_early_data = false;
    config.alpn_protocols = vec![ALPN.to_vec()];
    config.key_log = Arc::new(rustls::NoKeyLog {});
    config.enable_secret_extraction = false;
    ClientConnection::new(Arc::new(config), IpAddr::V4(remote).into())
        .map(Connection::Client)
        .map_err(|_| ())
}

struct ProofIdentity(Arc<CertifiedKey>);

impl fmt::Debug for ProofIdentity {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("ProofIdentity")
    }
}

impl ResolvesServerCert for ProofIdentity {
    fn resolve(&self, hello: ClientHello<'_>) -> Option<Arc<CertifiedKey>> {
        if hello.server_name().is_some() || !hello.alpn()?.eq([ALPN]) {
            return None;
        }
        Some(Arc::clone(&self.0))
    }
}

pub(super) fn server(cert: &Path, key: &Path, local: Ipv4Addr) -> Result<Connection, ()> {
    let chain = pem::certificates(&crate::private_input::read(cert)?)?;
    let key_bytes = Zeroizing::new(crate::private_input::read(key)?);
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let key =
        CertifiedKey::from_der(chain, pem::private_key(&key_bytes)?, &provider).map_err(|_| ())?;
    key.keys_match().map_err(|_| ())?;
    let leaf =
        ParsedCertificate::try_from(key.end_entity_cert().map_err(|_| ())?).map_err(|_| ())?;
    verify_server_name(&leaf, &ServerName::IpAddress(IpAddr::V4(local).into())).map_err(|_| ())?;
    for intermediate in key.cert.iter().skip(1) {
        ParsedCertificate::try_from(intermediate).map_err(|_| ())?;
    }
    // The client checks server trust and validity. Both ends separately require a pinned
    // F2c node proof. No peer receives a TLS client certificate or a reusable session.
    let mut config = ServerConfig::builder_with_provider(provider)
        .with_protocol_versions(&[&rustls::version::TLS13])
        .map_err(|_| ())?
        .with_no_client_auth()
        .with_cert_resolver(Arc::new(ProofIdentity(Arc::new(key))));
    config.alpn_protocols = vec![ALPN.to_vec()];
    config.max_early_data_size = 0;
    config.send_half_rtt_data = false;
    config.send_tls13_tickets = 0;
    config.max_tls13_tickets = 0;
    config.session_storage = Arc::new(NoServerSessionStorage {});
    config.key_log = Arc::new(rustls::NoKeyLog {});
    config.enable_secret_extraction = false;
    ServerConnection::new(Arc::new(config))
        .map(Connection::Server)
        .map_err(|_| ())
}

struct Deadline {
    start: Duration,
    last: Duration,
}

impl Deadline {
    fn new(start: Duration) -> Self {
        Self { start, last: start }
    }

    fn observe(&mut self, now: Duration) -> Result<Duration, ()> {
        if now < self.last || now - self.start >= TIMEOUT {
            return Err(());
        }
        self.last = now;
        Ok(TIMEOUT - (now - self.start))
    }

    fn remaining(&mut self) -> Result<Duration, ()> {
        self.observe(crate::clock::now()?)
    }
}

struct Wire {
    stream: TcpStream,
    deadline: Deadline,
}

impl Wire {
    // Each individual syscall uses the remainder. A short read/write does not reset the limit.
    fn read(&mut self, bytes: &mut [u8]) -> Result<usize, ()> {
        self.stream
            .set_read_timeout(Some(self.deadline.remaining()?))
            .map_err(|_| ())?;
        let count = self.stream.read(bytes).map_err(|_| ())?;
        self.deadline.remaining()?;
        Ok(count)
    }

    fn send(&mut self, mut bytes: &[u8]) -> Result<(), ()> {
        while !bytes.is_empty() {
            self.stream
                .set_write_timeout(Some(self.deadline.remaining()?))
                .map_err(|_| ())?;
            let count = self.stream.write(bytes).map_err(|_| ())?;
            if count == 0 {
                return Err(());
            }
            bytes = &bytes[count..];
        }
        self.deadline.remaining()?;
        Ok(())
    }

    fn handshake(&mut self, connection: &mut Connection) -> Result<(), ()> {
        let mut inbound = HANDSHAKE_BYTES;
        let mut outbound = HANDSHAKE_BYTES;
        loop {
            drain(connection, &mut outbound, |bytes| self.send(bytes))?;
            if !connection.is_handshaking() {
                self.deadline.remaining()?;
                return Ok(());
            }
            let record = read_record(&mut inbound, |buffer| self.read(buffer))?;
            feed(connection, &record)?;
        }
    }

    fn finish(mut self) -> Result<(), ()> {
        // After the proof's authenticated close_notify, require a clean TCP end in both
        // directions. No further bytes on this transport can serve as approval messages.
        self.stream.shutdown(Shutdown::Write).map_err(|_| ())?;
        if self.read(&mut [0])? != 0 {
            return Err(());
        }
        Ok(())
    }
}

fn drain(
    connection: &mut Connection,
    remaining: &mut usize,
    mut send: impl FnMut(&[u8]) -> Result<(), ()>,
) -> Result<(), ()> {
    let mut buffer = [0; 4096];
    while connection.wants_write() {
        let limit = (*remaining).min(buffer.len());
        if limit == 0 {
            return Err(());
        }
        let n = connection
            .write_tls(&mut &mut buffer[..limit])
            .map_err(|_| ())?;
        if n == 0 {
            return Err(());
        }
        *remaining -= n;
        send(&buffer[..n])?;
    }
    Ok(())
}

// Only parse the outer length here. Even if the final handshake record and the first
// proof record arrive in one TCP segment, rustls receives exactly the former before F2c.
fn read_record(
    remaining: &mut usize,
    mut read: impl FnMut(&mut [u8]) -> Result<usize, ()>,
) -> Result<Vec<u8>, ()> {
    let mut fill = |mut target: &mut [u8]| -> Result<(), ()> {
        while !target.is_empty() {
            let n = read(target)?;
            if n == 0 || n > target.len() {
                return Err(());
            }
            target = &mut target[n..];
        }
        Ok(())
    };
    if *remaining <= HEADER {
        return Err(());
    }
    let mut header = [0; HEADER];
    fill(&mut header)?;
    let len = usize::from(u16::from_be_bytes([header[3], header[4]]));
    if len == 0 || len > MAX_FRAGMENT || HEADER + len > *remaining {
        return Err(());
    }
    *remaining -= HEADER + len;
    let mut record = vec![0; HEADER + len];
    record[..HEADER].copy_from_slice(&header);
    fill(&mut record[HEADER..])?;
    Ok(record)
}

fn feed(connection: &mut Connection, mut record: &[u8]) -> Result<(), ()> {
    while !record.is_empty() {
        if connection.read_tls(&mut record).map_err(|_| ())? == 0 {
            return Err(());
        }
        let state = connection.process_new_packets().map_err(|_| ())?;
        if state.peer_has_closed() || state.plaintext_bytes_to_read() != 0 {
            return Err(());
        }
    }
    Ok(())
}

pub(super) fn prove(
    stream: TcpStream,
    mut connection: Connection,
    directory: &Path,
    local: &NodePublicIdentity,
    peer: &NodeFingerprint,
    protocol: u16,
) -> Result<TlsPeerProof, ()> {
    let mut wire = Wire {
        stream,
        deadline: Deadline::new(crate::clock::now()?),
    };
    wire.handshake(&mut connection)?;
    let (mut round, challenge) =
        TlsProof::begin(connection, directory, local, peer, protocol).map_err(|_| ())?;
    wire.send(&challenge)?;
    let mut remaining = MAX_TLS_BYTES;
    loop {
        let record = read_record(&mut remaining, |buffer| wire.read(buffer))?;
        let (progress, output) = round.receive(&record).map_err(|_| ())?;
        wire.send(&output)?;
        match progress {
            Progress::More(next) => round = next,
            Progress::Complete(proof) => {
                wire.finish()?;
                return Ok(proof);
            }
        }
    }
}

#[cfg(test)]
#[path = "channel_tests.rs"]
mod tests;
