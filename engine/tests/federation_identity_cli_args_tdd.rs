#![cfg(target_os = "linux")]
//! Pure argument checks never prepare a process or touch identity storage.
#[path = "../src/bin/cyanrex-node/arguments.rs"]
mod arguments;

use arguments::{parse, Mode, USAGE};
use std::{cell::Cell, ffi::OsString, os::unix::ffi::OsStringExt, path::Path};

fn valid() -> Vec<OsString> {
    [
        "identity-init",
        "--uid",
        "1000",
        "--gid",
        "1001",
        "--groups",
        "2,1001",
        "--directory",
        "/absent-synthetic-fixture/identity",
    ]
    .into_iter()
    .map(Into::into)
    .collect()
}

fn changed(index: usize, value: impl Into<OsString>) -> Vec<OsString> {
    let mut args = valid();
    args[index] = value.into();
    args
}

#[test]
fn explicit_init_and_show_parse_without_accessing_the_selected_directory() {
    assert!(USAGE.starts_with("usage: cyanrex-node identity-init|identity-show "));
    assert!(USAGE.len() <= 256 && !USAGE.contains("/absent-synthetic-fixture"));
    let options = parse(valid()).unwrap();
    assert_eq!(options.mode, Mode::Init);
    assert_eq!(
        options.directory,
        Path::new("/absent-synthetic-fixture/identity")
    );
    let _: cyanrex_engine::platform_host::PlatformProcessIdentity = options.identity;
    assert_eq!(parse(changed(0, "identity-show")).unwrap().mode, Mode::Show);
    assert_eq!(valid().len(), 9);
}

#[test]
fn missing_extra_help_aliases_and_other_modes_are_rejected() {
    for length in 0..9 {
        assert!(parse(valid().into_iter().take(length)).is_err());
    }
    let mut extra = valid();
    extra.push("secret-synthetic-extra".into());
    assert!(parse(extra).is_err());
    for mode in [
        "",
        "--help",
        "--version",
        "init",
        "show",
        "serve",
        "identity-init ",
        "IDENTITY-INIT",
    ] {
        assert!(parse(changed(0, mode)).is_err());
    }
}

#[test]
fn flags_are_fixed_order_without_duplicates_defaults_or_network_opt_ins() {
    for index in [1, 3, 5, 7] {
        for flag in [
            "--uid",
            "--gid",
            "--groups",
            "--directory",
            "--config",
            "--relay",
            "--force",
        ] {
            if valid()[index] != flag {
                assert!(parse(changed(index, flag)).is_err());
            }
        }
    }
    let mut reordered = valid();
    reordered.swap(1, 3);
    reordered.swap(2, 4);
    assert!(parse(reordered).is_err());
}

#[test]
fn infinite_iterators_are_consumed_only_to_one_excess_argument() {
    let count = Cell::new(0);
    let values = valid()
        .into_iter()
        .chain(std::iter::repeat(OsString::from("extra")));
    assert!(parse(values.inspect(|_| count.set(count.get() + 1))).is_err());
    assert_eq!(count.get(), 10);
}

#[test]
fn every_argument_rejects_non_utf8_and_excess_raw_length_without_lossy_conversion() {
    for index in 0..9 {
        assert!(parse(changed(index, OsString::from_vec(vec![0xff, 0xfe]))).is_err());
        assert!(parse(changed(index, "x".repeat(4097))).is_err());
    }
    let mut excessive = valid();
    for argument in excessive.iter_mut().take(3) {
        *argument = "x".repeat(4096).into();
    }
    assert!(parse(excessive).is_err());
}

#[test]
fn selected_uid_gid_are_canonical_positive_and_keep_the_original_process_policy() {
    for index in [2, 4] {
        for value in [
            "",
            "0",
            "01",
            "+1",
            "-1",
            " 1",
            "1 ",
            "1.0",
            "1e3",
            "4294967295",
            "4294967296",
            "00000000001",
        ] {
            assert!(parse(changed(index, value)).is_err(), "index {index}");
        }
        for value in ["1", "4294967294"] {
            assert!(parse(changed(index, value)).is_ok());
        }
    }
}

#[test]
fn groups_require_explicit_none_or_a_sorted_unique_bounded_positive_list() {
    for groups in ["none", "1", "1,2,4294967294"] {
        assert!(parse(changed(6, groups)).is_ok());
    }
    for groups in [
        "",
        "NONE",
        "none,1",
        "0",
        "01",
        "+1",
        "2,1",
        "1,1",
        "1,,2",
        ",1",
        "1,",
        "1, 2",
        "4294967295",
        "4294967296",
    ] {
        assert!(parse(changed(6, groups)).is_err());
    }
    let groups = |count| {
        (1..=count)
            .map(|value: u32| value.to_string())
            .collect::<Vec<_>>()
            .join(",")
    };
    assert!(parse(changed(6, groups(128))).is_ok());
    assert!(parse(changed(6, groups(129))).is_err());
}

#[test]
fn directory_is_an_explicit_absolute_lexically_canonical_path_not_a_url_or_implicit_home() {
    for path in [
        "/tmp/synthetic-identity",
        "/tmp/合成身份",
        "/tmp/with space",
    ] {
        assert!(parse(changed(8, path)).is_ok());
    }
    for path in [
        "",
        "/",
        ".",
        "identity",
        "~/identity",
        "file:///tmp/identity",
        "/tmp/",
        "//tmp/identity",
        "/tmp//identity",
        "/tmp/./identity",
        "/tmp/../identity",
        "/tmp/identity/..",
        "/tmp/line\nidentity",
        "/tmp/tab\tidentity",
        "/tmp/\0identity",
        "/tmp/control\u{85}identity",
        "/tmp/back\\identity",
    ] {
        assert!(parse(changed(8, path)).is_err());
    }
    assert!(parse(changed(8, format!("/{}", "a".repeat(4095)))).is_ok());
}
