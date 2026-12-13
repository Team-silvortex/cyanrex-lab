//! Content-only adapters compiled into the host. The input schema is selected separately
//! from the bytes and has no relationship to a stored task definition or a grant.
use super::{parser, TaskDraftPublicationPlan};
use crate::models::collaboration::{ContractError, VersionedName};

/// The only output a built-in format converter supplies. Local labels are fixed by the pack.
pub(crate) struct DraftContent {
    pub title: String,
    pub items: Vec<DraftText>,
}

pub(crate) struct DraftText {
    pub id: &'static str,
    pub filename: &'static str,
    pub language: &'static str,
    pub text: String,
}

#[derive(Clone)]
pub struct TaskPayloadAdapter {
    input_schema: VersionedName,
    max_input_bytes: usize,
    project: fn(&[u8]) -> Result<DraftContent, ContractError>,
}

impl TaskPayloadAdapter {
    pub(crate) fn builtin(
        name: &'static str,
        version: u64,
        max_input_bytes: usize,
        project: fn(&[u8]) -> Result<DraftContent, ContractError>,
    ) -> Self {
        Self {
            input_schema: VersionedName {
                name: name.parse().expect("built-in payload schema name"),
                version: version.try_into().expect("built-in payload schema version"),
            },
            max_input_bytes,
            project,
        }
    }

    /// Never try other converters after an error or choose by registration order.
    pub fn select<'a>(
        adapters: &'a [Self],
        schema: &VersionedName,
    ) -> Result<&'a Self, ContractError> {
        let mut matches = adapters.iter().filter(|a| a.input_schema() == schema);
        match (matches.next(), matches.next()) {
            (Some(adapter), None) => Ok(adapter),
            _ => Err(ContractError("expected one matching task payload adapter")),
        }
    }

    pub fn input_schema(&self) -> &VersionedName {
        &self.input_schema
    }

    pub fn max_input_bytes(&self) -> usize {
        self.max_input_bytes
    }

    pub fn prepare(&self, bytes: &[u8]) -> Result<PreparedTaskDraft, ContractError> {
        if bytes.len() > self.max_input_bytes {
            return Err(ContractError("task payload exceeds its input limit"));
        }
        (self.project)(bytes)?.prepare()
    }
}

impl DraftContent {
    pub(crate) fn prepare(self) -> Result<PreparedTaskDraft, ContractError> {
        let bytes = parser::encode(self)?;
        // Validate the exact browser download, including the cost of JSON escaping.
        let plan = TaskDraftPublicationPlan::parse_json(&bytes)?;
        Ok(PreparedTaskDraft { bytes, plan })
    }
}

/// Two views of the same local content. Neither view confers permission to publish.
pub struct PreparedTaskDraft {
    bytes: Vec<u8>,
    plan: TaskDraftPublicationPlan,
}

impl PreparedTaskDraft {
    pub fn as_bytes(&self) -> &[u8] {
        &self.bytes
    }

    pub fn into_bytes(self) -> Vec<u8> {
        self.bytes
    }

    pub fn into_publication_plan(self) -> TaskDraftPublicationPlan {
        self.plan
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::collaboration::MAX_TEXT_PAYLOAD_BYTES;

    fn text(id: &'static str, body: String) -> DraftText {
        DraftText {
            id,
            filename: "note.txt",
            language: "plaintext",
            text: body,
        }
    }

    #[test]
    fn oversized_input_never_reaches_the_converter() {
        let adapter = TaskPayloadAdapter::builtin("test.notes", 1, 1, |_| {
            panic!("over-budget input reached converter")
        });
        assert!(adapter.prepare("字".as_bytes()).is_err());
    }

    #[test]
    fn the_platform_rejects_duplicate_local_labels_from_a_pack() {
        let adapter = TaskPayloadAdapter::builtin("test.notes", 1, 1, |_| {
            Ok(DraftContent {
                title: "Notes".to_owned(),
                items: vec![text("same", String::new()), text("same", String::new())],
            })
        });
        assert!(adapter.prepare(b"x").is_err());
    }

    #[test]
    fn json_escaping_counts_against_the_portable_draft_budget() {
        // Each tab becomes two bytes. Sixteen valid items fill 8 MiB before the envelope.
        let items = [
            "a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", "o", "p",
        ]
        .into_iter()
        .map(|id| text(id, "\t".repeat(MAX_TEXT_PAYLOAD_BYTES)))
        .collect();
        let content = DraftContent {
            title: "Notes".to_owned(),
            items,
        };
        assert_eq!(
            content.prepare().err(),
            Some(ContractError("task draft exceeds its byte limit"))
        );
    }
}
