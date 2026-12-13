//! Bounded explicit arguments only; no identity discovery, storage access or defaults.
use cyanrex_engine::platform_host::PlatformProcessIdentity;
use std::{ffi::OsString, path::PathBuf};

pub const USAGE: &str = concat!(
    "usage: cyanrex-node identity-init|identity-show ",
    "--uid N --gid N --groups GIDS|none --directory ABS"
);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Init,
    Show,
}

pub struct Options {
    pub mode: Mode,
    pub identity: PlatformProcessIdentity,
    pub directory: PathBuf,
}

fn positive(value: &str) -> Result<u32, ()> {
    if value.is_empty()
        || value.len() > 10
        || value.starts_with('0')
        || !value.bytes().all(|byte| byte.is_ascii_digit())
    {
        return Err(());
    }
    value.parse().map_err(|_| ())
}

pub(super) fn directory(value: &str) -> Result<PathBuf, ()> {
    if !value.starts_with('/')
        || value == "/"
        || value
            .chars()
            .any(|character| character.is_control() || character == '\\')
        || value
            .split('/')
            .skip(1)
            .any(|part| matches!(part, "" | "." | ".."))
    {
        return Err(());
    }
    Ok(PathBuf::from(value))
}

/// Accept only nine fixed-order arguments, consuming at most one excess supplied value.
pub fn parse(args: impl IntoIterator<Item = OsString>) -> Result<Options, ()> {
    let args = args.into_iter().take(10).collect::<Vec<_>>();
    if args.len() != 9 {
        return Err(());
    }
    let mut total = 0_usize;
    let text = args
        .iter()
        .map(|argument| {
            let value = argument.to_str().ok_or(())?;
            total = total.checked_add(value.len()).ok_or(())?;
            if value.len() > 4096 || total > 8192 {
                return Err(());
            }
            Ok(value)
        })
        .collect::<Result<Vec<_>, _>>()?;
    let mode = match text[0] {
        "identity-init" => Mode::Init,
        "identity-show" => Mode::Show,
        _ => return Err(()),
    };
    let (identity, directory) = process_directory(&text[1..])?;
    Ok(Options {
        mode,
        identity,
        directory,
    })
}

pub(super) fn process_directory(text: &[&str]) -> Result<(PlatformProcessIdentity, PathBuf), ()> {
    if text.len() != 8 {
        return Err(());
    }
    for (index, flag) in ["--uid", "--gid", "--groups", "--directory"]
        .iter()
        .enumerate()
    {
        if text[index * 2] != *flag {
            return Err(());
        }
    }
    let groups = if text[5] == "none" {
        Vec::new()
    } else {
        text[5]
            .split(',')
            .take(129)
            .map(positive)
            .collect::<Result<Vec<_>, _>>()?
    };
    let identity = PlatformProcessIdentity::new(positive(text[1])?, positive(text[3])?, &groups)
        .map_err(|_| ())?;
    Ok((identity, directory(text[7])?))
}
