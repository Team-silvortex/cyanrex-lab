//! Synthetic signature/second-count compatibility, frozen before the native clock cutover.
//! Independent Chrono and fixed HMAC vectors are not credentials or deployment evidence.
use super::*;
use crate::timestamp::UtcTimestamp;
use chrono::{DateTime, Utc};

const AGENT: &str = "synthetic-agent-a";
const OTHER_AGENT: &str = "synthetic-agent-b";
const KEY: &str = "synthetic-signing-key-for-fixture-0001";
const OTHER_KEY: &str = "synthetic-signing-key-for-fixture-0002";
const NONCE: &str = "nonce-fixture-0000001";
const PATH: &str = "/runner/agent/heartbeat";
const BODY: &[u8] = br#"{"ok":true,"note":"public fixture"}"#;

fn independent_signature(
    key: &str,
    agent: &str,
    method: &str,
    path: &str,
    timestamp: &str,
    nonce: &str,
    body: &[u8],
) -> String {
    let digest = Sha256::digest(body);
    let body_hash = digest
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    let canonical = [
        "CYANREX-RUNNER-V1",
        method,
        path,
        agent,
        timestamp,
        nonce,
        &body_hash,
    ]
    .join("\n");
    let mut mac = Hmac::<Sha256>::new_from_slice(key.as_bytes()).unwrap();
    mac.update(canonical.as_bytes());
    mac.finalize()
        .into_bytes()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn fixture() -> RunnerAgentAuthenticator {
    let auth = RunnerAgentAuthenticator::new(Duration::from_secs(300));
    for (agent, secret) in [(AGENT, KEY), (OTHER_AGENT, OTHER_KEY)] {
        auth.credentials().insert(
            agent.to_owned(),
            AgentCredential {
                secret: secret.to_owned(),
                observed_nonces: HashMap::new(),
            },
        );
    }
    auth
}

fn verify(
    auth: &RunnerAgentAuthenticator,
    agent: &str,
    timestamp: &str,
    nonce: &str,
    signature: &str,
    body: &[u8],
) -> Result<(), RunnerAgentSignatureError> {
    auth.verify(RunnerAgentSignedRequest {
        agent_id: agent,
        method: "POST",
        path: PATH,
        timestamp,
        nonce,
        signature,
        body,
    })
}

fn signed_verify(
    auth: &RunnerAgentAuthenticator,
    agent: &str,
    key: &str,
    timestamp: &str,
    nonce: &str,
) -> Result<(), RunnerAgentSignatureError> {
    let signature = independent_signature(key, agent, "POST", PATH, timestamp, nonce, BODY);
    verify(auth, agent, timestamp, nonce, &signature, BODY)
}

fn ledger(auth: &RunnerAgentAuthenticator, agent: &str) -> HashMap<String, i64> {
    auth.credentials()
        .get(agent)
        .unwrap()
        .observed_nonces
        .clone()
}

#[test]
fn owned_floor_seconds_and_decimal_spelling_match_independent_chrono_parts() {
    for (seconds, nanos) in [
        (-8_334_601_228_800, 0),
        (-61, 0),
        (-30, 999_999_999),
        (-1, 0),
        (-1, 999_999_999),
        (-1, 1_000_000_000),
        (-1, 1_999_999_999),
        (0, 0),
        (0, 1),
        (29, 999_999_999),
        (30, 0),
        (59, 999_999_999),
        (59, 1_000_000_000),
        (59, 1_999_999_999),
        (1_483_228_799, 1_250_000_000),
        (20_000_000_000, 123_456_789),
        (8_210_266_876_799, 999_999_999),
        (8_210_266_876_799, 1_999_999_999),
    ] {
        let old = DateTime::<Utc>::from_timestamp(seconds, nanos).unwrap();
        let owned = UtcTimestamp::from_unix_parts(seconds, nanos).unwrap();
        assert_eq!(old.timestamp(), seconds);
        assert_eq!(owned.unix_seconds(), old.timestamp());
        assert_eq!(
            owned.unix_seconds().to_string(),
            old.timestamp().to_string()
        );
        assert_eq!(owned.subsec_nanoseconds(), old.timestamp_subsec_nanos());
    }
    for literal in [
        "-0001-01-01T00:00:00Z",
        "0000-01-01T00:00:00Z",
        "+10000-01-01T00:00:00Z",
        "-262143-01-01T00:00:00Z",
        "+262142-12-31T23:59:59.999999999Z",
    ] {
        let old: DateTime<Utc> = literal.parse().unwrap();
        let owned: UtcTimestamp = literal.parse().unwrap();
        assert_eq!(owned.unix_seconds(), old.timestamp());
        assert_eq!(
            owned.unix_seconds().to_string(),
            old.timestamp().to_string()
        );
    }
}

#[test]
fn fixed_independent_canonical_hmac_vectors_keep_raw_timestamp_spelling() {
    // Pinned independently with Python's standard hashlib/hmac, using public fixtures only.
    const HASH: &str = "d48741b8a5ff90b1e9760e4fb84a2deffa9fe27c09411f0aa4be6fc1bac505ed";
    let vectors = [
        (
            "1700000000",
            "e82184e6cb108459dab0b1989251972ef71190e5667df30fe67902ba244778a3",
        ),
        (
            "+1700000000",
            "530daf047f06c7e471412971d05277f712f1736f6a720db5590f818018d7399f",
        ),
        (
            "01700000000",
            "4addda57644a8066a7821a727ff793727c9184c737c0b3768f5f8fa703ec97e4",
        ),
        (
            "+01700000000",
            "d1c4f1ec49a33a776c0cb5fe328141acfe0384357cbb868bfa40f1be7d915370",
        ),
    ];
    let mut signatures = HashSet::new();
    for (timestamp, expected) in vectors {
        let request = RunnerAgentSignedRequest {
            agent_id: AGENT,
            method: "POST",
            path: PATH,
            timestamp,
            nonce: NONCE,
            signature: expected,
            body: BODY,
        };
        assert_eq!(timestamp.parse::<i64>().unwrap(), 1_700_000_000);
        assert_eq!(
            canonical_request(&request),
            format!("CYANREX-RUNNER-V1\nPOST\n{PATH}\n{AGENT}\n{timestamp}\n{NONCE}\n{HASH}")
        );
        assert_eq!(
            independent_signature(KEY, AGENT, "POST", PATH, timestamp, NONCE, BODY),
            expected
        );
        assert_eq!(
            sign_runner_agent_request(KEY, AGENT, "POST", PATH, timestamp, NONCE, BODY).unwrap(),
            expected
        );
        signatures.insert(expected);
    }
    assert_eq!(
        signatures.len(),
        4,
        "the canonical message retains each raw spelling"
    );
    // The signer has never parsed timestamps; only verification applies i64/freshness policy.
    for timestamp in [
        "",
        "not-time",
        " 1700000000",
        "1700000000.0",
        "9223372036854775808",
    ] {
        assert_eq!(
            sign_runner_agent_request(KEY, AGENT, "POST", PATH, timestamp, NONCE, BODY).unwrap(),
            independent_signature(KEY, AGENT, "POST", PATH, timestamp, NONCE, BODY),
        );
    }
}

#[test]
fn actual_verifier_keeps_i64_grammar_without_reformatting_signed_input() {
    let auth = fixture();
    let now = Utc::now().timestamp();
    for (index, timestamp) in [
        now.to_string(),
        format!("+{now}"),
        format!("000{now}"),
        format!("+000{now}"),
        (now + 120).to_string(),
        (now - 120).to_string(),
    ]
    .into_iter()
    .enumerate()
    {
        let nonce = format!("nonce-grammar-{index:08}");
        assert_eq!(signed_verify(&auth, AGENT, KEY, &timestamp, &nonce), Ok(()));
    }
    for timestamp in [
        "-0",
        "-01",
        "0",
        "-9223372036854775808",
        "9223372036854775807",
    ] {
        assert_eq!(
            signed_verify(&auth, AGENT, KEY, timestamp, NONCE),
            Err(RunnerAgentSignatureError::Stale)
        );
    }
    for timestamp in [
        "",
        " ",
        " 1",
        "1 ",
        "1\n",
        "1.0",
        "1e3",
        "0x10",
        "++1",
        "+-1",
        "١",
        "１",
        "−1",
        "2026-12-07T00:00:00Z",
        "9223372036854775808",
        "-9223372036854775809",
    ] {
        assert_eq!(
            signed_verify(&auth, AGENT, KEY, timestamp, NONCE),
            Err(RunnerAgentSignatureError::Invalid)
        );
    }
    assert_eq!(ledger(&auth, AGENT).len(), 6);
}

#[test]
fn validation_freshness_unknown_agent_hmac_and_replay_error_precedence_stays_fixed() {
    let auth = fixture();
    let fresh = Utc::now().timestamp().to_string();
    let invalid_signature = "z".repeat(64);
    assert_eq!(
        verify(
            &auth,
            "unknown-agent",
            "not-time",
            "short",
            &invalid_signature,
            BODY
        ),
        Err(RunnerAgentSignatureError::Invalid)
    );
    assert_eq!(
        verify(
            &auth,
            "unknown-agent",
            "not-time",
            NONCE,
            &invalid_signature,
            BODY
        ),
        Err(RunnerAgentSignatureError::Invalid)
    );
    assert_eq!(
        verify(&auth, "unknown-agent", "0", NONCE, &invalid_signature, BODY),
        Err(RunnerAgentSignatureError::Stale)
    );
    assert_eq!(
        verify(
            &auth,
            "unknown-agent",
            &fresh,
            NONCE,
            &invalid_signature,
            BODY
        ),
        Err(RunnerAgentSignatureError::UnknownAgent)
    );
    assert_eq!(
        verify(&auth, AGENT, &fresh, NONCE, &invalid_signature, BODY),
        Err(RunnerAgentSignatureError::Invalid)
    );
    assert!(ledger(&auth, AGENT).is_empty());
    assert_eq!(signed_verify(&auth, AGENT, KEY, &fresh, NONCE), Ok(()));
    let before = ledger(&auth, AGENT);
    let signature = independent_signature(KEY, AGENT, "POST", PATH, &fresh, NONCE, BODY);
    assert_eq!(
        verify(
            &auth,
            AGENT,
            &fresh,
            NONCE,
            &signature,
            b"changed synthetic body"
        ),
        Err(RunnerAgentSignatureError::Invalid)
    );
    assert_eq!(ledger(&auth, AGENT), before);
    assert_eq!(
        signed_verify(&auth, AGENT, KEY, &fresh, NONCE),
        Err(RunnerAgentSignatureError::Replay)
    );
}

#[test]
fn failed_hmac_does_not_prune_or_insert_and_success_records_observation_not_request_time() {
    let auth = fixture();
    let now = Utc::now().timestamp();
    auth.credentials()
        .get_mut(AGENT)
        .unwrap()
        .observed_nonces
        .insert("expired-public-nonce".into(), now - 10_000);
    let before = ledger(&auth, AGENT);
    let future = (now + 120).to_string();
    let wrong = independent_signature(OTHER_KEY, AGENT, "POST", PATH, &future, NONCE, BODY);
    assert_eq!(
        verify(&auth, AGENT, &future, NONCE, &wrong, BODY),
        Err(RunnerAgentSignatureError::Invalid)
    );
    assert_eq!(
        ledger(&auth, AGENT),
        before,
        "bad HMAC must not mutate even expired nonce state"
    );
    assert_eq!(signed_verify(&auth, AGENT, KEY, &future, NONCE), Ok(()));
    let after = ledger(&auth, AGENT);
    assert_eq!(after.len(), 1);
    let observed = *after.get(NONCE).unwrap();
    assert_ne!(observed.to_string(), future);
    assert!(
        observed.abs_diff(now) <= 300,
        "the ledger records its own native observation second"
    );
}

#[test]
fn signed_fields_body_and_hex_mutations_cannot_change_nonce_state() {
    let auth = fixture();
    let fresh = Utc::now().timestamp().to_string();
    let signature = independent_signature(KEY, AGENT, "POST", PATH, &fresh, NONCE, BODY);
    for (method, path, body) in [
        ("GET", PATH, BODY),
        ("POST", "/runner/agent/jobs/claim", BODY),
        ("POST", PATH, b"changed synthetic body".as_slice()),
    ] {
        assert_eq!(
            auth.verify(RunnerAgentSignedRequest {
                agent_id: AGENT,
                method,
                path,
                timestamp: &fresh,
                nonce: NONCE,
                signature: &signature,
                body,
            }),
            Err(RunnerAgentSignatureError::Invalid)
        );
        assert!(ledger(&auth, AGENT).is_empty());
    }
    let other_nonce = "nonce-fixture-0000002";
    assert_eq!(
        verify(&auth, AGENT, &fresh, other_nonce, &signature, BODY),
        Err(RunnerAgentSignatureError::Invalid)
    );
    assert_eq!(
        verify(&auth, OTHER_AGENT, &fresh, NONCE, &signature, BODY),
        Err(RunnerAgentSignatureError::Invalid)
    );
    for malformed in [
        "".to_owned(),
        "a".repeat(63),
        "z".repeat(64),
        "A".repeat(64),
    ] {
        assert_eq!(
            verify(&auth, AGENT, &fresh, NONCE, &malformed, BODY),
            Err(RunnerAgentSignatureError::Invalid)
        );
    }
    assert!(ledger(&auth, AGENT).is_empty());
    assert!(ledger(&auth, OTHER_AGENT).is_empty());
}

#[test]
fn nonce_cap_replay_agent_isolation_and_rotation_keep_their_original_boundaries() {
    let auth = fixture();
    let now = Utc::now().timestamp();
    let fresh = now.to_string();
    {
        let mut credentials = auth.credentials();
        let nonces = &mut credentials.get_mut(AGENT).unwrap().observed_nonces;
        for index in 0..1023 {
            nonces.insert(format!("seed-{index:08}"), now);
        }
        nonces.insert(NONCE.into(), now);
    }
    let before = ledger(&auth, AGENT);
    assert_eq!(before.len(), 1024);
    assert_eq!(
        signed_verify(&auth, AGENT, KEY, &fresh, NONCE),
        Err(RunnerAgentSignatureError::Replay)
    );
    assert_eq!(
        signed_verify(&auth, AGENT, KEY, &fresh, "nonce-new-at-capacity"),
        Err(RunnerAgentSignatureError::Invalid)
    );
    assert_eq!(ledger(&auth, AGENT), before);
    assert_eq!(
        signed_verify(&auth, OTHER_AGENT, OTHER_KEY, &fresh, NONCE),
        Ok(())
    );
    let other_before = ledger(&auth, OTHER_AGENT);
    let active = [AGENT.to_owned(), OTHER_AGENT.to_owned()];
    let rotated = auth.issue(AGENT, &active).unwrap();
    assert!(ledger(&auth, AGENT).is_empty());
    assert_eq!(ledger(&auth, OTHER_AGENT), other_before);
    assert_eq!(
        signed_verify(&auth, AGENT, KEY, &fresh, NONCE),
        Err(RunnerAgentSignatureError::Invalid)
    );
    assert!(ledger(&auth, AGENT).is_empty());
    assert_eq!(signed_verify(&auth, AGENT, &rotated, &fresh, NONCE), Ok(()));
    assert_eq!(
        signed_verify(&auth, AGENT, &rotated, &fresh, NONCE),
        Err(RunnerAgentSignatureError::Replay)
    );
}

#[test]
fn credential_capacity_and_active_id_pruning_stay_independent_of_timestamp_carriers() {
    let auth = RunnerAgentAuthenticator::new(Duration::from_millis(300_999));
    assert_eq!(auth.inner.freshness_window.as_secs(), 300);
    let active = (0..256)
        .map(|index| format!("synthetic-agent-{index:03}"))
        .collect::<Vec<_>>();
    for agent in &active {
        auth.issue(agent, &active).unwrap();
    }
    assert_eq!(auth.credentials().len(), 256);
    assert!(auth.issue("synthetic-overflow", &active).is_err());
    assert_eq!(auth.credentials().len(), 256);
    auth.issue("synthetic-overflow", &[]).unwrap();
    assert_eq!(auth.credentials().len(), 1);
    assert!(auth.credentials().contains_key("synthetic-overflow"));
}
