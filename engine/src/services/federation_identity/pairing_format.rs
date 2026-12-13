//! Canonical public snapshot. No secret key, transport address, comparison code or operator data.
use super::{super::describe, *};
use ring::signature::{UnparsedPublicKey, ED25519};
use std::collections::HashSet;

const DOMAIN: &[u8] = b"cyanrex.federation.pairings.v1\0ed25519\0";
const ENTRY: usize = 32 + 2 + 1 + 2;
const SIGNATURE: usize = 64;
pub(crate) const MAX_BYTES: usize =
    DOMAIN.len() + 16 + 8 + 32 + 1 + MAX_LOCAL_ROTATIONS * 32 + MAX_PEERS * ENTRY + SIGNATURE;
// Each pin is added once, reapproved at most once per generation and retired at most once.
pub(crate) const MAX_REVISION: u64 =
    (MAX_PEERS * (MAX_LOCAL_ROTATIONS + 2) + MAX_LOCAL_ROTATIONS) as u64;
const INVALID: PairingError = PairingError::Storage;

pub(crate) fn encode(book: &Pairings) -> Result<Vec<u8>> {
    let mut buf = Vec::with_capacity(MAX_BYTES);
    buf.extend_from_slice(DOMAIN);
    buf.extend_from_slice(&book.registry_id);
    buf.extend_from_slice(&book.revision.to_be_bytes());
    buf.extend_from_slice(book.local.public_key());
    buf.push(book.retired.len() as u8);
    for old in &book.retired {
        buf.extend_from_slice(old.public_key());
    }
    for peer in &book.peers {
        buf.extend_from_slice(peer.identity.public_key());
        buf.extend_from_slice(&peer.protocol.to_be_bytes());
        buf.push(match peer.state {
            PeerState::Active => 1,
            PeerState::NeedsApproval => 2,
            PeerState::Rotated => 3,
            PeerState::Revoked => 4,
        });
        let successor = match &peer.successor {
            Some(pin) => {
                1 + book
                    .peers
                    .iter()
                    .position(|p| p.identity.fingerprint() == pin)
                    .ok_or(INVALID)?
            }
            None => 0,
        };
        buf.extend_from_slice(&(successor as u16).to_be_bytes());
    }
    Ok(buf)
}

fn take<const N: usize>(input: &mut &[u8]) -> Result<[u8; N]> {
    let (bytes, rest) = input.split_at_checked(N).ok_or(INVALID)?;
    *input = rest;
    bytes.try_into().map_err(|_| INVALID)
}

pub(crate) fn decode(bytes: &[u8]) -> Result<Pairings> {
    if bytes.len() > MAX_BYTES || bytes.len() < SIGNATURE {
        return Err(INVALID);
    }
    let (body, signature) = bytes.split_at(bytes.len() - SIGNATURE);
    let mut input = body.strip_prefix(DOMAIN).ok_or(INVALID)?;
    let registry_id = take(&mut input)?;
    let revision = u64::from_be_bytes(take(&mut input)?);
    let public = take::<32>(&mut input)?;
    UnparsedPublicKey::new(&ED25519, public)
        .verify(body, signature)
        .map_err(|_| INVALID)?;
    let mut seen = HashSet::new();
    let mut identity = |key: [u8; 32]| {
        if !seen.insert(key) {
            return Err(INVALID);
        }
        describe(key).map_err(|_| INVALID)
    };
    let mut book = Pairings::empty(identity(public)?, registry_id);
    book.revision = revision;
    let count = take::<1>(&mut input)?[0] as usize;
    if count > MAX_LOCAL_ROTATIONS || revision > MAX_REVISION {
        return Err(INVALID);
    }
    for _ in 0..count {
        book.retired.push(identity(take(&mut input)?)?);
    }
    if input.len() % ENTRY != 0 || input.len() / ENTRY > MAX_PEERS {
        return Err(INVALID);
    }
    let mut successors = Vec::new();
    while !input.is_empty() {
        let identity = identity(take(&mut input)?)?;
        let protocol = u16::from_be_bytes(take(&mut input)?);
        let state = match take::<1>(&mut input)?[0] {
            1 => PeerState::Active,
            2 if count != 0 => PeerState::NeedsApproval,
            3 => PeerState::Rotated,
            4 => PeerState::Revoked,
            _ => return Err(INVALID),
        };
        let index = u16::from_be_bytes(take(&mut input)?) as usize;
        if protocol == 0 || (state == PeerState::Rotated) != (index != 0) {
            return Err(INVALID);
        }
        if index != 0 {
            successors.push((book.peers.len(), index - 1));
        }
        book.peers.push(PeerRecord {
            identity,
            protocol,
            state,
            successor: None,
        });
    }
    if revision < (count + book.peers.len()) as u64 {
        return Err(INVALID);
    }
    let mut targets = HashSet::new();
    for (old, new) in successors {
        let target = book.peers.get(new).ok_or(INVALID)?;
        if old >= new || !targets.insert(new) || book.peers[old].protocol > target.protocol {
            return Err(INVALID);
        }
        book.peers[old].successor = Some(target.identity.fingerprint().clone());
    }
    Ok(book)
}
