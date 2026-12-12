//! Shared bounds and exact argument order for finite announcement modes.
use crate::probe_arguments::{parse_declaration, positive, Options};
use std::{ffi::OsString, ops::RangeInclusive, time::Duration};

pub(super) const PRESENCE_SECONDS: RangeInclusive<u32> = 4..=120;

pub fn parse_watch(args: impl IntoIterator<Item = OsString>) -> Result<(Options, Duration), ()> {
    parse_duration(args, "watch-lan", PRESENCE_SECONDS)
}

pub(super) fn parse_duration(
    args: impl IntoIterator<Item = OsString>,
    command: &str,
    durations: RangeInclusive<u32>,
) -> Result<(Options, Duration), ()> {
    let args = args.into_iter().take(26).collect::<Vec<_>>();
    let options = parse_declaration(&args, command, &["--duration-seconds"])?;
    let seconds = positive(args[24].to_str().ok_or(())?)?;
    if !durations.contains(&seconds) || seconds > options.ttl {
        return Err(());
    }
    Ok((options, Duration::from_secs(u64::from(seconds))))
}
