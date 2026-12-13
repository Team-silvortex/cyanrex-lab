//! Explicit built-in domain adapters. Module manifests do not load or authorize these providers.
pub mod ebpf_teaching;
pub mod gewyvern;
mod meeting_minutes;
mod payload_catalog;

pub use payload_catalog::{task_payload_adapters, task_payload_catalog_json};
