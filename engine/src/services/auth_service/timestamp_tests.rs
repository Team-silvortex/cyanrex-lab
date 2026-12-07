use super::*;

const USERNAME: &str = "timestamp-student";
const PASSWORD: &str = "synthetic-auth-timestamp-password";
// Public RFC 4226 test key, not an account credential.
const SECRET: &str = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const SECRET_BYTES: &[u8] = b"12345678901234567890";

fn memory_auth() -> AuthService {
    let salt = "public-timestamp-salt".to_string();
    let user = UserRecord {
        username: USERNAME.to_string(),
        password_hash: derive_password_hash(PASSWORD, &salt),
        password_salt: salt,
        totp_secret: SECRET.to_string(),
    };
    AuthService {
        users: Arc::new(RwLock::new(HashMap::from([(
            USERNAME.to_string(),
            user.clone(),
        )]))),
        sessions: Arc::new(RwLock::new(HashMap::new())),
        login_attempts: Arc::new(RwLock::new(HashMap::new())),
        db_pool: None,
        schema_ready: Arc::new(OnceCell::new()),
        db_disabled: Arc::new(AtomicBool::new(false)),
        default_admin: user,
    }
}

fn past_timestamp() -> UtcTimestamp {
    "1970-01-01T00:00:00.123456789Z".parse().unwrap()
}

fn future_timestamp() -> UtcTimestamp {
    "2400-01-01T00:00:00.987654321Z".parse().unwrap()
}

fn native_counter() -> i64 {
    UtcTimestamp::now()
        .unix_seconds()
        .div_euclid(TOTP_STEP_SECONDS)
}

fn sampled_counters(before: i64, after: i64) -> std::ops::RangeInclusive<i64> {
    assert!(
        after >= before,
        "the native clock moved backwards during the call"
    );
    assert!(
        after - before <= 1,
        "the synchronous OTP call must not span multiple 30-second steps"
    );
    before..=after
}

#[tokio::test]
async fn memory_login_publishes_and_validates_one_native_twelve_hour_expiry() {
    let auth = memory_auth();
    auth.login_attempts.write().unwrap().insert(
        USERNAME.to_string(),
        LoginAttempt {
            failures: 4,
            blocked_until: Some(past_timestamp()),
        },
    );
    let otp = auth.generate_current_totp_for_user(USERNAME).unwrap();
    let before = UtcTimestamp::now();
    let login = auth.login(USERNAME, PASSWORD, &otp).await.unwrap();
    let after = UtcTimestamp::now();

    assert!(login.expires_at >= before + TimestampSpan::hours(12));
    assert!(login.expires_at <= after + TimestampSpan::hours(12));
    assert_eq!(login.username, USERNAME);
    assert!(!Uuid::parse_str(&login.token).unwrap().is_nil());
    let cached = auth
        .sessions
        .read()
        .unwrap()
        .get(&login.token)
        .cloned()
        .unwrap();
    assert_eq!(cached.token, login.token);
    assert_eq!(cached.username, login.username);
    assert_eq!(cached.expires_at, login.expires_at);
    let validated = auth.validate_session(&login.token).await.unwrap();
    assert_eq!(validated.token, login.token);
    assert_eq!(validated.username, login.username);
    assert_eq!(validated.expires_at, login.expires_at);
    assert!(!auth.login_attempts.read().unwrap().contains_key(USERNAME));
    assert!(auth.db_pool.is_none());
    assert!(!auth.db_disabled.load(Ordering::Relaxed));
}

#[tokio::test]
async fn memory_validation_evicts_only_past_sessions_and_preserves_future_nanoseconds() {
    let auth = memory_auth();
    let past = SessionRecord {
        token: "synthetic-past-session".to_string(),
        username: USERNAME.to_string(),
        expires_at: past_timestamp(),
    };
    let future = SessionRecord {
        token: "synthetic-future-session".to_string(),
        username: USERNAME.to_string(),
        expires_at: future_timestamp(),
    };
    auth.sessions.write().unwrap().extend([
        (past.token.clone(), past.clone()),
        (future.token.clone(), future.clone()),
    ]);

    assert!(auth.validate_session(&past.token).await.is_none());
    assert!(!auth.sessions.read().unwrap().contains_key(&past.token));
    let validated = auth.validate_session(&future.token).await.unwrap();
    assert_eq!(validated.expires_at, future.expires_at);
    assert_eq!(validated.username, future.username);
    assert_eq!(validated.token, future.token);
    let sessions = auth.sessions.read().unwrap();
    assert_eq!(sessions.len(), 1);
    assert_eq!(sessions[&future.token].expires_at, future.expires_at);
    assert!(!auth.db_disabled.load(Ordering::Relaxed));
}

#[tokio::test]
async fn fifth_failure_starts_one_native_five_minute_block_and_past_block_allows_login() {
    let auth = memory_auth();
    let username = "missing-timestamp-user";
    for failures in 1..=4 {
        assert!(matches!(
            auth.login(username, PASSWORD, "000000").await,
            Err(AuthError::InvalidCredentials)
        ));
        let attempt = auth.login_attempts.read().unwrap()[username].clone();
        assert_eq!(attempt.failures, failures);
        assert!(attempt.blocked_until.is_none());
    }

    let before = UtcTimestamp::now();
    assert!(matches!(
        auth.login(username, PASSWORD, "000000").await,
        Err(AuthError::InvalidCredentials)
    ));
    let after = UtcTimestamp::now();
    let blocked = auth.login_attempts.read().unwrap()[username].clone();
    let blocked_until = blocked.blocked_until.unwrap();
    assert_eq!(blocked.failures, 0);
    assert!(blocked_until >= before + TimestampSpan::minutes(5));
    assert!(blocked_until <= after + TimestampSpan::minutes(5));
    assert!(matches!(
        auth.login(username, PASSWORD, "000000").await,
        Err(AuthError::RateLimited)
    ));
    let still_blocked = auth.login_attempts.read().unwrap()[username].clone();
    assert_eq!(still_blocked.failures, 0);
    assert_eq!(still_blocked.blocked_until, Some(blocked_until));

    auth.login_attempts
        .write()
        .unwrap()
        .get_mut(username)
        .unwrap()
        .blocked_until = Some(past_timestamp());
    assert!(matches!(
        auth.login(username, PASSWORD, "000000").await,
        Err(AuthError::InvalidCredentials)
    ));
    let expired = auth.login_attempts.read().unwrap()[username].clone();
    assert_eq!(expired.failures, 1);
    assert_eq!(expired.blocked_until, Some(past_timestamp()));
    assert!(auth.sessions.read().unwrap().is_empty());
    assert!(!auth.db_disabled.load(Ordering::Relaxed));
}

#[test]
fn live_totp_generation_samples_the_native_thirty_second_counter() {
    let before = native_counter();
    let actual = compute_current_totp_code(SECRET);
    let after = native_counter();
    assert!(sampled_counters(before, after)
        .any(|counter| hotp_code(SECRET_BYTES, counter as u64) == actual));
    assert_eq!(compute_current_totp_code(""), "000000");
    assert_eq!(compute_current_totp_code("invalid-base32!"), "000000");
}

#[test]
fn live_totp_verification_keeps_the_native_adjacent_step_window_and_input_rules() {
    for drift in -3..=3 {
        let before = native_counter();
        let otp = hotp_code(SECRET_BYTES, (before + drift) as u64);
        let actual = verify_totp(SECRET, &otp);
        let after = native_counter();
        // The call samples its own clock. At an actual 30-second boundary either adjacent
        // observed counter is legitimate; otherwise this is one exact acceptance assertion.
        assert!(sampled_counters(before, after).any(|counter| {
            let expected =
                (-1..=1).any(|step| hotp_code(SECRET_BYTES, (counter + step) as u64) == otp);
            expected == actual
        }));
    }
    let before = native_counter();
    let otp = hotp_code(SECRET_BYTES, before as u64);
    assert!(verify_totp(SECRET, &format!(" \t{otp}\n")));
    let after = native_counter();
    assert!(sampled_counters(before, after).all(|counter| (counter - before).abs() <= 1));
    for invalid in ["", "12345", "1234567", "１２３４５６", "12345x"] {
        assert!(!verify_totp(SECRET, invalid));
    }
    assert!(!verify_totp("invalid-base32!", &otp));
}
