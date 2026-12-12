#![cfg(target_os = "linux")]
//! Never open a host socket. A deliberately mismatched UID stops every well-formed invocation.

use std::{ffi::OsString, os::unix::ffi::OsStringExt, process::Command};

const CANARY: &str = "synthetic-announce-private-value";

fn command() -> Command {
    Command::new(env!("CARGO_BIN_EXE_cyanrex-discovery"))
}

fn arguments() -> Vec<OsString> {
    // SAFETY: read-only observation to select an identity this process cannot have.
    let uid = if unsafe { libc::getuid() } == 1 {
        "2"
    } else {
        "1"
    };
    [
        "announce-lan",
        "--uid",
        uid,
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
        "60",
        "--advertisement",
        CANARY,
        "--duration-seconds",
        "3",
    ]
    .into_iter()
    .map(Into::into)
    .collect()
}

fn reject(args: &[OsString], code: i32) {
    let result = command()
        .args(args)
        .env("CYANREX_DISCOVERY_DURATION_SECONDS", "6")
        .output()
        .unwrap();
    assert_eq!(result.status.code(), Some(code));
    assert!(result.stdout.is_empty());
    assert!(!result.stderr.is_empty() && result.stderr.len() <= 512);
    assert!(!String::from_utf8_lossy(&result.stderr).contains(CANARY));
}

#[test]
fn help_lists_all_three_explicit_modes_and_the_required_duration_within_512_bytes() {
    let result = command().arg("--help").output().unwrap();
    assert!(result.status.success() && result.stderr.is_empty());
    assert!(result.stdout.len() <= 512);
    let text = String::from_utf8(result.stdout).unwrap();
    for field in [
        "browse-lan",
        "probe-lan",
        "announce-lan",
        "--duration-seconds 3..30",
    ] {
        assert!(text.contains(field), "missing {field}");
    }
}

#[test]
fn valid_durations_reach_the_process_gate_before_raw_f0_or_interface_work() {
    for seconds in ["3", "17", "30"] {
        let mut args = arguments();
        args[20] = seconds.into();
        args[24] = seconds.into();
        reject(&args, 77);
    }
    let mut args = arguments();
    args[22] = " ".repeat(4096).into();
    reject(&args, 77);
    args[22] = " ".repeat(4097).into();
    reject(&args, 64);
}

#[test]
fn announcement_requires_the_exact_probe_fields_followed_by_one_explicit_duration() {
    let args = arguments();
    for length in 1..25 {
        reject(&args[..length], 64);
    }
    for index in (1..25).step_by(2) {
        let mut unknown = args.clone();
        unknown[index] = CANARY.into();
        reject(&unknown, 64);
    }
    let mut swapped = args.clone();
    swapped.swap(21, 23);
    swapped.swap(22, 24);
    reject(&swapped, 64);
    let mut extra = args.clone();
    extra.extend_from_slice(&args[23..]);
    reject(&extra, 64);
    for mode in ["probe-lan", "browse-lan", "ANNOUNCE-LAN", "announce"] {
        let mut other = args.clone();
        other[0] = mode.into();
        reject(&other, 64);
    }
}

#[test]
fn noncanonical_durations_invalid_probe_values_and_short_ttl_fail_before_the_gate() {
    let mut args = arguments();
    for value in [
        "",
        "0",
        "2",
        "31",
        "03",
        "-3",
        "+3",
        "3.0",
        "3 ",
        "3s",
        "4294967296",
    ] {
        args[24] = value.into();
        reject(&args, 64);
    }
    args[24] = OsString::from_vec(vec![0xff]);
    reject(&args, 64);
    for (index, value) in [
        (20, "2"),
        (20, "121"),
        (12, "2001"),
        (10, "127.0.0.1"),
        (18, "0"),
    ] {
        let mut invalid = arguments();
        invalid[index] = value.into();
        reject(&invalid, 64);
    }
}
