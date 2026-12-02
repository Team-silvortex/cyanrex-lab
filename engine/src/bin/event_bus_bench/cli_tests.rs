use super::*;

fn parse(args: &[&str], database_env: Option<&OsStr>) -> Result<BenchConfig, String> {
    BenchConfig::parse_args(args.iter().map(|value| value.to_string()), database_env)
}

#[test]
fn legacy_defaults_and_cold_measurement_are_preserved() {
    let config = parse(&[], None).unwrap();
    assert_eq!(config.total_events, 200_000);
    assert_eq!(config.users, 8);
    assert_eq!(config.concurrency, 32);
    assert_eq!(config.payload_size, 128);
    assert_eq!(config.max_records, 20_000);
    assert_eq!(config.policy, "drop_oldest");
    assert_eq!(config.broadcast_buffer, 1024);
    assert_eq!(config.verify_timeout_secs, 30);
    assert_eq!(config.prefill_per_user, 0);
    assert_eq!(config.warmup_events, 0);
    assert_eq!(config.backend, "memory");
    assert!(!config.verify);
    assert!(!config.output_json);
}

#[test]
fn warm_measurement_has_explicit_per_owner_prefill_and_global_warmup() {
    let config = parse(
        &[
            "--events",
            "101",
            "--users",
            "3",
            "--concurrency",
            "8",
            "--prefill",
            "20",
            "--warmup-events",
            "31",
            "--max-records",
            "20",
            "--require-memory",
            "--json",
        ],
        None,
    )
    .unwrap();
    assert_eq!(config.total_events, 101);
    assert_eq!(config.prefill_per_user, 20);
    assert_eq!(config.warmup_events, 31);
    assert_eq!(config.users, 3);
    assert_eq!(config.concurrency, 8);
    assert!(config.output_json);
}

#[test]
fn explicit_database_override_remains_available_without_memory_requirement() {
    let config = parse(&["--database-url", "postgres://example/isolated"], None).unwrap();
    assert_eq!(config.backend, "postgres");
    assert_eq!(
        config.database_url.as_deref(),
        Some("postgres://example/isolated")
    );
    assert_eq!(
        parse(&[], Some(OsStr::new("postgres://example/isolated")))
            .unwrap()
            .backend,
        "postgres"
    );
}

#[test]
fn memory_requirement_rejects_every_nonempty_database_environment_without_exposing_it() {
    for value in ["postgres://private:secret@host/db", " ", "malformed-secret"] {
        let error = parse(&["--require-memory"], Some(OsStr::new(value))).unwrap_err();
        assert!(error.contains("--require-memory"));
        if !value.trim().is_empty() {
            assert!(!error.contains(value.trim()));
        }
        assert!(!error.contains("secret"));
    }
    assert_eq!(
        parse(&["--require-memory"], Some(OsStr::new("")))
            .unwrap()
            .backend,
        "memory"
    );
}

#[test]
fn memory_requirement_rejects_explicit_database_flag_even_if_it_is_empty() {
    for value in ["", "postgres://private:secret@host/db"] {
        let error = parse(&["--database-url", value, "--require-memory"], None).unwrap_err();
        assert!(error.contains("--require-memory"));
        assert!(!error.contains("secret"));
    }
}

#[cfg(unix)]
#[test]
fn non_unicode_database_environment_cannot_bypass_memory_requirement() {
    use std::os::unix::ffi::OsStrExt;
    let value = OsStr::from_bytes(b"private-\xff-secret");
    let error = parse(&["--require-memory"], Some(value)).unwrap_err();
    assert!(error.contains("--require-memory"));
    assert!(!error.contains("secret"));
}

#[test]
fn invalid_numeric_options_cannot_silently_fall_back_to_default_values() {
    for name in [
        "--events",
        "--users",
        "--concurrency",
        "--payload-size",
        "--max-records",
        "--broadcast-buffer",
        "--verify-timeout",
        "--prefill",
        "--warmup-events",
    ] {
        for value in ["not-a-number", "-1", "184467440737095516160"] {
            assert!(parse(&[name, value], None).is_err(), "{name} {value}");
        }
        assert!(parse(&[name], None).is_err(), "{name}");
    }
}

#[test]
fn invalid_zero_counts_are_rejected_instead_of_normalized_silently() {
    for name in [
        "--events",
        "--users",
        "--concurrency",
        "--max-records",
        "--broadcast-buffer",
        "--verify-timeout",
    ] {
        assert!(parse(&[name, "0"], None).is_err(), "{name}");
    }
    assert!(parse(
        &[
            "--payload-size",
            "0",
            "--prefill",
            "0",
            "--warmup-events",
            "0"
        ],
        None
    )
    .is_ok());
}

#[test]
fn ambiguous_unknown_or_duplicate_arguments_are_rejected() {
    for args in [
        vec!["--unknown"],
        vec!["--policy", "invalid"],
        vec!["--json", "--json"],
        vec!["--users", "3", "--users", "4"],
        vec!["--label"],
        vec!["--json", "surplus"],
        vec!["--prefill", "2", "--prefill", "3"],
    ] {
        assert!(parse(&args, None).is_err(), "{args:?}");
    }
}

#[test]
fn legacy_optional_values_are_preserved() {
    let config = parse(
        &[
            "--policy",
            "drop_new",
            "--verify",
            "--verify-timeout",
            "2",
            "--label",
            "controlled experiment",
            "--payload-size",
            "0",
        ],
        None,
    )
    .unwrap();
    assert_eq!(config.policy, "drop_new");
    assert_eq!(config.label.as_deref(), Some("controlled experiment"));
    assert!(config.verify);
    assert_eq!(config.verify_timeout_secs, 2);
    assert_eq!(config.payload_size, 0);
}

#[test]
fn phase_event_count_overflow_is_a_configuration_error() {
    let maximum = usize::MAX.to_string();
    assert!(parse(&["--events", &maximum, "--warmup-events", "1"], None).is_err());
    assert!(parse(&["--prefill", &maximum, "--users", "2"], None).is_err());
}
