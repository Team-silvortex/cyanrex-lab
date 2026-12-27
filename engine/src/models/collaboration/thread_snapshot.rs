//! The public, single-selection subset of a local cyanrex.references v1 document.
//! No transport selectors, paths, authority, full content or MIME types belong in a card.
use super::{
    validate_file_display_name, ContractError, FileTransferManifest, Sha256Digest,
    MAX_FILE_TRANSFER_BYTES,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const MAX_THREAD_SNAPSHOT_BYTES: usize = 64 * 1024;
const INVALID: ContractError = ContractError("invalid file snapshot");

#[derive(Clone, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct ThreadSnapshot(Document);

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Document {
    format: String,
    version: u8,
    title: String,
    entries: [Reference; 1],
}

// Keep the exact field order of frontend/src/features/files/snapshot.ts.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Reference {
    name: String,
    bytes: u64,
    #[serde(rename = "chunksSha256")]
    fingerprint: Sha256Digest,
    note: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    cover: Option<String>,
}

fn visible(value: &str, max: usize) -> bool {
    value.encode_utf16().count() <= max && !value.chars().any(|c| c.is_control() || matches!(
        c, '\u{061c}'|'\u{200b}'|'\u{200e}'|'\u{200f}'|'\u{2028}'..='\u{202e}'|'\u{2066}'..='\u{2069}'|'\u{feff}'
    ))
}

impl ThreadSnapshot {
    pub fn parse(encoded: &str) -> Result<Self, ContractError> {
        if encoded.len() > MAX_THREAD_SNAPSHOT_BYTES {
            return Err(INVALID);
        }
        let doc: Document = serde_json::from_str(encoded).map_err(|_| INVALID)?;
        let item = &doc.entries[0];
        validate_file_display_name(&item.name)?;
        if doc.format != "cyanrex.references"
            || doc.version != 1
            || doc.title.is_empty()
            || doc.title.trim() != doc.title
            || !visible(&doc.title, 96)
            || !visible(&item.name, 128)
            || item.bytes > MAX_FILE_TRANSFER_BYTES
            || !visible(&item.note, 512)
            || item.cover.as_ref().is_some_and(|v| {
                v.len() != 15360
                    || !v
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/'))
            })
            || serde_json::to_string(&doc).map_err(|_| INVALID)? != encoded
        {
            return Err(INVALID);
        }
        Ok(Self(doc))
    }

    pub fn name(&self) -> &str {
        &self.0.entries[0].name
    }
    pub fn byte_length(&self) -> u64 {
        self.0.entries[0].bytes
    }

    /// The ordered list is hashed as raw digest bytes, never as hex text.
    /// Publication and delivery must separately check the actual whole-file digest.
    pub fn matches(&self, manifest: &FileTransferManifest) -> bool {
        if self.name() != manifest.display_name() || self.byte_length() != manifest.byte_length() {
            return false;
        }
        let mut root = Sha256::new();
        for digest in manifest.chunk_sha256() {
            let mut bytes = [0_u8; 32];
            for (i, byte) in bytes.iter_mut().enumerate() {
                let Ok(value) = u8::from_str_radix(&digest.as_str()[i * 2..i * 2 + 2], 16) else {
                    return false;
                };
                *byte = value;
            }
            root.update(bytes);
        }
        format!("{:x}", root.finalize()) == self.0.entries[0].fingerprint.as_str()
    }
}
