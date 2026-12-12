//! Fixed-sample arithmetic is not an executor clock override. Actual execution keeps its own clock.
//! The synthetic compiler is a marker fixture, never Clang, BPF loading or a kernel operation.
use super::*;
use crate::timestamp::UtcTimestamp;
use serde_json::Value;
use std::time::SystemTime;
use time::{format_description::well_known::Rfc3339, OffsetDateTime};

fn claim(deadline: &str) -> RunnerJobClaim {
    RunnerJobClaim {
        job_id: "synthetic-job".into(),
        kind: "ebpf_compile_check".into(),
        message: "synthetic-not-execution-evidence".into(),
        source: Some("int synthetic(void) { return 0; }\n".into()),
        program_name: Some("synthetic-program".into()),
        lease_token: "synthetic-not-a-real-lease-token".into(),
        claimed_at: "2000-01-01T00:00:00Z".parse().unwrap(),
        deadline: deadline.parse().unwrap(),
    }
}

// Exercise the actual public claim carrier with the unchanged executor expression, not a new API.
fn fixed_remaining_millis(job: &RunnerJobClaim, sample: UtcTimestamp) -> i64 {
    job.deadline
        .signed_duration_since(sample)
        .num_milliseconds()
}

#[test]
fn fixed_claim_budget_keeps_submillisecond_truncation_toward_zero_against_chrono() {
    // Serialized deadlines and signed milliseconds recorded with Chrono 0.4.45.
    for (text, nanos, expected_ms) in [
        ("1999-12-31T23:59:59.997999999Z", -2000001, -2),
        ("1999-12-31T23:59:59.998000001Z", -1999999, -1),
        ("1999-12-31T23:59:59.999Z", -1000000, -1),
        ("1999-12-31T23:59:59.999000001Z", -999999, 0),
        ("1999-12-31T23:59:59.999999999Z", -1, 0),
        ("2000-01-01T00:00:00Z", 0, 0),
        ("2000-01-01T00:00:00.000000001Z", 1, 0),
        ("2000-01-01T00:00:00.000999999Z", 999999, 0),
        ("2000-01-01T00:00:00.001Z", 1000000, 1),
        ("2000-01-01T00:00:00.001999999Z", 1999999, 1),
        ("2000-01-01T00:00:00.002000001Z", 2000001, 2),
    ] {
        let current = claim(text);
        let sample = "2000-01-01T00:00:00Z".parse().unwrap();
        let actual = fixed_remaining_millis(&current, sample);
        assert_eq!(nanos / 1_000_000, expected_ms);
        assert_eq!(actual, expected_ms);
        // A positive remaining fraction below one millisecond is still rejected by the old gate.
        assert_eq!(actual > 0, expected_ms > 0);
        if actual > 0 {
            assert_eq!(
                Duration::from_millis(actual as u64).as_millis(),
                expected_ms as u128
            );
        }
    }
}

#[test]
fn fixed_claim_budget_keeps_raw_leap_operand_policy_negative_dates_and_large_millis() {
    let cases = [
        "-262143-01-01T00:00:00Z",
        "-0001-01-01T00:00:00Z",
        "1969-12-31T23:59:59.999999999Z",
        "1969-12-31T23:59:60.250Z",
        "1970-01-01T00:00:00.250Z",
        "2016-12-31T23:59:59.999999999Z",
        "2016-12-31T23:59:60.250Z",
        "2017-01-01T00:00:00.250Z",
        "+10000-01-01T00:00:00Z",
        "+262142-12-31T23:59:59.999999999Z",
        "+262142-12-31T23:59:60.999999999Z",
    ];
    // Chrono 0.4.45 (deadline - sample).num_milliseconds() for every ordered pair.
    let expected: [[i64; 11]; 11] = [
        [
            0,
            -8272402473600000,
            -8334601228799999,
            -8334601228800250,
            -8334601228800250,
            -8336084457599999,
            -8336084457600250,
            -8336084457600250,
            -8588003529600000,
            -16544868105599999,
            -16544868105600999,
        ],
        [
            8272402473600000,
            0,
            -62198755199999,
            -62198755200250,
            -62198755200250,
            -63681983999999,
            -63681984000250,
            -63681984000250,
            -315601056000000,
            -8272465631999999,
            -8272465632000999,
        ],
        [
            8334601228799999,
            62198755199999,
            0,
            -250,
            -250,
            -1483228800000,
            -1483228800250,
            -1483228800250,
            -253402300800000,
            -8210266876800000,
            -8210266876801000,
        ],
        [
            8334601228800250,
            62198755200250,
            250,
            0,
            0,
            -1483228799749,
            -1483228800000,
            -1483228800000,
            -253402300799750,
            -8210266876799749,
            -8210266876800749,
        ],
        [
            8334601228800250,
            62198755200250,
            250,
            0,
            0,
            -1483228799749,
            -1483228800000,
            -1483228800000,
            -253402300799750,
            -8210266876799749,
            -8210266876800749,
        ],
        [
            8336084457599999,
            63681983999999,
            1483228800000,
            1483228799749,
            1483228799749,
            0,
            -250,
            -250,
            -251919072000000,
            -8208783648000000,
            -8208783648001000,
        ],
        [
            8336084457600250,
            63681984000250,
            1483228800250,
            1483228800000,
            1483228800000,
            250,
            0,
            0,
            -251919071999750,
            -8208783647999749,
            -8208783648000749,
        ],
        [
            8336084457600250,
            63681984000250,
            1483228800250,
            1483228800000,
            1483228800000,
            250,
            0,
            0,
            -251919071999750,
            -8208783647999749,
            -8208783648000749,
        ],
        [
            8588003529600000,
            315601056000000,
            253402300800000,
            253402300799750,
            253402300799750,
            251919072000000,
            251919071999750,
            251919071999750,
            0,
            -7956864575999999,
            -7956864576000999,
        ],
        [
            16544868105599999,
            8272465631999999,
            8210266876800000,
            8210266876799749,
            8210266876799749,
            8208783648000000,
            8208783647999749,
            8208783647999749,
            7956864575999999,
            0,
            -1000,
        ],
        [
            16544868105600999,
            8272465632000999,
            8210266876801000,
            8210266876800749,
            8210266876800749,
            8208783648001000,
            8208783648000749,
            8208783648000749,
            7956864576000999,
            1000,
            0,
        ],
    ];
    assert_eq!(cases.len(), expected.len());
    for (i, deadline) in cases.into_iter().enumerate() {
        let current = claim(deadline);
        for (j, input) in cases.into_iter().enumerate() {
            let sample = input.parse().unwrap();
            assert_eq!(fixed_remaining_millis(&current, sample), expected[i][j]);
        }
    }
    // These are the old operand-local leap assumptions, not flattened POSIX subtraction.
    let leap = claim("2016-12-31T23:59:60.250Z");
    let next = "2017-01-01T00:00:00.250Z".parse().unwrap();
    assert_eq!(fixed_remaining_millis(&leap, next), 0);
    let next = claim("2017-01-01T00:00:00.250Z");
    let leap = "2016-12-31T23:59:60.250Z".parse().unwrap();
    assert_eq!(fixed_remaining_millis(&next, leap), 0);
}

#[tokio::test]
async fn actual_control_probe_keeps_native_observed_at_json_without_compile_configuration() {
    let mut job = claim("2000-01-01T00:00:00Z");
    job.kind = "control_probe".into();
    job.source = Some("#include \"synthetic-blocked-header\"\n".into());
    let before: OffsetDateTime = SystemTime::now().into();
    let result = execute_runner_job("synthetic-agent", &job, None).await;
    let after: OffsetDateTime = SystemTime::now().into();
    assert_eq!(result.state, RunnerJobResultState::Succeeded);
    assert_eq!(result.message, "control probe completed");
    let output: Value = serde_json::from_str(result.output.as_deref().unwrap()).unwrap();
    assert_eq!(output.as_object().unwrap().len(), 5);
    assert_eq!(output["agent_id"], "synthetic-agent");
    assert_eq!(output["echo"], "synthetic-not-execution-evidence");
    assert_eq!(output["arch"], std::env::consts::ARCH);
    assert!(
        output["kernel_release"].is_null()
            || output["kernel_release"]
                .as_str()
                .is_some_and(|value| !value.is_empty() && value.chars().count() <= 128)
    );
    let observed =
        OffsetDateTime::parse(output["observed_at"].as_str().unwrap(), &Rfc3339).unwrap();
    assert!(before <= observed && observed <= after);
    assert_eq!(
        output["observed_at"],
        crate::timestamp_fixtures::native_json(observed)
    );
    assert!(output.get("source").is_none());
    assert!(output.get("lease_token").is_none());
}

struct MarkerCompiler {
    root: PathBuf,
    config: RunnerCompileExecutorConfig,
}

impl MarkerCompiler {
    fn new() -> Self {
        let root = std::env::temp_dir().join(format!("cyanrex-executor-time-{}", Uuid::new_v4()));
        create_private_directory(&root).unwrap();
        let compiler_path = root.join("clang-synthetic-marker");
        write_private_file(
            &compiler_path,
            b"#!/bin/sh\n: > ../compiler-invoked.marker\nexit 99\n",
        )
        .unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&compiler_path, fs::Permissions::from_mode(0o700)).unwrap();
        }
        let config = RunnerCompileExecutorConfig {
            compiler_path,
            work_root: root.join("work"),
        };
        Self { root, config }
    }

    fn assert_not_dispatched(&self) {
        assert!(
            !self.config.work_root.exists(),
            "early rejection must not create compile work root"
        );
        assert!(
            !self
                .config
                .work_root
                .join("compiler-invoked.marker")
                .exists(),
            "early rejection must not spawn the marker compiler"
        );
        assert_eq!(fs::read_dir(&self.root).unwrap().count(), 1);
    }
}

impl Drop for MarkerCompiler {
    fn drop(&mut self) {
        // Only the UUID-scoped fixture directory created above is owned by this cleanup.
        fs::remove_dir_all(&self.root).unwrap();
    }
}

#[tokio::test]
async fn actual_expired_compile_claims_fail_before_workspace_creation_or_compiler_dispatch() {
    let fixture = MarkerCompiler::new();
    for deadline in [
        "1969-12-31T23:59:59.999999999Z",
        "2000-01-01T00:00:00Z",
        "2016-12-31T23:59:60.250Z",
    ] {
        let result =
            execute_runner_job("synthetic-agent", &claim(deadline), Some(&fixture.config)).await;
        assert_eq!(result.state, RunnerJobResultState::Failed);
        assert_eq!(result.message, "compile-check deadline already expired");
        assert!(result.output.is_none());
        fixture.assert_not_dispatched();
    }
}

#[tokio::test]
async fn actual_compile_gate_keeps_config_source_and_source_policy_priority_before_expiry() {
    let fixture = MarkerCompiler::new();
    let mut job = claim("2000-01-01T00:00:00Z");
    job.source = None;
    let result = execute_runner_job("synthetic-agent", &job, None).await;
    assert_eq!(result.state, RunnerJobResultState::Failed);
    assert_eq!(result.message, "remote compile checking is disabled");
    assert!(result.output.is_none());
    let result = execute_runner_job("synthetic-agent", &job, Some(&fixture.config)).await;
    assert_eq!(result.state, RunnerJobResultState::Failed);
    assert_eq!(result.message, "compile-check job has no source");
    assert!(result.output.is_none());
    for (source, message) in [
        (" ", "compile-check source failed text validation"),
        (
            "#include \"synthetic-blocked-header\"\n",
            "compile-check includes must be literal safe system headers",
        ),
        (
            "#if __has_include(\"synthetic\")\n#endif\n",
            "compile-check source uses a blocked file lookup directive",
        ),
    ] {
        job.source = Some(source.into());
        let result = execute_runner_job("synthetic-agent", &job, Some(&fixture.config)).await;
        assert_eq!(result.state, RunnerJobResultState::Failed);
        assert_eq!(result.message, message);
        assert!(result.output.is_none());
    }
    fixture.assert_not_dispatched();
}
