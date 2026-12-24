//! Built-in lesson materials. Listing them needs neither a running host nor an evaluator.
use super::{EbpfTeachingPack, EbpfTemplate};

impl EbpfTeachingPack {
    pub fn templates() -> Vec<EbpfTemplate> {
        default_templates()
    }
}

include!("templates.inc.rs");
