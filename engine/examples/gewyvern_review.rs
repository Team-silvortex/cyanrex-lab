//! Offline stdin -> stdout adapter. Reads only an existing validation report.
mod support;

fn main() -> Result<(), String> {
    if std::env::args_os().len() != 1 {
        return Err("Usage: gewyvern_review < release-gate.json > review-draft.json".to_owned());
    }
    support::convert("gewyvern.release-gate", 1)
}
