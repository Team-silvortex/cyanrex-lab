//! Independent fixtures for service tests. Never compiled into the application.
mod pg;
pub(crate) use pg::{historical, FrozenPg};

/// Format a current native sample with the historical 0/3/6/9 fractional digits.
/// Only used for real-clock samples, where RFC 3339's four-digit years suffice.
pub(crate) fn native_json(value: time::OffsetDateTime) -> String {
    let utc = value.to_offset(time::UtcOffset::UTC);
    let mut text = utc
        .replace_nanosecond(0)
        .unwrap()
        .format(&time::format_description::well_known::Rfc3339)
        .unwrap();
    assert_eq!(text.pop(), Some('Z'));
    let mut digits = format!("{:09}", utc.nanosecond());
    while digits.ends_with("000") {
        digits.truncate(digits.len() - 3);
    }
    if !digits.is_empty() {
        text.push('.');
        text.push_str(&digits);
    }
    text.push('Z');
    text
}
