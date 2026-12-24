//! Explicit built-in domain adapters. Module manifests do not load or authorize these providers.
pub mod ebpf_teaching;
pub mod gewyvern;
mod meeting_minutes;
mod payload_catalog;

pub(crate) use ebpf_teaching::legacy::experiment_handoff;
pub use payload_catalog::{task_payload_adapters, task_payload_catalog_json};

// The sole native composition point. Keep CLI order stable, independent of display order.
static CONVERTERS: &[&payload_catalog::Converter] = &[
    &gewyvern::CONVERTER,
    &meeting_minutes::CONVERTER,
    &ebpf_teaching::CONVERTER,
];
