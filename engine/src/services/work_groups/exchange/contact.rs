//! Immutable bilateral selection, read only from the local administrator's private file.
//! Inspecting an address never browses, probes, or chooses a peer.
use super::{rules, AuthorityId, Error, Result, WorkKey, WorkspaceId};
use crate::services::{
    federation_discovery::NodeFingerprint,
    federation_identity::proof::message_tls::Link,
    federation_mdns::{MdnsConfig, VerifiedInterface},
};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    net::Ipv4Addr,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Contact {
    pub(super) group: WorkspaceId,
    pub(super) owner: WorkKey,
    pub(super) peer_authority: AuthorityId,
    pub(super) peer_group: WorkspaceId,
    pub(super) peer_owner: WorkKey,
    pub(super) label: String,
    directory: PathBuf,
    pub(super) local_node: String,
    pub(super) peer_node: String,
    pub(super) revision: u64,
    pub(super) protocol: u16,
    pub(super) endpoint: Endpoint,
}

#[derive(Deserialize)]
#[serde(tag = "role", rename_all = "snake_case", deny_unknown_fields)]
pub enum Endpoint {
    Listen {
        local_ip: Ipv4Addr,
        peer_ip: Ipv4Addr,
        port: u16,
        interface: Option<String>,
        cert: PathBuf,
        key: PathBuf,
    },
    Connect {
        local_ip: Ipv4Addr,
        peer_ip: Ipv4Addr,
        port: u16,
        interface: Option<String>,
        ca: PathBuf,
    },
}

pub(super) struct Verified {
    pub link: Link,
    pub lan: Option<VerifiedInterface>,
}

impl Verified {
    pub fn check(&self) -> Result<()> {
        if let Some(lan) = &self.lan {
            lan.verify_unchanged().map_err(|_| Error::Unavailable)?;
        }
        self.link.check().map_err(|_| Error::Denied)
    }
}

impl Endpoint {
    pub(super) fn listener(&self) -> bool {
        matches!(self, Self::Listen { .. })
    }
    pub(super) fn addresses(&self) -> (Ipv4Addr, Ipv4Addr, u16, Option<&str>) {
        match self {
            Self::Listen {
                local_ip,
                peer_ip,
                port,
                interface,
                ..
            }
            | Self::Connect {
                local_ip,
                peer_ip,
                port,
                interface,
                ..
            } => (*local_ip, *peer_ip, *port, interface.as_deref()),
        }
    }

    fn binding(&self) -> Result<Option<MdnsConfig>> {
        let (local, remote, port, interface) = self.addresses();
        if port < 1024 {
            return Err(Error::Invalid);
        }
        match interface {
            None if local == Ipv4Addr::LOCALHOST && remote == local => Ok(None),
            Some(name) if local.is_private() && remote.is_private() && local != remote => {
                MdnsConfig::new(name, local, Duration::from_secs(1))
                    .map(Some)
                    .map_err(|_| Error::Invalid)
            }
            _ => Err(Error::Invalid),
        }
    }
}

fn on_link(local: Ipv4Addr, mask: Ipv4Addr, peer: Ipv4Addr) -> bool {
    let network = u32::from(local) & u32::from(mask);
    let target = u32::from(peer);
    target & u32::from(mask) == network && target != network && target != network | !u32::from(mask)
}

fn absolute(path: &Path) -> bool {
    path.is_absolute()
        && path.components().all(|p| {
            matches!(
                p,
                std::path::Component::RootDir | std::path::Component::Normal(_)
            )
        })
}

impl Contact {
    pub fn validate(&self, local: AuthorityId) -> Result<()> {
        let files = match &self.endpoint {
            Endpoint::Listen { cert, key, .. } => absolute(cert) && absolute(key) && cert != key,
            Endpoint::Connect { ca, .. } => absolute(ca),
        };
        if self.peer_authority == local
            || self.local_node == self.peer_node
            || self.local_node.parse::<NodeFingerprint>().is_err()
            || self.peer_node.parse::<NodeFingerprint>().is_err()
            || self.protocol == 0
            || self.revision == 0
            || self.revision > (1u64 << 53) - 1
            || !absolute(&self.directory)
            || !files
        {
            return Err(Error::Invalid);
        }
        self.endpoint.binding()?;
        rules::label(&self.label, 128)
    }

    pub(super) fn verify(&self) -> Result<Arc<Verified>> {
        let lan = if let Some(config) = self.endpoint.binding()? {
            let observed = VerifiedInterface::inspect(&config).map_err(|_| Error::Unavailable)?;
            if !on_link(
                observed.local_address(),
                observed.netmask(),
                self.endpoint.addresses().1,
            ) {
                return Err(Error::Unavailable);
            }
            Some(observed)
        } else {
            None
        };
        let link = Link::open(
            &self.directory,
            &self.local_node.parse().map_err(|_| Error::Invalid)?,
            &self.peer_node.parse().map_err(|_| Error::Invalid)?,
            self.protocol,
        )
        .map_err(|_| Error::Denied)?;
        if link.revision() != self.revision {
            return Err(Error::Denied);
        }
        Ok(Arc::new(Verified { link, lan }))
    }

    // Both hosts independently derive this ordering. Names and network addresses
    // are local hints only. Roles, pinned node keys and protocol are bound by the paired-node proof.
    pub(super) fn binding(&self, authority: AuthorityId) -> Result<[u8; 32]> {
        let local = (authority, self.group, self.owner);
        let peer = (self.peer_authority, self.peer_group, self.peer_owner);
        let sides = if self.endpoint.listener() {
            [peer, local]
        } else {
            [local, peer]
        };
        let bytes =
            serde_json::to_vec(&("cyanrex.group-text", 1, sides)).map_err(|_| Error::Invalid)?;
        Ok(Sha256::digest(bytes).into())
    }
}
