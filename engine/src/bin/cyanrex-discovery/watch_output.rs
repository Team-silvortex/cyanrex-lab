//! One bounded NDJSON row per observed revision. Only active rows contain candidates.
use super::output::{display_candidates, line, Candidate};
use cyanrex_engine::services::federation_mdns::{PresenceOutcome, PresencePhase, PresenceSnapshot};
use serde::Serialize;

#[derive(Serialize)]
struct Report<'a> {
    schema_version: u8,
    kind: &'static str,
    snapshot_only: bool,
    verified: bool,
    name_ownership_verified: bool,
    revision: u64,
    phase: &'static str,
    candidates: Option<Vec<Candidate<'a>>>,
    outcome: Option<&'static str>,
    withdrawal_sent: bool,
}

/// Emit changed observations only. The caller must join the worker before reporting the final state.
pub fn updates<E>(
    mut snapshot: PresenceSnapshot,
    mut wait: impl FnMut(u64) -> PresenceSnapshot,
    mut emit: impl FnMut(&PresenceSnapshot) -> Result<(), E>,
) -> Result<PresenceSnapshot, E> {
    while !snapshot.phase.is_terminal() {
        emit(&snapshot)?;
        let after = snapshot.revision;
        // Timeouts can repeat a revision while slow consumers can skip intermediate revisions.
        while snapshot.revision == after {
            snapshot = wait(after);
        }
    }
    Ok(snapshot)
}

pub fn encode(
    snapshot: &PresenceSnapshot,
    joined: Option<&PresenceOutcome>,
) -> Result<Vec<u8>, ()> {
    // A terminal phase alone never proves a successful withdrawal. Require the matching join.
    let (phase, outcome) = match (snapshot.phase, joined) {
        (PresencePhase::Probing, None) => ("probing", None),
        (PresencePhase::Active, None) => ("active", None),
        (PresencePhase::Stopping, None) => ("stopping", None),
        (PresencePhase::Withdrawn, Some(PresenceOutcome::Withdrawn { .. })) => {
            ("withdrawn", Some("withdrawn"))
        }
        (PresencePhase::Conflict, Some(PresenceOutcome::ExistingResponse)) => {
            ("conflict", Some("existing_response"))
        }
        (PresencePhase::Conflict, Some(PresenceOutcome::CompetingProbe)) => {
            ("conflict", Some("competing_probe"))
        }
        (PresencePhase::Conflict, Some(PresenceOutcome::Conflict)) => {
            ("conflict", Some("conflict"))
        }
        _ => return Err(()),
    };
    let candidates = if snapshot.phase == PresencePhase::Active {
        Some(display_candidates(&snapshot.candidates)?)
    } else {
        None
    };
    line(&Report {
        schema_version: 1,
        kind: "unverified_lan_watch",
        snapshot_only: true,
        verified: false,
        name_ownership_verified: false,
        revision: snapshot.revision,
        phase,
        candidates,
        outcome,
        withdrawal_sent: snapshot.phase == PresencePhase::Withdrawn,
    })
}
