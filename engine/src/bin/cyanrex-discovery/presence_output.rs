//! Only a completed local withdrawal has a final snapshot. No partial results on conflict.
use super::output::{display_candidates, line, Candidate};
use cyanrex_engine::services::federation_mdns::PresenceOutcome;
use serde::Serialize;

#[derive(Serialize)]
struct Report<'a> {
    schema_version: u8,
    kind: &'static str,
    snapshot_only: bool,
    verified: bool,
    name_ownership_verified: bool,
    outcome: &'static str,
    withdrawal_sent: bool,
    replies: Option<u16>,
    queries: Option<u16>,
    candidates: Option<Vec<Candidate<'a>>>,
}

pub fn encode(outcome: PresenceOutcome) -> Result<Vec<u8>, ()> {
    let (outcome, replies, queries, candidates) = match &outcome {
        PresenceOutcome::Withdrawn {
            replies,
            queries,
            candidates,
        } => (
            "withdrawn",
            Some(*replies),
            Some(*queries),
            Some(display_candidates(candidates)?),
        ),
        PresenceOutcome::ExistingResponse => ("existing_response", None, None, None),
        PresenceOutcome::CompetingProbe => ("competing_probe", None, None, None),
        PresenceOutcome::Conflict => ("conflict", None, None, None),
    };
    line(&Report {
        schema_version: 1,
        kind: "unverified_lan_presence",
        snapshot_only: true,
        verified: false,
        name_ownership_verified: false,
        outcome,
        withdrawal_sent: candidates.is_some(),
        replies,
        queries,
        candidates,
    })
}
