//! Report only local actions. No input fields, peer claims or delivery assertions are serialized.
use cyanrex_engine::services::federation_mdns::AnnouncementOutcome;
use serde::Serialize;

pub const MAX_OUTPUT_BYTES: usize = 512;

#[derive(Serialize)]
struct Report {
    schema_version: u8,
    kind: &'static str,
    verified: bool,
    name_ownership_verified: bool,
    outcome: &'static str,
    withdrawal_sent: bool,
    replies: Option<u16>,
}

pub fn encode(outcome: AnnouncementOutcome) -> Result<Vec<u8>, ()> {
    let (outcome, replies) = match outcome {
        AnnouncementOutcome::Withdrawn { replies } => ("withdrawn", Some(replies)),
        AnnouncementOutcome::ExistingResponse => ("existing_response", None),
        AnnouncementOutcome::CompetingProbe => ("competing_probe", None),
        AnnouncementOutcome::Conflict => ("conflict", None),
    };
    let report = Report {
        schema_version: 1,
        kind: "unverified_lan_announcement",
        verified: false,
        name_ownership_verified: false,
        outcome,
        withdrawal_sent: replies.is_some(),
        replies,
    };
    let mut bytes = serde_json::to_vec(&report).map_err(|_| ())?;
    if bytes.len() >= MAX_OUTPUT_BYTES {
        return Err(());
    }
    bytes.push(b'\n');
    Ok(bytes)
}
