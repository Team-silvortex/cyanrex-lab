//! Only the embedded catalogue can describe built-in content converters.
use super::CONVERTERS;
use crate::{
    models::collaboration::{validate_text_payload_metadata, ContractError},
    services::task_draft_import::{DraftContent, DraftText, MapOnly, TaskPayloadAdapter},
};
use serde::Deserialize;
use std::{collections::HashSet, sync::LazyLock};

const SOURCE: &str = include_str!("task-payload-catalog.json");
const INVALID: ContractError = ContractError("invalid built-in task payload catalogue");

/// Only a compiled converter can define accepted slots, input ceilings or content logic.
pub(super) struct Converter {
    pub id: &'static str,
    pub name: &'static str,
    pub version: u64,
    pub max_input_bytes: usize,
    pub title_key: &'static str,
    pub slots: &'static [OutputSlot],
    pub project: fn(&[u8]) -> Result<DraftContent, ContractError>,
}

impl Converter {
    pub(super) fn plugin(&self) -> Result<&'static Plugin, ContractError> {
        builtins()?.iter().find(|p| p.id == self.id).ok_or(INVALID)
    }
}

pub(super) struct OutputSlot {
    id: &'static str,
    language: &'static str,
    suffix: &'static str,
    optional: bool,
}

impl OutputSlot {
    pub(super) const fn text(id: &'static str, optional: bool) -> Self {
        Self {
            id,
            language: "plaintext",
            suffix: ".txt",
            optional,
        }
    }

    pub(super) const fn required(
        id: &'static str,
        language: &'static str,
        suffix: &'static str,
    ) -> Self {
        Self {
            id,
            language,
            suffix,
            optional: false,
        }
    }
}

fn default_language() -> String {
    "plaintext".to_owned()
}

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
    #[serde(default = "default_language")]
    language: String,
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
            language: &output.language,
            text,
        }
    }

    pub(super) fn optional_text(&'static self, index: usize, text: String) -> Option<DraftText> {
        // Never conceal forbidden controls on a line otherwise containing only spaces.
        let blank = text
            .chars()
            .all(|c| matches!(c, '\t' | '\n' | '\r') || (c.is_whitespace() && !c.is_control()));
        (!blank).then(|| self.text(index, text))
    }
}

fn valid_filename(output: &Output, suffix: &str) -> bool {
    let Some(stem) = output.filename.strip_suffix(suffix) else {
        return false;
    };
    stem.len() <= 64
        && stem.as_bytes().first().is_some_and(u8::is_ascii_lowercase)
        && stem
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn validate(source: &str) -> Result<Vec<Plugin>, ContractError> {
    let MapOnly(catalog): MapOnly<Catalog> = serde_json::from_str(source).map_err(|_| INVALID)?;
    if catalog.format != "cyanrex.task-payload-catalog"
        || catalog.version != 1
        || catalog.input != "application/json"
        || catalog.output != "cyanrex.task-draft"
        || catalog.output_version != 1
        || catalog.language != "plaintext"
        || catalog.plugins.len() != CONVERTERS.len()
    {
        return Err(INVALID);
    }
    let mut remaining = catalog.plugins;
    let mut checked = Vec::new();
    let mut filenames = HashSet::new();
    let mut ids = HashSet::new();
    let mut schemas = HashSet::new();
    for converter in CONVERTERS {
        let position = remaining
            .iter()
            .position(|p| p.0.id == converter.id)
            .ok_or(INVALID)?;
        let MapOnly(plugin) = remaining.swap_remove(position);
        if !ids.insert(converter.id)
            || !schemas.insert((converter.name, converter.version))
            || plugin.name != converter.name
            || plugin.version != converter.version
            || !(1..=converter.max_input_bytes).contains(&plugin.max_input_bytes)
            || plugin.title_key != converter.title_key
            || plugin.hint_key != format!("{}Hint", converter.title_key)
            || plugin.outputs.len() != converter.slots.len()
        {
            return Err(INVALID);
        }
        for (MapOnly(output), slot) in plugin.outputs.iter().zip(converter.slots) {
            if output.id != slot.id
                || output.optional != slot.optional
                || output.language != slot.language
                || validate_text_payload_metadata(&output.filename, &output.language).is_err()
                || !valid_filename(output, slot.suffix)
                || !filenames.insert(output.filename.clone())
            {
                return Err(INVALID);
            }
        }
        checked.push(plugin);
    }
    Ok(checked)
}

fn builtins() -> Result<&'static [Plugin], ContractError> {
    static CHECKED: LazyLock<Result<Vec<Plugin>, ContractError>> =
        LazyLock::new(|| validate(SOURCE));
    CHECKED.as_deref().map_err(Clone::clone)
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
    packs
        .iter()
        .zip(CONVERTERS)
        .map(|(pack, converter)| pack.adapter(converter.project))
        .collect()
}

#[cfg(test)]
mod tests;
