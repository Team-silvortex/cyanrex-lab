//! Private queue policy, frozen before replacing its clock carrier; no SQL or kernel execution.
use super::*;

type Stamp = crate::timestamp::UtcTimestamp;
type Span = crate::timestamp::TimestampSpan;

fn stamp(input: &str) -> Stamp {
    input.parse().unwrap()
}

fn record(id: &str, state: RunnerJobState, created_at: Stamp) -> JobRecord {
    JobRecord {
        job_id: id.into(),
        kind: COMPILE_JOB_KIND,
        state,
        target_agent_id: Some("synthetic-agent".into()),
        assigned_agent_id: Some("synthetic-agent".into()),
        owner_username: Some("synthetic-owner".into()),
        message: "synthetic message".into(),
        source: Some("int synthetic(void) { return 0; }".into()),
        source_bytes: Some(33),
        program_name: Some("synthetic".into()),
        timeout_seconds: 20,
        lease_token: Some("l".repeat(64)),
        result_message: Some("synthetic result".into()),
        output: Some("synthetic output".into()),
        created_at,
        claimed_at: Some(created_at),
        deadline: None,
        completed_at: None,
    }
}

fn states() -> [RunnerJobState; 7] {
    [
        RunnerJobState::Queued,
        RunnerJobState::Claimed,
        RunnerJobState::CancelRequested,
        RunnerJobState::Succeeded,
        RunnerJobState::Failed,
        RunnerJobState::Cancelled,
        RunnerJobState::Expired,
    ]
}

#[test]
fn queued_owned_work_expires_at_inclusive_35_seconds_without_changing_lease_fields() {
    let created = stamp("2000-01-01T00:00:00.000000001Z");
    let boundary = created + Span::seconds(35);
    for (now, expired) in [
        (boundary - Span::nanoseconds(1), false),
        (boundary, true),
        (boundary + Span::nanoseconds(1), true),
        (created - Span::seconds(1), false),
    ] {
        let mut job = record("synthetic-job", RunnerJobState::Queued, created);
        job.deadline = Some(created + Span::seconds(100));
        let expected_deadline = job.deadline;
        let mut jobs = HashMap::from([("synthetic-job".into(), job)]);
        reap(&mut jobs, now);
        let actual = &jobs["synthetic-job"];
        assert_eq!(actual.state == RunnerJobState::Expired, expired);
        assert_eq!(actual.source.is_none(), expired);
        assert_eq!(actual.completed_at, expired.then_some(now));
        assert_eq!(actual.created_at, created);
        assert_eq!(actual.claimed_at, Some(created));
        assert_eq!(actual.deadline, expected_deadline);
        assert_eq!(actual.lease_token.as_deref(), Some("l".repeat(64).as_str()));
        assert_eq!(actual.assigned_agent_id.as_deref(), Some("synthetic-agent"));
        assert_eq!(actual.output.as_deref(), Some("synthetic output"));
    }
    let mut staff = record("synthetic-staff", RunnerJobState::Queued, created);
    staff.owner_username = None;
    let mut jobs = HashMap::from([("synthetic-staff".into(), staff)]);
    reap(&mut jobs, created + Span::seconds(3600));
    assert_eq!(jobs["synthetic-staff"].state, RunnerJobState::Queued);
    assert!(jobs["synthetic-staff"].source.is_some());
}

#[test]
fn claimed_and_cancellation_pending_deadlines_expire_strictly_after_not_at_equality() {
    let created = stamp("2000-01-01T00:00:00.000000001Z");
    let deadline = created + Span::seconds(60);
    for state in [RunnerJobState::Claimed, RunnerJobState::CancelRequested] {
        for (now, expired) in [
            (deadline - Span::nanoseconds(1), false),
            (deadline, false),
            (deadline + Span::nanoseconds(1), true),
            (created - Span::seconds(1), false),
        ] {
            let mut job = record("synthetic-job", state, created);
            job.deadline = Some(deadline);
            let mut jobs = HashMap::from([("synthetic-job".into(), job)]);
            reap(&mut jobs, now);
            let actual = &jobs["synthetic-job"];
            assert_eq!(
                actual.state,
                if expired {
                    RunnerJobState::Expired
                } else {
                    state
                }
            );
            assert_eq!(actual.completed_at, expired.then_some(now));
            assert_eq!(actual.source.is_none(), expired);
            assert_eq!(actual.deadline, Some(deadline));
            assert_eq!(actual.claimed_at, Some(created));
        }
        let mut jobs = HashMap::from([(
            "synthetic-job".into(),
            record("synthetic-job", state, created),
        )]);
        reap(&mut jobs, created + Span::seconds(3600));
        assert_eq!(jobs["synthetic-job"].state, state);
        assert!(jobs["synthetic-job"].deadline.is_none());
        assert!(jobs["synthetic-job"].completed_at.is_none());
    }
}

#[test]
fn completion_retention_is_signed_inclusive_and_not_limited_to_terminal_states() {
    let completed = stamp("2000-01-01T00:00:00.000000001Z");
    let boundary = completed + Span::seconds(900);
    for state in states() {
        for (now, retained) in [
            (boundary - Span::nanoseconds(1), true),
            (boundary, true),
            (boundary + Span::nanoseconds(1), false),
            (completed - Span::seconds(1), true),
        ] {
            let mut job = record("synthetic-job", state, completed);
            // Isolate retention: neither queue ownership nor an active deadline can expire it.
            job.owner_username = None;
            job.completed_at = Some(completed);
            let mut jobs = HashMap::from([("synthetic-job".into(), job)]);
            reap(&mut jobs, now);
            assert_eq!(jobs.len(), usize::from(retained));
            if retained {
                assert_eq!(jobs["synthetic-job"].state, state);
                assert_eq!(jobs["synthetic-job"].completed_at, Some(completed));
            }
        }
        let mut job = record("synthetic-job", state, completed);
        job.owner_username = None;
        let mut jobs = HashMap::from([("synthetic-job".into(), job)]);
        reap(&mut jobs, completed + Span::seconds(1_000_000));
        assert_eq!(jobs["synthetic-job"].state, state);
        assert!(jobs["synthetic-job"].completed_at.is_none());
    }
}

#[test]
fn first_observed_expiry_uses_that_sweep_time_and_later_sweeps_never_extend_it() {
    let created = stamp("2000-01-01T00:00:00.123456789Z");
    let observed = created + Span::seconds(100);
    for state in [
        RunnerJobState::Queued,
        RunnerJobState::Claimed,
        RunnerJobState::CancelRequested,
    ] {
        let mut job = record("synthetic-job", state, created);
        job.deadline = Some(created + Span::seconds(40));
        let mut expected = serde_json::to_value(view(&job)).unwrap();
        expected["state"] = serde_json::json!("expired");
        expected["completed_at"] = serde_json::to_value(observed).unwrap();
        let mut jobs = HashMap::from([("synthetic-job".into(), job)]);
        reap(&mut jobs, observed);
        let actual = &jobs["synthetic-job"];
        assert_eq!(serde_json::to_value(view(actual)).unwrap(), expected);
        assert!(actual.source.is_none());
        assert_eq!(actual.lease_token.as_deref(), Some("l".repeat(64).as_str()));
        reap(&mut jobs, observed + Span::seconds(900));
        assert_eq!(jobs["synthetic-job"].completed_at, Some(observed));
        reap(
            &mut jobs,
            observed + Span::seconds(900) + Span::nanoseconds(1),
        );
        assert!(jobs.is_empty());
    }
}

#[test]
fn raw_leap_signed_age_and_ordered_deadline_match_independent_chrono_policy() {
    // Frozen Chrono 0.4.45 decision thresholds. Each row holds a canonical time
    // and the first sample index strictly past it, at least 35 s old, and over
    // 900 s old respectively. An index of 8 is beyond the last sample.
    let values = [
        ("1969-12-31T23:59:59.999999999Z", 1, 3, 3),
        ("1969-12-31T23:59:60.250Z", 2, 3, 3),
        ("1970-01-01T00:00:00.250Z", 3, 3, 3),
        ("2016-12-31T23:59:59.999999999Z", 4, 6, 7),
        ("2016-12-31T23:59:60.250Z", 5, 6, 8),
        ("2017-01-01T00:00:00.250Z", 6, 6, 8),
        ("2017-01-01T00:00:35.250Z", 7, 7, 8),
        ("2017-01-01T00:15:00.250Z", 8, 8, 8),
    ];
    for (seen_input, past_deadline, queue_expiry, eviction) in values {
        let seen = stamp(seen_input);
        for (index, (now_input, ..)) in values.into_iter().enumerate() {
            let now = stamp(now_input);
            for state in states() {
                for owned in [false, true] {
                    for with_deadline in [false, true] {
                        for with_completion in [false, true] {
                            let mut job = record("synthetic-job", state, seen);
                            job.owner_username = owned.then(|| "synthetic-owner".into());
                            job.deadline = with_deadline.then_some(seen);
                            job.completed_at = with_completion.then_some(seen);
                            let expired =
                                (state == RunnerJobState::Queued && owned && index >= queue_expiry)
                                    || (matches!(
                                        state,
                                        RunnerJobState::Claimed | RunnerJobState::CancelRequested
                                    ) && with_deadline
                                        && index >= past_deadline);
                            let expected_completed = if expired {
                                Some(now_input)
                            } else {
                                with_completion.then_some(seen_input)
                            };
                            let retained = expired || !with_completion || index < eviction;
                            let mut jobs = HashMap::from([("synthetic-job".into(), job)]);
                            reap(&mut jobs, now);
                            assert_eq!(jobs.len(), usize::from(retained));
                            if let Some(actual) = jobs.get("synthetic-job") {
                                assert_eq!(
                                    actual.state,
                                    if expired {
                                        RunnerJobState::Expired
                                    } else {
                                        state
                                    }
                                );
                                assert_eq!(actual.source.is_none(), expired);
                                assert_eq!(
                                    serde_json::to_value(actual.completed_at).unwrap(),
                                    serde_json::to_value(expected_completed).unwrap()
                                );
                                assert_eq!(actual.created_at, seen);
                                assert_eq!(actual.claimed_at, Some(seen));
                                assert_eq!(actual.deadline, with_deadline.then_some(seen));
                            }
                        }
                    }
                }
            }
        }
    }
}

#[test]
fn claim_selects_raw_oldest_keeps_original_nanos_and_takes_only_its_source() {
    let queue = RunnerJobQueue::default();
    let inputs = [
        ("nano-later", "2017-01-01T00:00:01.000000002Z"),
        ("ordinary-next", "2017-01-01T00:00:00.250Z"),
        ("raw-oldest", "2016-12-31T23:59:60.250Z"),
        ("nano-earlier", "2017-01-01T00:00:01.000000001Z"),
    ];
    for (id, input) in inputs {
        let mut job = record(id, RunnerJobState::Queued, stamp(input));
        job.owner_username = None;
        job.claimed_at = None;
        job.assigned_agent_id = None;
        job.lease_token = None;
        queue.jobs().insert(id.into(), job);
    }
    assert_eq!(
        queue
            .inventory()
            .jobs
            .iter()
            .map(|job| job.job_id.as_str())
            .collect::<Vec<_>>(),
        ["raw-oldest", "ordinary-next", "nano-earlier", "nano-later"]
    );
    let claim = queue
        .claim("synthetic-agent", 1, &[COMPILE_CAPABILITY.into()])
        .unwrap()
        .unwrap();
    assert_eq!(claim.job_id, "raw-oldest");
    assert_eq!(
        claim.source.as_deref(),
        Some("int synthetic(void) { return 0; }")
    );
    assert_eq!(claim.deadline - claim.claimed_at, Span::seconds(20));
    let jobs = queue.jobs();
    let selected = &jobs[&claim.job_id];
    assert_eq!(selected.created_at, stamp("2016-12-31T23:59:60.250Z"));
    assert_eq!(selected.claimed_at, Some(claim.claimed_at));
    assert_eq!(selected.deadline, Some(claim.deadline));
    assert_eq!(
        selected.lease_token.as_deref(),
        Some(claim.lease_token.as_str())
    );
    assert!(selected.source.is_none());
    assert_eq!(
        jobs["nano-earlier"].created_at,
        stamp("2017-01-01T00:00:01.000000001Z")
    );
    assert!(jobs["ordinary-next"].source.is_some());
    assert!(jobs["nano-earlier"].source.is_some());
    assert!(jobs["nano-later"].source.is_some());
}

fn completion(agent: &str, token: String, state: RunnerJobResultState) -> RunnerJobResultRequest {
    RunnerJobResultRequest {
        agent_id: agent.into(),
        job_id: "synthetic-job".into(),
        lease_token: token,
        state,
        message: Some("synthetic completion".into()),
        output: None,
    }
}

#[test]
fn owner_agent_and_lease_checks_preserve_cancel_and_acknowledgement_transitions() {
    let queue = RunnerJobQueue::default();
    let mut job = record(
        "synthetic-job",
        RunnerJobState::Claimed,
        stamp("2000-01-01T00:00:00Z"),
    );
    job.deadline = Some(stamp("2100-01-01T00:00:00Z"));
    queue.jobs().insert("synthetic-job".into(), job);
    assert_eq!(
        queue.job_for_owner("synthetic-job", "another-owner").err(),
        Some(RunnerJobQueueError::NotFound)
    );
    assert_eq!(
        queue
            .cancel_for_owner("synthetic-job", "another-owner")
            .err(),
        Some(RunnerJobQueueError::NotFound)
    );
    for (agent, token) in [
        ("another-agent", "l".repeat(64)),
        ("synthetic-agent", "w".repeat(64)),
    ] {
        assert!(matches!(
            queue.complete(completion(
                agent,
                token.clone(),
                RunnerJobResultState::Succeeded
            )),
            Err(RunnerJobQueueError::Conflict(_))
        ));
        let sync = queue
            .sync(
                agent,
                &[RunnerJobLeaseReference {
                    job_id: "synthetic-job".into(),
                    lease_token: token,
                }],
            )
            .unwrap();
        assert_eq!(sync.lost_job_ids, ["synthetic-job"]);
        assert!(sync.cancel_job_ids.is_empty());
    }
    assert_eq!(
        queue
            .cancel_for_owner("synthetic-job", "synthetic-owner")
            .unwrap()
            .state,
        RunnerJobState::CancelRequested
    );
    assert!(matches!(
        queue.complete(completion(
            "synthetic-agent",
            "l".repeat(64),
            RunnerJobResultState::Succeeded
        )),
        Err(RunnerJobQueueError::Conflict(_))
    ));
    let sync = queue
        .sync(
            "synthetic-agent",
            &[RunnerJobLeaseReference {
                job_id: "synthetic-job".into(),
                lease_token: "l".repeat(64),
            }],
        )
        .unwrap();
    assert_eq!(sync.cancel_job_ids, ["synthetic-job"]);
    assert!(sync.lost_job_ids.is_empty());
    assert_eq!(
        queue
            .complete(completion(
                "synthetic-agent",
                "l".repeat(64),
                RunnerJobResultState::Cancelled
            ))
            .unwrap()
            .state,
        RunnerJobState::Cancelled
    );
    assert_eq!(
        queue.jobs()["synthetic-job"].deadline,
        Some(stamp("2100-01-01T00:00:00Z"))
    );
}

#[test]
fn reap_precedes_capacity_while_owned_quota_still_precedes_global_capacity() {
    let queue = RunnerJobQueue::default();
    let future = stamp("2100-01-01T00:00:00Z");
    for index in 0..MAX_JOBS {
        let id = format!("synthetic-{index:03}");
        let mut job = record(&id, RunnerJobState::Queued, future);
        job.owner_username = (index < MAX_USER_ACTIVE_CHECKS).then(|| "synthetic-owner".into());
        queue.jobs().insert(id, job);
    }
    assert_eq!(
        queue
            .submit_probe(None, "synthetic probe".into(), None)
            .err(),
        Some(RunnerJobQueueError::Capacity)
    );
    assert!(matches!(
        queue.submit_user_compile_check(
            "synthetic-owner".into(),
            "synthetic-agent".into(),
            "int synthetic(void) { return 0; }".into(),
            None,
            None
        ),
        Err(RunnerJobQueueError::Conflict(_))
    ));
    {
        let mut jobs = queue.jobs();
        let reclaimable = jobs.get_mut("synthetic-511").unwrap();
        reclaimable.state = RunnerJobState::Succeeded;
        reclaimable.completed_at = Some(stamp("2000-01-01T00:00:00Z"));
    }
    assert!(queue
        .submit_probe(None, "synthetic probe".into(), None)
        .is_ok());
    assert_eq!(queue.jobs().len(), MAX_JOBS);
    assert!(!queue.jobs().contains_key("synthetic-511"));
}
