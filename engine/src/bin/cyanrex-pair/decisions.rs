//! Only an explicit local input line can approve or modify a reviewed record.
use crate::{
    check,
    clock::Limit,
    config::{Exchange, Intent},
    emit, network, registry_error, report, Failure,
};
use cyanrex_engine::{
    platform_host::PlatformProcessStartup,
    services::{
        federation_discovery::NodeFingerprint,
        federation_identity::{
            pairing::{PairingError, Pairings, PeerState, MAX_LOCAL_ROTATIONS, MAX_PEERS},
            proof::{tls::approval::APPROVAL_LIFETIME, ProofError},
        },
    },
};
use data_encoding::HEXLOWER;
use serde_json::json;
use std::{
    fs::File,
    io::{self, Read},
    os::fd::AsFd,
    path::Path,
};

const INPUT: Failure = (65, "pairing decision missing, expired or malformed");
const CONFIRM: Failure = (
    65,
    "explicit confirmation does not match the reviewed operation",
);
const APPROVAL: Failure = (
    65,
    "peer approval rejected; no local change; remote result unknown",
);
fn proof_error(error: ProofError) -> Failure {
    match error {
        ProofError::Expired => registry_error(PairingError::Expired),
        ProofError::Identity(_) => (
            74,
            "local identity changed or unavailable; inspect local records",
        ),
        ProofError::ConfirmationMismatch => CONFIRM,
        _ => APPROVAL,
    }
}
const MAX_LINE: usize = 144;

fn input(limit: &mut Limit) -> Result<String, Failure> {
    let mut file = File::from(
        io::stdin()
            .as_fd()
            .try_clone_to_owned()
            .map_err(|_| INPUT)?,
    );
    read_line(&mut file, limit)
}

pub(super) fn read_line(file: &mut File, limit: &mut Limit) -> Result<String, Failure> {
    let mut bytes = [0; MAX_LINE + 1];
    let mut used = 0;
    loop {
        limit.readable(file).map_err(|_| INPUT)?;
        let n = file.read(&mut bytes[used..]).map_err(|_| INPUT)?;
        used += n;
        if n == 0 || used > MAX_LINE {
            return Err(INPUT);
        }
        limit.check().map_err(|_| INPUT)?;
        if bytes[..used].contains(&b'\n') {
            let text = bytes[..used].strip_suffix(b"\n").ok_or(INPUT)?;
            if text.is_empty()
                || text
                    .iter()
                    .any(|b| !matches!(b, b'a'..=b'z' | b'0'..=b'9' | b' ' | b'-'))
            {
                return Err(INPUT);
            }
            return String::from_utf8(text.to_vec()).map_err(|_| INPUT);
        }
    }
}

fn unchanged(
    process: &PlatformProcessStartup,
    directory: &Path,
    book: &Pairings,
) -> Result<(), Failure> {
    check(process)?;
    let actual = Pairings::read(directory).map_err(registry_error)?;
    if &actual != book {
        return Err(registry_error(PairingError::Stale));
    }
    check(process)
}

fn declined(process: &PlatformProcessStartup) -> Result<(), Failure> {
    emit(process, json!({"kind":"declined","remote_saved":null}))
}

pub(super) fn manage(
    process: &PlatformProcessStartup,
    directory: &Path,
    book: Pairings,
    revision: u64,
    peer: Option<NodeFingerprint>,
) -> Result<(), Failure> {
    if revision != book.revision() {
        return Err(registry_error(PairingError::Stale));
    }
    let local = book.local().fingerprint().as_str();
    let (prompt, expected) = if let Some(pin) = &peer {
        let Some(record) = book.find(pin) else {
            return Err(registry_error(PairingError::Conflict));
        };
        if !matches!(record.state(), PeerState::Active | PeerState::NeedsApproval) {
            return Err(registry_error(PairingError::Conflict));
        }
        (
            json!({"kind":"confirm_revoke","revision":revision,"local_node":local,
            "peer_node":pin.as_str(),"input":"revoke PEER_PIN or decline","permanent":true}),
            format!("revoke {pin}"),
        )
    } else {
        if book.retired_local_keys().len() >= MAX_LOCAL_ROTATIONS {
            return Err(registry_error(PairingError::Capacity));
        }
        let active = book
            .peers()
            .iter()
            .filter(|p| p.state() == PeerState::Active)
            .count();
        (
            json!({"kind":"confirm_rotation","revision":revision,"local_node":local,
            "active_peers_requiring_approval":active,"input":"rotate LOCAL_PIN or decline"}),
            format!("rotate {local}"),
        )
    };
    let mut limit = Limit::start(APPROVAL_LIFETIME).map_err(|_| INPUT)?;
    emit(process, prompt)?;
    let line = input(&mut limit)?;
    if line == "decline" {
        return declined(process);
    }
    if line != expected {
        return Err(CONFIRM);
    }
    check(process)?;
    limit.check().map_err(|_| INPUT)?;
    let changed = match peer {
        Some(pin) => book.revoke(directory, &pin),
        None => book.rotate_local_key(directory),
    };
    check(process)?;
    report(process, &changed.map_err(registry_error)?)
}

// Reject impossible approvals before opening a network path or releasing a signature.
// Pairings still checks the authoritative state and revision when consuming the approval.
fn admissible(book: &Pairings, exchange: &Exchange) -> Result<(), PairingError> {
    let peer = &exchange.peer;
    if book.local().fingerprint() == peer
        || book
            .retired_local_keys()
            .iter()
            .any(|id| id.fingerprint() == peer)
    {
        return Err(PairingError::Conflict);
    }
    let existing = book.find(peer);
    if let Intent::ConfirmExisting(revision) = exchange.intent {
        if book.revision() != revision {
            return Err(PairingError::Stale);
        }
        let record = existing
            .filter(|entry| entry.state() == PeerState::Active)
            .ok_or(PairingError::Conflict)?;
        if record.protocol() != exchange.protocol {
            return Err(PairingError::Protocol);
        }
        return Ok(());
    }
    let prior = if let Intent::Replace(old) = &exchange.intent {
        if existing.is_some() {
            return Err(PairingError::Conflict);
        }
        let record = book.find(old).ok_or(PairingError::Conflict)?;
        if !matches!(record.state(), PeerState::Active | PeerState::NeedsApproval) {
            return Err(PairingError::Conflict);
        }
        Some(record)
    } else {
        if existing.is_some_and(|p| p.state() != PeerState::NeedsApproval) {
            return Err(PairingError::Conflict);
        }
        existing
    };
    if existing.is_none() && book.peers().len() >= MAX_PEERS {
        return Err(PairingError::Capacity);
    }
    if prior.is_some_and(|p| p.protocol() > exchange.protocol) {
        return Err(PairingError::Protocol);
    }
    Ok(())
}

fn signature(line: &str) -> Result<[u8; 64], Failure> {
    let text = line.strip_prefix("peer ").ok_or(INPUT)?;
    if text.len() != 128 {
        return Err(INPUT);
    }
    let mut result = [0; 64];
    HEXLOWER
        .decode_mut(text.as_bytes(), &mut result)
        .map_err(|_| INPUT)?;
    Ok(result)
}

pub(super) fn exchange(
    process: &PlatformProcessStartup,
    directory: &Path,
    book: Pairings,
    exchange: Exchange,
) -> Result<(), Failure> {
    admissible(&book, &exchange).map_err(registry_error)?;
    let proof = network::prove(process, directory, book.local(), &exchange)?;
    // No peer connection remains while reading operator input. The original F2d clock
    // continues to be authoritative, including storage work and final publication.
    let mut limit = Limit::start(APPROVAL_LIFETIME).map_err(|_| INPUT)?;
    unchanged(process, directory, &book)?;
    let (replace, instruction) = match &exchange.intent {
        Intent::Replace(old) => (
            Some(old.as_str()),
            "replace OLD_PEER_PIN OTHER_CODE or decline",
        ),
        Intent::ConfirmExisting(_) => (None, "confirm-existing OTHER_CODE or decline"),
        Intent::Pair => (None, "approve OTHER_CODE or decline"),
    };
    emit(
        process,
        json!({"kind":"review","local_node":proof.local().fingerprint().as_str(),
        "peer_node":proof.peer().fingerprint().as_str(),"protocol":proof.protocol(),"replace":replace,
        "comparison_code":proof.comparison_code(),"revision":book.revision(),
        "input":instruction,"compare_independently":true,"confirm_existing":matches!(exchange.intent,Intent::ConfirmExisting(_))}),
    )?;
    let line = input(&mut limit)?;
    if line == "decline" {
        proof.decline();
        return declined(process);
    }
    let code = match &exchange.intent {
        Intent::Replace(old) => line.strip_prefix(&format!("replace {old} ")),
        Intent::Pair => line.strip_prefix("approve "),
        Intent::ConfirmExisting(_) => line.strip_prefix("confirm-existing "),
    }
    .ok_or(CONFIRM)?;
    unchanged(process, directory, &book)?;
    let (pending, bytes) = proof
        .approve(directory, &exchange.peer, exchange.protocol, code)
        .map_err(proof_error)?;
    unchanged(process, directory, &book)?;
    emit(
        process,
        json!({"kind":"approval","signature":HEXLOWER.encode(&bytes),
        "input":"peer OTHER_SIGNATURE","remote_saved":null}),
    )?;
    let remote = signature(&input(&mut limit)?)?;
    check(process)?;
    let approval = pending.verify(&remote).map_err(proof_error)?;
    check(process)?;
    let saved = match exchange.intent {
        Intent::Replace(old) => book.rotate_peer_key(directory, &old, approval),
        Intent::Pair => book.pair(directory, approval),
        Intent::ConfirmExisting(_) => {
            // A separately approved new round can help a peer whose prior write was
            // interrupted. Never rewrite an active record or claim that the peer saved it.
            unchanged(process, directory, &book)?;
            return emit(
                process,
                json!({"kind":"confirmed_existing","local_node":book.local().fingerprint().as_str(),
                "peer_node":approval.peer().fingerprint().as_str(),"revision":book.revision(),"remote_saved":null}),
            );
        }
    };
    check(process)?;
    let saved = saved.map_err(registry_error)?;
    emit(
        process,
        json!({"kind":"saved","local_node":saved.local().fingerprint().as_str(),
        "peer_node":exchange.peer.as_str(),"revision":saved.revision(),"remote_saved":null}),
    )
}
