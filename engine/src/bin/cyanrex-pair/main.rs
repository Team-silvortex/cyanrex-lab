//! One explicit Linux pairing operation. No engine state, daemon, automatic trust or retries.
#[cfg(target_os = "linux")]
mod channel;
#[cfg(target_os = "linux")]
mod clock;
#[cfg(target_os = "linux")]
mod config;
#[cfg(target_os = "linux")]
mod decisions;
#[cfg(target_os = "linux")]
#[allow(dead_code)]
#[path = "../cyanrex-node/arguments.rs"]
mod identity_args;
#[cfg(target_os = "linux")]
mod network;
#[cfg(all(test, target_os = "linux"))]
mod operator_tests;
#[cfg(target_os = "linux")]
#[path = "../cyanrex-platform/private_input.rs"]
mod private_input;

#[cfg(target_os = "linux")]
use cyanrex_engine::{
    platform_host::{prepare_platform_process, PlatformProcessStartup},
    services::federation_identity::pairing::{PairingError, Pairings, PeerState},
};
use std::{io::Write, process::ExitCode};

type Failure = (u8, &'static str);
#[cfg(target_os = "linux")]
const PROCESS: Failure = (
    77,
    "pairing process check failed; inspect local records before any further operation",
);
#[cfg(target_os = "linux")]
const OUTPUT: Failure = (
    74,
    "pairing output unavailable; a local change may be durable; inspect before proceeding",
);
#[cfg(target_os = "linux")]
const NETWORK: Failure = (
    74,
    "one-shot pairing transport unavailable or unexpected peer address",
);
#[cfg(target_os = "linux")]
const TLS: Failure = (
    74,
    "pairing TLS or node proof rejected; no local pairing saved",
);

#[cfg(target_os = "linux")]
fn check(process: &PlatformProcessStartup) -> Result<(), Failure> {
    process.verify_before_runtime().map_err(|_| PROCESS)
}

#[cfg(target_os = "linux")]
fn emit(process: &PlatformProcessStartup, mut row: serde_json::Value) -> Result<(), Failure> {
    use std::os::fd::AsFd;
    row["schema_version"] = 1.into();
    let mut bytes = serde_json::to_vec(&row).map_err(|_| OUTPUT)?;
    bytes.push(b'\n');
    if bytes.len() > 65536 {
        return Err(OUTPUT);
    }
    check(process)?;
    let mut stream = std::fs::File::from(
        std::io::stdout()
            .as_fd()
            .try_clone_to_owned()
            .map_err(|_| OUTPUT)?,
    );
    let mut limit = clock::Limit::start(std::time::Duration::from_secs(2)).map_err(|_| OUTPUT)?;
    output(&mut stream, &bytes, &mut limit)
}

#[cfg(target_os = "linux")]
fn output(
    stream: &mut std::fs::File,
    bytes: &[u8],
    limit: &mut clock::Limit,
) -> Result<(), Failure> {
    use std::os::fd::AsRawFd;
    // Single writer. Avoid a stalled consumer keeping the listener alive on the ready row.
    for chunk in bytes.chunks(libc::PIPE_BUF) {
        limit
            .wait(stream.as_raw_fd(), libc::POLLOUT)
            .map_err(|_| OUTPUT)?;
        if stream.write(chunk).map_err(|_| OUTPUT)? != chunk.len() {
            return Err(OUTPUT);
        }
    }
    limit.check().map_err(|_| OUTPUT)
}

#[cfg(target_os = "linux")]
fn registry_error(err: PairingError) -> Failure {
    use PairingError::*;
    (
        74,
        match err {
            UnconfirmedWrite => {
                "pairing write unconfirmed; retain the directory and do not retry automatically"
            }
            Uninitialized => "pairing registry absent; use explicit init for an existing identity",
            Occupied => "pairing storage occupied; inspect the existing registry",
            Identity => "selected local node does not match the current identity",
            Stale => "local registry changed; review the current revision",
            Conflict => "peer selection conflicts with the local registry",
            Protocol => "selected protocol conflicts with the local registry",
            Expired => "pairing approval expired",
            Capacity => "local pairing history at capacity",
            Busy => "local identity directory busy",
            Generation | Storage => "local pairing storage or key unavailable",
        },
    )
}

#[cfg(target_os = "linux")]
fn report(process: &PlatformProcessStartup, book: &Pairings) -> Result<(), Failure> {
    use serde_json::json;
    let peers = book
        .peers()
        .iter()
        .map(|record| {
            let state = match record.state() {
                PeerState::Active => "active",
                PeerState::NeedsApproval => "needs_approval",
                PeerState::Revoked => "revoked",
                PeerState::Rotated => "rotated",
            };
            json!({
                "node_fingerprint": record.identity().fingerprint().as_str(),
                "protocol": record.protocol(), "state": state,
                "successor": record.successor().map(|pin|pin.as_str())
            })
        })
        .collect::<Vec<_>>();
    emit(
        process,
        json!({"kind":"registry","local_node":book.local().fingerprint().as_str(),
        "revision":book.revision(),"peers":peers,"local_only":true}),
    )
}

#[cfg(target_os = "linux")]
fn run() -> Result<(), Failure> {
    use config::Mode;
    let mut args = std::env::args_os().skip(1);
    let first = args.next();
    if first.as_deref() == Some(std::ffi::OsStr::new("--help")) && args.next().is_none() {
        return writeln!(std::io::stdout().lock(), "{}", config::HELP).map_err(|_| OUTPUT);
    }
    let options = config::parse(first.into_iter().chain(args))
        .map_err(|_| (64, "invalid pairing arguments; see cyanrex-pair --help"))?;
    let process = prepare_platform_process(&options.identity).map_err(|_| PROCESS)?;
    check(&process)?;
    let directory = &options.directory;
    let result = if matches!(options.mode, Mode::Init) {
        Pairings::initialize(directory, &options.local)
    } else {
        Pairings::read(directory)
    };
    check(&process)?;
    let book = result.map_err(registry_error)?;
    if book.local().fingerprint() != &options.local {
        return Err(registry_error(PairingError::Identity));
    }
    match options.mode {
        Mode::Init | Mode::Show => report(&process, &book),
        Mode::Exchange(exchange) => decisions::exchange(&process, directory, book, *exchange),
        Mode::Rotate(revision) => decisions::manage(&process, directory, book, revision, None),
        Mode::Revoke(revision, peer) => {
            decisions::manage(&process, directory, book, revision, Some(peer))
        }
    }
}

#[cfg(not(target_os = "linux"))]
fn run() -> Result<(), Failure> {
    Err((69, "node pairing requires Linux"))
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err((code, message)) => {
            let _ = writeln!(std::io::stderr().lock(), "{message}");
            ExitCode::from(code)
        }
    }
}
