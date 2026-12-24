//! A meeting and its optional follow-up list become separate, editable text items.
use super::payload_catalog::{Converter, OutputSlot};
use crate::{
    models::collaboration::ContractError,
    services::task_draft_import::{DraftContent, MapOnly},
};
use serde::Deserialize;

pub(super) static CONVERTER: Converter = Converter {
    id: "minutes",
    name: "cyanrex.meeting-minutes",
    version: 1,
    max_input_bytes: crate::models::collaboration::MAX_TEXT_PAYLOAD_BYTES,
    title_key: "taskDraft.payloadMinutes",
    slots: &[
        OutputSlot::text("minutes", false),
        OutputSlot::text("actions", true),
    ],
    project,
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MeetingMinutes {
    title: String,
    minutes: String,
    #[serde(default)]
    actions: String,
}

fn project(bytes: &[u8]) -> Result<DraftContent, ContractError> {
    let MapOnly(notes): MapOnly<MeetingMinutes> =
        serde_json::from_slice(bytes).map_err(|_| ContractError("invalid meeting minutes"))?;
    if notes.minutes.trim().is_empty() {
        return Err(ContractError("meeting minutes must include text"));
    }
    let plugin = CONVERTER.plugin()?;
    let mut items = vec![plugin.text(0, notes.minutes)];
    items.extend(plugin.optional_text(1, notes.actions));
    Ok(DraftContent {
        title: notes.title,
        items,
    })
}
