//! Exactly one operator-selected endpoint. A browse can veto a connection, never choose one.
use crate::{
    channel, check,
    clock::{self, Limit},
    config::{Exchange, Role, Route},
    emit, Failure, NETWORK, TLS,
};
use cyanrex_engine::{
    platform_host::PlatformProcessStartup,
    services::{
        federation_discovery::{
            lan::LanDiscoveredCandidate, ConnectionHint, DiscoveryPolicy, NodeFingerprint,
            ProtocolRange,
        },
        federation_identity::{proof::tls::TlsPeerProof, NodePublicIdentity},
        federation_mdns::{discover_once, MdnsConfig, VerifiedInterface},
    },
};
use socket2::{Domain, Protocol, SockRef, Socket, Type};
use std::{
    net::{Ipv4Addr, SocketAddr, SocketAddrV4, TcpListener, TcpStream},
    path::Path,
    sync::atomic::AtomicBool,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const DISCOVERY: Failure = (
    74,
    "no unique fresh LAN match for the selected instance, pin, address, port and protocol",
);
const INTERFACE: Failure = (74, "selected LAN interface or on-link route unavailable");
const ACCEPT_WINDOW: Duration = Duration::from_secs(60);
const CONNECT_WINDOW: Duration = Duration::from_secs(5);

fn on_link(local: Ipv4Addr, mask: Ipv4Addr, peer: Ipv4Addr) -> bool {
    let network = u32::from(local) & u32::from(mask);
    let target = u32::from(peer);
    peer.is_private()
        && local.is_private()
        && local != peer
        && target & u32::from(mask) == network
        && target != network
        && target != network | !u32::from(mask)
}

fn policy(local: &NodeFingerprint, protocol: u16) -> Result<DiscoveryPolicy, Failure> {
    let range = ProtocolRange::new(protocol, protocol).map_err(|_| DISCOVERY)?;
    DiscoveryPolicy::new(local.clone(), range, vec![], vec![]).map_err(|_| DISCOVERY)
}

#[derive(Clone)]
struct Selection<'a> {
    pin: NodeFingerprint,
    instance: &'a str,
    target: SocketAddrV4,
    protocol: u16,
}

impl Selection<'_> {
    fn matches(&self, rows: &[LanDiscoveredCandidate], elapsed: u64, unix: u64) -> bool {
        let target = ConnectionHint::Direct(SocketAddr::V4(self.target));
        // Ambiguous observations of the selected identity, label or endpoint fail closed.
        let mut relevant = rows.iter().filter(|row| {
            row.source().instance() == self.instance
                || row.candidate().claimed_node() == &self.pin
                || row.candidate().hints().contains(&target)
        });
        let Some(row) = relevant.next() else {
            return false;
        };
        let candidate = row.candidate();
        relevant.next().is_none()
            && row.source().instance() == self.instance
            && candidate.claimed_node() == &self.pin
            && candidate.hints() == [target]
            && candidate.protocol() == self.protocol
            && elapsed < row.deadline_monotonic()
            && unix < candidate.expires_at()
    }
}

struct Browse<'a> {
    selection: Selection<'a>,
    rows: Vec<LanDiscoveredCandidate>,
    started: Duration,
    wall: Duration,
}
fn wall_time() -> Result<Duration, Failure> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| DISCOVERY)
}
impl<'a> Browse<'a> {
    fn new(
        config: &MdnsConfig,
        local: &NodeFingerprint,
        selection: Selection<'a>,
    ) -> Result<Self, Failure> {
        // discover_once starts its own relative timer later. This earlier sample can
        // only shorten its TTL. Also include suspend time between browse and connect.
        let started = clock::now().map_err(|_| DISCOVERY)?;
        let wall = wall_time()?;
        let rows = discover_once(
            config,
            policy(local, selection.protocol)?,
            &AtomicBool::new(false),
        )
        .map_err(|_| DISCOVERY)?;
        Ok(Self {
            selection,
            rows,
            started,
            wall,
        })
    }

    fn verify(&mut self) -> Result<(), Failure> {
        let elapsed = clock::now()
            .map_err(|_| DISCOVERY)?
            .checked_sub(self.started)
            .ok_or(DISCOVERY)?;
        let now = wall_time()?;
        if now < self.wall
            || !self
                .selection
                .matches(&self.rows, elapsed.as_secs(), now.as_secs())
        {
            return Err(DISCOVERY);
        }
        self.wall = now;
        Ok(())
    }
}

struct Binding<'a> {
    address: Ipv4Addr,
    remote: Ipv4Addr,
    lan: Option<(&'a MdnsConfig, VerifiedInterface)>,
}

impl<'a> Binding<'a> {
    fn inspect(route: &'a Route) -> Result<Self, Failure> {
        match route {
            Route::Local => Ok(Self {
                address: Ipv4Addr::LOCALHOST,
                remote: Ipv4Addr::LOCALHOST,
                lan: None,
            }),
            Route::Lan { config, peer, .. } => {
                let bound = VerifiedInterface::inspect(config).map_err(|_| INTERFACE)?;
                if !on_link(bound.local_address(), bound.netmask(), *peer) {
                    return Err(INTERFACE);
                }
                Ok(Self {
                    address: bound.local_address(),
                    remote: *peer,
                    lan: Some((config, bound)),
                })
            }
        }
    }

    fn verify(&self) -> Result<(), Failure> {
        if let Some((_, observed)) = &self.lan {
            observed.verify_unchanged().map_err(|_| INTERFACE)?;
        }
        Ok(())
    }

    fn socket(&self, port: u16) -> Result<Socket, Failure> {
        let socket =
            Socket::new(Domain::IPV4, Type::STREAM, Some(Protocol::TCP)).map_err(|_| NETWORK)?;
        if let Some((config, _)) = &self.lan {
            socket
                .bind_device(Some(config.interface_name().as_bytes()))
                .map_err(|_| INTERFACE)?;
        }
        socket
            .bind(&SocketAddrV4::new(self.address, port).into())
            .map_err(|_| NETWORK)?;
        self.verify()?;
        Ok(socket)
    }

    fn connected(&self, stream: &TcpStream) -> Result<(), Failure> {
        self.verify()?;
        if stream.local_addr().map_err(|_| NETWORK)?.ip() != self.address
            || stream.peer_addr().map_err(|_| NETWORK)?.ip() != self.remote
        {
            return Err(NETWORK);
        }
        if let Some((config, _)) = &self.lan {
            if SockRef::from(stream)
                .device()
                .map_err(|_| INTERFACE)?
                .as_deref()
                != Some(config.interface_name().as_bytes())
            {
                return Err(INTERFACE);
            }
        }
        Ok(())
    }

    fn accept(&self, port: u16, process: &PlatformProcessStartup) -> Result<TcpStream, Failure> {
        check(process)?;
        let socket = self.socket(port)?;
        socket.listen(1).map_err(|_| NETWORK)?;
        socket.set_nonblocking(true).map_err(|_| NETWORK)?;
        let listener: TcpListener = socket.into();
        let actual = listener.local_addr().map_err(|_| NETWORK)?.port();
        let mut limit = Limit::start(ACCEPT_WINDOW).map_err(|_| NETWORK)?;
        emit(
            process,
            serde_json::json!({"kind":"ready","port":actual,"seconds":ACCEPT_WINDOW.as_secs()}),
        )?;
        limit.readable(&listener).map_err(|_| NETWORK)?;
        let (stream, _) = listener.accept().map_err(|_| NETWORK)?;
        drop(listener);
        limit.check().map_err(|_| NETWORK)?;
        stream.set_nonblocking(false).map_err(|_| NETWORK)?;
        Ok(stream)
    }
}

pub(super) fn prove(
    process: &PlatformProcessStartup,
    directory: &Path,
    local: &NodePublicIdentity,
    exchange: &Exchange,
) -> Result<TlsPeerProof, Failure> {
    let route = Binding::inspect(&exchange.route)?;
    let (stream, connection) = match &exchange.role {
        Role::Accept { cert, key } => {
            let tls = channel::server(cert, key, route.address).map_err(|_| TLS)?;
            (route.accept(exchange.port, process)?, tls)
        }
        Role::Connect { ca } => {
            let tls = channel::client(ca, route.remote).map_err(|_| TLS)?;
            let target = SocketAddrV4::new(route.remote, exchange.port);
            check(process)?;
            let mut browse = match &exchange.route {
                Route::Local => None,
                Route::Lan {
                    config, instance, ..
                } => Some(Browse::new(
                    config,
                    local.fingerprint(),
                    Selection {
                        target,
                        protocol: exchange.protocol,
                        pin: exchange.peer.clone(),
                        instance: instance.as_deref().ok_or(DISCOVERY)?,
                    },
                )?),
            };
            check(process)?;
            let socket = route.socket(0)?;
            if let Some(b) = &mut browse {
                b.verify()?;
            }
            socket
                .connect_timeout(&target.into(), CONNECT_WINDOW)
                .map_err(|_| NETWORK)?;
            if let Some(b) = &mut browse {
                b.verify()?;
            }
            (TcpStream::from(socket), tls)
        }
    };
    route.connected(&stream)?;
    check(process)?;
    let result = channel::prove(
        stream,
        connection,
        directory,
        local,
        &exchange.peer,
        exchange.protocol,
    )
    .map_err(|_| TLS)?;
    route.verify()?;
    check(process)?;
    Ok(result)
}

#[cfg(test)]
#[path = "network_tests.rs"]
mod tests;
