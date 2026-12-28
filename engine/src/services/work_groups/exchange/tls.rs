//! One fresh, IP-verified TLS 1.3 connection. The dedicated FD05 proof must
//! succeed in both directions before either side sends its group scope.
use super::{Contact, Endpoint, Error, Result};
use crate::services::federation_identity::proof::message_tls::GROUP_ALPN;
use rustls::{
    client::{verify_server_name, Resumption},
    pki_types::{CertificateDer, PrivateKeyDer, ServerName},
    server::{ClientHello, NoServerSessionStorage, ParsedCertificate, ResolvesServerCert},
    sign::CertifiedKey,
    ClientConfig, RootCertStore, ServerConfig,
};
use std::{fmt, net::IpAddr, sync::Arc};
use tokio::net::TcpStream;
use tokio_rustls::{TlsAcceptor, TlsConnector, TlsStream};

pub enum Material {
    Trust(Vec<CertificateDer<'static>>),
    Identity(Vec<CertificateDer<'static>>, PrivateKeyDer<'static>),
}
pub type ReadMaterial = fn(&Endpoint) -> Result<Material>;

struct ServerKey(Arc<CertifiedKey>);

impl fmt::Debug for ServerKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("GroupTextIdentity")
    }
}

impl ResolvesServerCert for ServerKey {
    fn resolve(&self, hello: ClientHello<'_>) -> Option<Arc<CertifiedKey>> {
        if hello.server_name().is_some() || !hello.alpn()?.eq([GROUP_ALPN]) {
            return None;
        }
        Some(self.0.clone())
    }
}

pub(super) enum Tls {
    Listen(TlsAcceptor),
    Connect(TlsConnector, ServerName<'static>),
}

impl Tls {
    pub(super) fn new(contact: &Contact, material: Material) -> Result<Self> {
        let provider = Arc::new(rustls::crypto::ring::default_provider());
        let (local, peer, _, _) = contact.endpoint.addresses();
        match material {
            Material::Trust(roots) if !contact.endpoint.listener() => {
                let mut trust = RootCertStore::empty();
                for root in roots {
                    trust.add(root).map_err(|_| Error::Invalid)?;
                }
                if trust.is_empty() {
                    return Err(Error::Invalid);
                }
                let mut config = ClientConfig::builder_with_provider(provider)
                    .with_protocol_versions(&[&rustls::version::TLS13])
                    .map_err(|_| Error::Invalid)?
                    .with_root_certificates(trust)
                    .with_no_client_auth();
                config.resumption = Resumption::disabled();
                config.enable_early_data = false;
                config.alpn_protocols = vec![GROUP_ALPN.to_vec()];
                config.key_log = Arc::new(rustls::NoKeyLog {});
                config.enable_secret_extraction = false;
                Ok(Self::Connect(
                    TlsConnector::from(Arc::new(config)),
                    IpAddr::V4(peer).into(),
                ))
            }
            Material::Identity(chain, key) if contact.endpoint.listener() => {
                let key =
                    CertifiedKey::from_der(chain, key, &provider).map_err(|_| Error::Invalid)?;
                key.keys_match().map_err(|_| Error::Invalid)?;
                let leaf =
                    ParsedCertificate::try_from(key.end_entity_cert().map_err(|_| Error::Invalid)?)
                        .map_err(|_| Error::Invalid)?;
                verify_server_name(&leaf, &ServerName::IpAddress(IpAddr::V4(local).into()))
                    .map_err(|_| Error::Invalid)?;
                for cert in key.cert.iter().skip(1) {
                    ParsedCertificate::try_from(cert).map_err(|_| Error::Invalid)?;
                }
                let mut config = ServerConfig::builder_with_provider(provider)
                    .with_protocol_versions(&[&rustls::version::TLS13])
                    .map_err(|_| Error::Invalid)?
                    .with_no_client_auth()
                    .with_cert_resolver(Arc::new(ServerKey(Arc::new(key))));
                config.alpn_protocols = vec![GROUP_ALPN.to_vec()];
                config.max_early_data_size = 0;
                config.send_half_rtt_data = false;
                config.send_tls13_tickets = 0;
                config.max_tls13_tickets = 0;
                config.session_storage = Arc::new(NoServerSessionStorage {});
                config.key_log = Arc::new(rustls::NoKeyLog {});
                config.enable_secret_extraction = false;
                Ok(Self::Listen(TlsAcceptor::from(Arc::new(config))))
            }
            _ => Err(Error::Invalid),
        }
    }

    pub(super) async fn connect(self, stream: TcpStream) -> Result<TlsStream<TcpStream>> {
        match self {
            Self::Listen(acceptor) => acceptor.accept(stream).await.map(TlsStream::Server),
            Self::Connect(connector, ip) => {
                connector.connect(ip, stream).await.map(TlsStream::Client)
            }
        }
        .map_err(|_| Error::Proof)
    }
}
