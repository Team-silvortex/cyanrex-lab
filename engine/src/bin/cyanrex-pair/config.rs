//! Explicit local pins and route. No environment configuration or discovery-selected address.
use crate::identity_args;
use cyanrex_engine::{
    platform_host::PlatformProcessIdentity,
    services::{
        federation_discovery::{lan::LanSource, NodeFingerprint},
        federation_mdns::MdnsConfig,
    },
};
use std::{ffi::OsString, net::Ipv4Addr, path::PathBuf, time::Duration};

pub(super) const HELP: &str = concat!(
    "cyanrex-pair MODE --uid N --gid N --groups CSV|none --directory ABS --local-node PIN [ARGS]\n",
    "init | show\n",
    "rotate-local --revision N | revoke --revision N --peer-node PIN\n",
    "accept-local | connect-local | accept-lan | connect-lan:\n",
    "  --peer-node PIN --protocol N --port N (1024..65535, 0 allowed only for accept-local)\n",
    "  LAN only: --interface IFACE --address PRIVATE_IP --peer-address PRIVATE_IP\n",
    "  connect-lan only: --instance LABEL\n",
    "  accept: --cert ABS --key ABS | connect: --ca ABS\n",
    "  optional last: --replace OLD_PEER_PIN | --confirm-existing REVISION\n",
    "Local modes use 127.0.0.1 only. LAN connect repeats discovery. Both require TLS.\n",
    "Compare all pins and codes independently before approval. Exchange signatures separately.\n",
    "A saved record confirms this node only. No workspace access. No automatic retry."
);

pub(super) struct Options {
    pub identity: PlatformProcessIdentity,
    pub directory: PathBuf,
    pub local: NodeFingerprint,
    pub mode: Mode,
}
pub(super) enum Mode {
    Init,
    Show,
    Rotate(u64),
    Revoke(u64, NodeFingerprint),
    Exchange(Box<Exchange>),
}
pub(super) struct Exchange {
    pub peer: NodeFingerprint,
    pub protocol: u16,
    pub port: u16,
    pub route: Route,
    pub role: Role,
    pub intent: Intent,
}
pub(super) enum Intent {
    Pair,
    Replace(NodeFingerprint),
    ConfirmExisting(u64),
}
pub(super) enum Role {
    Accept { cert: PathBuf, key: PathBuf },
    Connect { ca: PathBuf },
}
pub(super) enum Route {
    Local,
    Lan {
        config: MdnsConfig,
        peer: Ipv4Addr,
        instance: Option<String>,
    },
}

pub(super) fn canonical_path(text: &str) -> bool {
    text.len() <= 4096 && identity_args::directory(text).is_ok()
}

fn number(text: &str) -> Result<u64, ()> {
    let n: u64 = text.parse().map_err(|_| ())?;
    if n.to_string() != text {
        return Err(());
    }
    Ok(n)
}

fn field<'a>(args: &mut &'a [&'a str], flag: &str) -> Result<&'a str, ()> {
    let [name, value, rest @ ..] = *args else {
        return Err(());
    };
    if *name != flag {
        return Err(());
    }
    *args = rest;
    Ok(value)
}

fn address(value: &str) -> Result<Ipv4Addr, ()> {
    let ip: Ipv4Addr = value.parse().map_err(|_| ())?;
    if !ip.is_private() || ip.to_string() != value {
        return Err(());
    }
    Ok(ip)
}

pub(super) fn parse(args: impl IntoIterator<Item = OsString>) -> Result<Options, ()> {
    // Longest form: 11 common + 6 selection + 6 LAN + 4 TLS/instance + 2 replacement.
    let args = args.into_iter().take(30).collect::<Vec<_>>();
    if !(11..=29).contains(&args.len()) || args.iter().map(|x| x.len()).sum::<usize>() > 20_480 {
        return Err(());
    }
    let words = args
        .iter()
        .map(|arg| {
            let text = arg.to_str().ok_or(())?;
            if text.is_empty() || text.len() > 4096 || text.chars().any(char::is_control) {
                return Err(());
            }
            Ok(text)
        })
        .collect::<Result<Vec<_>, ()>>()?;
    let (identity, directory) = identity_args::process_directory(&words[1..9])?;
    let mut rest = &words[9..];
    let local: NodeFingerprint = field(&mut rest, "--local-node")?.parse().map_err(|_| ())?;
    let mode = match words[0] {
        "init" => Mode::Init,
        "show" => Mode::Show,
        "rotate-local" => Mode::Rotate(number(field(&mut rest, "--revision")?)?),
        "revoke" => {
            let revision = number(field(&mut rest, "--revision")?)?;
            let pin = field(&mut rest, "--peer-node")?.parse().map_err(|_| ())?;
            if local == pin {
                return Err(());
            }
            Mode::Revoke(revision, pin)
        }
        mode @ ("accept-local" | "accept-lan" | "connect-local" | "connect-lan") => {
            let accept = mode.starts_with("accept-");
            let peer = field(&mut rest, "--peer-node")?.parse().map_err(|_| ())?;
            let protocol =
                u16::try_from(number(field(&mut rest, "--protocol")?)?).map_err(|_| ())?;
            let port = u16::try_from(number(field(&mut rest, "--port")?)?).map_err(|_| ())?;
            if peer == local
                || protocol == 0
                || (port < 1024 && !(port == 0 && mode == "accept-local"))
            {
                return Err(());
            }
            let route = if mode.ends_with("-lan") {
                let interface = field(&mut rest, "--interface")?;
                let ip = address(field(&mut rest, "--address")?)?;
                let other = address(field(&mut rest, "--peer-address")?)?;
                if ip == other {
                    return Err(());
                }
                let config =
                    MdnsConfig::new(interface, ip, Duration::from_secs(2)).map_err(|_| ())?;
                let instance = if accept {
                    None
                } else {
                    let value = field(&mut rest, "--instance")?;
                    LanSource::new(1, value).map_err(|_| ())?;
                    Some(value.to_owned())
                };
                Route::Lan {
                    config,
                    peer: other,
                    instance,
                }
            } else {
                Route::Local
            };
            let role = if accept {
                let cert = identity_args::directory(field(&mut rest, "--cert")?)?;
                let key = identity_args::directory(field(&mut rest, "--key")?)?;
                if cert == key {
                    return Err(());
                }
                Role::Accept { cert, key }
            } else {
                Role::Connect {
                    ca: identity_args::directory(field(&mut rest, "--ca")?)?,
                }
            };
            let intent = if rest.is_empty() {
                Intent::Pair
            } else if rest.first() == Some(&"--confirm-existing") {
                Intent::ConfirmExisting(number(field(&mut rest, "--confirm-existing")?)?)
            } else {
                let old = field(&mut rest, "--replace")?.parse().map_err(|_| ())?;
                if old == peer || old == local {
                    return Err(());
                }
                Intent::Replace(old)
            };
            Mode::Exchange(Box::new(Exchange {
                peer,
                protocol,
                port,
                route,
                role,
                intent,
            }))
        }
        _ => return Err(()),
    };
    if !rest.is_empty() {
        return Err(());
    }
    Ok(Options {
        identity,
        directory,
        local,
        mode,
    })
}

#[cfg(test)]
#[path = "config_tests.rs"]
mod tests;
