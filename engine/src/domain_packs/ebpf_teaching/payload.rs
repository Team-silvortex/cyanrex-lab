//! An offline lesson carries editable text only. Neither the legacy attempt parser nor
//! the typed assessment provider accepts this document as evidence.
use crate::{
    domain_packs::payload_catalog::{Converter, OutputSlot},
    models::{collaboration::ContractError, ebpf::MAX_EBPF_SOURCE_BYTES},
    services::task_draft_import::{DraftContent, MapOnly},
};
use serde::Deserialize;

pub(in crate::domain_packs) static CONVERTER: Converter = Converter {
    id: "ebpf",
    name: "cyanrex.ebpf-lesson",
    version: 1,
    // Leave space for JSON escaping. Decoded bodies still have independent text limits.
    max_input_bytes: 2 * 1024 * 1024,
    title_key: "taskDraft.payloadEbpf",
    slots: &[
        OutputSlot::required("source", "c", ".bpf.c"),
        OutputSlot::text("notes", true),
    ],
    project,
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Lesson {
    format: String,
    version: u64,
    title: String,
    source: String,
    #[serde(default)]
    notes: String,
}

fn project(bytes: &[u8]) -> Result<DraftContent, ContractError> {
    const INVALID: ContractError = ContractError("invalid teaching document");
    let MapOnly(lesson): MapOnly<Lesson> = serde_json::from_slice(bytes).map_err(|_| INVALID)?;
    if lesson.format != CONVERTER.name
        || lesson.version != CONVERTER.version
        || lesson.source.trim().is_empty()
        || lesson.source.len() > MAX_EBPF_SOURCE_BYTES
        || lesson.notes.len() > crate::models::collaboration::MAX_TEXT_PAYLOAD_BYTES
    {
        return Err(INVALID);
    }
    let plugin = CONVERTER.plugin()?;
    let mut items = vec![plugin.text(0, lesson.source)];
    items.extend(plugin.optional_text(1, lesson.notes));
    Ok(DraftContent {
        title: lesson.title,
        items,
    })
}
