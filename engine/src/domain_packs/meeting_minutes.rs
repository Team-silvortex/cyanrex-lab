//! A meeting and its optional follow-up list become separate, editable text items.
use super::payload_catalog::builtins;
use crate::{
    models::collaboration::ContractError,
    services::task_draft_import::{DraftContent, MapOnly},
};
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MeetingMinutes {
    title: String,
    minutes: String,
    #[serde(default)]
    actions: String,
}

pub(super) fn project(bytes: &[u8]) -> Result<DraftContent, ContractError> {
    let MapOnly(notes): MapOnly<MeetingMinutes> =
        serde_json::from_slice(bytes).map_err(|_| ContractError("invalid meeting minutes"))?;
    if notes.minutes.trim().is_empty() {
        return Err(ContractError("meeting minutes must include text"));
    }
    let plugin = &builtins()?.minutes;
    let mut items = vec![plugin.text(0, notes.minutes)];
    // Keep disallowed controls visible to the common validator, even on an otherwise blank line.
    let blank = notes
        .actions
        .chars()
        .all(|c| matches!(c, '\t' | '\n' | '\r') || (c.is_whitespace() && !c.is_control()));
    if !blank {
        items.push(plugin.text(1, notes.actions));
    }
    Ok(DraftContent {
        title: notes.title,
        items,
    })
}
