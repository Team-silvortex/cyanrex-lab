#![cfg(target_os = "linux")]
//! Always use a mismatched identity, including for valid syntax. No live interface is used.

use std::{ffi::OsString, os::unix::ffi::OsStringExt, process::Command};

const CANARY: &str = "synthetic-private-watch";

fn arguments() -> Vec<OsString> {
    // SAFETY: getuid reads the identity of this process and takes no arguments.
    let other = if unsafe { libc::getuid() } == 1 {
        "2"
    } else {
        "1"
    };
    [
        "watch-lan",
        "--uid",
        other,
        "--gid",
        "1",
        "--groups",
        "none",
        "--interface",
        "no-such-lan",
        "--address",
        "10.23.0.1",
        "--timeout-ms",
        "2000",
        "--instance",
        "node-one",
        "--host",
        "host-one",
        "--port",
        "4433",
        "--ttl",
        "120",
        "--advertisement",
        CANARY,
        "--duration-seconds",
        "4",
    ]
    .into_iter()
    .map(Into::into)
    .collect()
}

fn reject(args: &[OsString], code: i32) {
    let output = Command::new(env!("CARGO_BIN_EXE_cyanrex-discovery"))
        .args(args)
        .env("CYANREX_DISCOVERY_DURATION_SECONDS", "60")
        .output()
        .unwrap();
    assert_eq!(output.status.code(), Some(code));
    assert!(output.stdout.is_empty());
    assert!(!output.stderr.is_empty() && output.stderr.len() <= 512);
    assert!(!String::from_utf8_lossy(&output.stderr).contains(CANARY));
}

#[test]
fn watch_is_an_explicit_mode_with_bounded_help() {
    let output = Command::new(env!("CARGO_BIN_EXE_cyanrex-discovery"))
        .arg("--help")
        .output()
        .unwrap();
    assert!(output.status.success() && output.stderr.is_empty());
    assert!(output.stdout.len() <= 512);
    let text = String::from_utf8(output.stdout).unwrap();
    assert!(text.lines().any(|line| line.contains("watch-lan")
        && line.contains("--duration-seconds 4..120")
        && line.contains("TTL>=duration")));
}

#[test]
fn watch_checks_identity_before_decoding_any_declaration_or_opening_the_network() {
    for seconds in ["4", "31", "120"] {
        let mut args = arguments();
        args[20] = seconds.into();
        args[24] = seconds.into();
        reject(&args, 77);
    }
    let mut args = arguments();
    args[22] = "x".repeat(4096).into();
    reject(&args, 77);
    args[22] = "x".repeat(4097).into();
    reject(&args, 64);
}

#[test]
fn watch_is_bounded_by_duration_ttl_and_exact_arguments() {
    let args = arguments();
    for length in 1..args.len() {
        reject(&args[..length], 64);
    }
    for (index, value) in [
        (0, "watch"),
        (0, "watch-lan-extra"),
        (20, "3"),
        (23, "--local-node"),
        (24, "3"),
        (24, "04"),
        (24, "+4"),
        (24, "121"),
        (24, "4294967296"),
    ] {
        let mut changed = args.clone();
        changed[index] = value.into();
        reject(&changed, 64);
    }
    let mut changed = args.clone();
    changed[24] = OsString::from_vec(vec![0xff]);
    reject(&changed, 64);
    let mut swapped = args.clone();
    swapped.swap(21, 23);
    swapped.swap(22, 24);
    reject(&swapped, 64);
    for flag in [
        "--duration-seconds",
        "--require",
        "--protocol",
        "--capabilities",
    ] {
        let mut changed = args.clone();
        changed.extend([OsString::from(flag), OsString::from(CANARY)]);
        reject(&changed, 64);
    }
}
