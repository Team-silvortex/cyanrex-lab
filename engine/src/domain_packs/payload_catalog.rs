//! Only the embedded catalogue can describe built-in content converters.
use super::{gewyvern, meeting_minutes};
use crate::{
    models::collaboration::{ContractError, MAX_TEXT_PAYLOAD_BYTES},
    services::task_draft_import::{DraftContent, DraftText, MapOnly, TaskPayloadAdapter},
};
use serde::Deserialize;
use std::{collections::HashSet, sync::LazyLock};

const SOURCE: &str = include_str!("task-payload-catalog.json");
const INVALID: ContractError = ContractError("invalid built-in task payload catalogue");

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Catalog {
    format: String,
    version: u8,
    input: String,
    output: String,
    output_version: u8,
    language: String,
    plugins: Vec<MapOnly<Plugin>>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Plugin {
    id: String,
    name: String,
    version: u64,
    pub(super) max_input_bytes: usize,
    title_key: String,
    hint_key: String,
    outputs: Vec<MapOnly<Output>>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Output {
    id: String,
    filename: String,
    optional: bool,
}

impl Plugin {
    fn adapter(
        &'static self,
        project: fn(&[u8]) -> Result<DraftContent, ContractError>,
    ) -> TaskPayloadAdapter {
        TaskPayloadAdapter::builtin(&self.name, self.version, self.max_input_bytes, project)
    }

    pub(super) fn text(&'static self, index: usize, text: String) -> DraftText {
        // Each converter's ordered slots are checked before the catalogue is exposed.
        let output = &self.outputs[index].0;
        DraftText {
            id: &output.id,
            filename: &output.filename,
            language: "plaintext",
            text,
        }
    }
}

pub(super) struct Builtins {
    pub minutes: Plugin,
    pub gewyvern: Plugin,
}

fn valid_filename(filename: &str) -> bool {
    let Some(stem) = filename.strip_suffix(".txt") else {
        return false;
    };
    stem.len() <= 64
        && stem.as_bytes().first().is_some_and(u8::is_ascii_lowercase)
        && stem
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn validate(source: &str) -> Result<Builtins, ContractError> {
    let MapOnly(catalog): MapOnly<Catalog> = serde_json::from_str(source).map_err(|_| INVALID)?;
    if catalog.format != "cyanrex.task-payload-catalog"
        || catalog.version != 1
        || catalog.input != "application/json"
        || catalog.output != "cyanrex.task-draft"
        || catalog.output_version != 1
        || catalog.language != "plaintext"
    {
        return Err(INVALID);
    }
    let (mut minutes, mut gewyvern) = (None, None);
    let mut filenames = HashSet::new();
    for MapOnly(plugin) in catalog.plugins {
        // Pin semantics to the converter. File labels and input budgets come from the catalogue.
        let (slot, key, outputs): (_, _, &[(&str, bool)]) =
            match (plugin.id.as_str(), plugin.name.as_str(), plugin.version) {
                ("minutes", "cyanrex.meeting-minutes", 1) => (
                    &mut minutes,
                    "taskDraft.payloadMinutes",
                    &[("minutes", false), ("actions", true)],
                ),
                ("gewyvern", "gewyvern.release-gate", 1) => (
                    &mut gewyvern,
                    "taskDraft.payloadGewyvern",
                    &[("release-gate", false)],
                ),
                _ => return Err(INVALID),
            };
        if slot.is_some()
            || !(1..=MAX_TEXT_PAYLOAD_BYTES).contains(&plugin.max_input_bytes)
            || plugin.title_key != key
            || plugin.hint_key != format!("{key}Hint")
            || plugin.outputs.len() != outputs.len()
        {
            return Err(INVALID);
        }
        for (MapOnly(output), expected) in plugin.outputs.iter().zip(outputs) {
            if (output.id.as_str(), output.optional) != *expected
                || !valid_filename(&output.filename)
                || !filenames.insert(output.filename.clone())
            {
                return Err(INVALID);
            }
        }
        *slot = Some(plugin);
    }
    Ok(Builtins {
        minutes: minutes.ok_or(INVALID)?,
        gewyvern: gewyvern.ok_or(INVALID)?,
    })
}

pub(super) fn builtins() -> Result<&'static Builtins, ContractError> {
    static CHECKED: LazyLock<Result<Builtins, ContractError>> = LazyLock::new(|| validate(SOURCE));
    CHECKED.as_ref().map_err(Clone::clone)
}

/// Exact embedded JSON, including its original whitespace, after full validation.
pub fn task_payload_catalog_json() -> Result<&'static str, ContractError> {
    builtins().map(|_| SOURCE)
}

/// Preserve the original listing order independently of JSON order. A bad build exposes no adapters.
pub fn task_payload_adapters() -> Vec<TaskPayloadAdapter> {
    let Ok(packs) = builtins() else {
        return Vec::new();
    };
    vec![
        packs.gewyvern.adapter(gewyvern::project),
        packs.minutes.adapter(meeting_minutes::project),
    ]
}

#[cfg(test)]
mod tests;
