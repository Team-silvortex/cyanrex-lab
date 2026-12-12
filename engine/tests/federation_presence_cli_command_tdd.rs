#![cfg(target_os = "linux")]
//! Even a syntactically valid command uses a mismatched UID and cannot open a host socket.

use std::{ffi::OsString, os::unix::ffi::OsStringExt, process::Command};

const CANARY: &str = "synthetic-private-presence";

fn arguments() -> Vec<OsString> {
    // SAFETY: getuid has no arguments and only reads our process identity.
    let other = if unsafe { libc::getuid() } == 1 {
        "2"
    } else {
        "1"
    };
    [
        "presence-lan",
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
fn global_help_distinguishes_each_explicit_mode_and_both_duration_ranges() {
    let output = Command::new(env!("CARGO_BIN_EXE_cyanrex-discovery"))
        .arg("--help")
        .output()
        .unwrap();
    assert!(output.status.success() && output.stderr.is_empty());
    assert!(output.stdout.len() <= 512);
    let text = String::from_utf8(output.stdout).unwrap();
    for field in [
        "browse-lan",
        "probe-lan",
        "announce-lan",
        "presence-lan",
        "--duration-seconds 3..30",
        "--duration-seconds 4..120",
    ] {
        assert!(text.contains(field), "missing {field}");
    }
}

#[test]
fn valid_durations_reach_the_gate_before_any_advertisement_decoding() {
    for seconds in ["4", "30", "31", "60", "120"] {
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
fn mode_and_time_bounds_cannot_be_inferred_or_shared_with_announce() {
    for (mode, seconds, code) in [
        ("presence-lan", "3", 64),
        ("presence-lan", "04", 64),
        ("presence-lan", "+4", 64),
        ("presence-lan", "121", 64),
        ("presence-lan", "4294967296", 64),
        ("announce-lan", "3", 77),
        ("announce-lan", "31", 64),
        ("probe-lan", "4", 64),
        ("presence", "4", 64),
    ] {
        let mut args = arguments();
        args[0] = mode.into();
        args[24] = seconds.into();
        reject(&args, code);
    }
    let mut args = arguments();
    args[24] = OsString::from_vec(vec![0xff]);
    reject(&args, 64);
    args[24] = "30".into();
    args[20] = "29".into();
    reject(&args, 64);
}

#[test]
fn presence_requires_exact_order_and_never_accepts_a_separate_peer_policy() {
    let args = arguments();
    for length in 1..args.len() {
        reject(&args[..length], 64);
    }
    for index in (1..args.len()).step_by(2) {
        let mut altered = args.clone();
        altered[index] = "--local-node".into();
        reject(&altered, 64);
    }
    let mut swapped = args.clone();
    swapped.swap(21, 23);
    swapped.swap(22, 24);
    reject(&swapped, 64);
    for flag in [
        "--protocol",
        "--require",
        "--capabilities",
        "--duration-seconds",
    ] {
        let mut altered = args.clone();
        altered.extend([OsString::from(flag), OsString::from(CANARY)]);
        reject(&altered, 64);
    }
}
