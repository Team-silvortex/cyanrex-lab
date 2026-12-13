use cyanrex_engine::{
    domain_packs::task_payload_adapters, models::collaboration::VersionedName,
    services::task_draft_import::TaskPayloadAdapter,
};
use std::io::{self, Read, Write};

pub fn convert(name: &str, version: u64) -> Result<(), String> {
    let schema = VersionedName {
        name: name.parse().map_err(|_| "Invalid input format")?,
        version: version.try_into().map_err(|_| "Invalid input version")?,
    };
    let adapters = task_payload_adapters();
    let adapter = TaskPayloadAdapter::select(&adapters, &schema)
        .map_err(|_| "No unique converter for this format and version")?;
    let mut input = Vec::new();
    io::stdin()
        .lock()
        .take(adapter.max_input_bytes() as u64 + 1)
        .read_to_end(&mut input)
        .map_err(|_| "Cannot read input")?;
    let draft = adapter.prepare(&input).map_err(|err| err.to_string())?;
    io::stdout()
        .lock()
        .write_all(draft.as_bytes())
        .map_err(|_| "Cannot write draft".to_owned())
}
