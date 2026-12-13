//! Convert one supplied document into a local task draft with an explicit input schema.
mod support;

use cyanrex_engine::domain_packs::{task_payload_adapters, task_payload_catalog_json};
use std::io::{self, Write};

fn main() -> Result<(), String> {
    const USAGE: &str =
        "Usage: task_payload --list | --list-json | task_payload <schema> <version> < input.json";
    let mut args = std::env::args_os().skip(1);
    let name = args.next().ok_or(USAGE)?;
    if (name == "--list" || name == "--list-json") && args.len() == 0 {
        let catalog = task_payload_catalog_json().map_err(|e| e.to_string())?;
        let mut out = io::stdout().lock();
        if name == "--list-json" {
            return out
                .write_all(catalog.as_bytes())
                .map_err(|_| "Cannot list formats".to_owned());
        }
        for adapter in task_payload_adapters() {
            let pin = adapter.input_schema();
            writeln!(
                out,
                "{} {} ({} bytes)",
                pin.name.as_str(),
                u64::from(pin.version),
                adapter.max_input_bytes()
            )
            .map_err(|_| "Cannot list formats")?;
        }
        return Ok(());
    }
    let version = args.next().ok_or(USAGE)?;
    let number = version
        .to_str()
        .ok_or(USAGE)?
        .parse::<u64>()
        .map_err(|_| USAGE)?;
    if args.next().is_some() || version != number.to_string().as_str() {
        return Err(USAGE.to_owned());
    }
    support::convert(name.to_str().ok_or(USAGE)?, number)
}
