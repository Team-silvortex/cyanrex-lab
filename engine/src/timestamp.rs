//! UTC value boundary for the compatibility migration in proposal #5.
//!
//! Calendar validation/decomposition uses `time`; the legacy leap-second representation and
//! JSON precision are explicit here. Parsing keeps separate legacy input grammars. Release
//! tooling, UserScript, Artifact, Review, Task, prepared EventEnvelope metadata and identity/policy-audit
//! recorded times, stored identity retirement, read-only reconciliation observations and native
//! environment and teacher overview reports, teacher feedback, learning attempts and their
//! progress/activity projections, live telemetry Event/query bounds, live teaching AuthService
//! session/lockout values and their original clocks consume this boundary. Prepared Session
//! expiry/issuance/cleanup retains its guarded fresh database clock through the same value type;
//! Classroom invitation expiry keeps its original native samples and ten-minute span;
//! prepared OTP inputs/native samples/test-only callbacks retain their separate counter policy.
//! Local Runner lease display values retain one native sample and their full configured span;
//! execution deadlines remain Instant-based. Agent registry/view/inventory values retain serde inputs,
//! five native clock sites and their TTL/retention spans. Remote job DTOs/queue and executor probe/budget
//! values retain their original clocks and distinct expiry/truncated-millisecond policies;
//! Client/authenticator signature clocks retain their two original native floor-second samples,
//! raw signed timestamp text, HMAC and nonce policy; dependency cleanup remains separate.
//! Existing authorization SQL guards are unchanged.
use serde::{Serialize, Serializer};
use time::{Date, Month, Time, UtcDateTime};

mod arithmetic;
mod clock;
mod formatting;
mod parsing;
mod postgres;
mod span;
pub use clock::TimestampClockError;
pub use parsing::TimestampParseError;
pub use span::{TimestampSpan, TimestampSpanError};

const MIN_SECONDS: i64 = -8_334_601_228_800;
const MAX_SECONDS: i64 = 8_210_266_876_799;
const NANOS_PER_SECOND: u32 = 1_000_000_000;

/// A UTC calendar value retaining the old independent leap-second representation.
///
/// Ordering uses the original second and raw nanoseconds, not a flattened POSIX integer:
/// a leap second sorts before the next minute even when their flattened integers collide.
/// A leap claim is not validation against a historical leap-second registry.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct UtcTimestamp {
    seconds: i64,
    nanos: u32,
}

impl UtcTimestamp {
    /// The legacy minimum UTC anchor, at -262143-01-01 midnight.
    pub const MIN: Self = Self {
        seconds: MIN_SECONDS,
        nanos: 0,
    };

    /// The legacy maximum *ordinary* UTC anchor, at +262142-12-31T23:59:59.999999999Z.
    ///
    /// As in the old representation, a leap claim in that final minute can exceed this anchor.
    /// The constructor therefore bounds seconds independently, not the complete ordered tuple.
    pub const MAX: Self = Self {
        seconds: MAX_SECONDS,
        nanos: NANOS_PER_SECOND - 1,
    };

    /// Construct from floor Unix seconds and raw nanoseconds without normalizing either part.
    ///
    /// Ordinary nanoseconds are below one billion. A leap second uses one to two billion
    /// (exclusive upper bound), and is valid only on the preceding second 59 of a UTC minute.
    pub const fn from_unix_parts(seconds: i64, nanos: u32) -> Option<Self> {
        if seconds < MIN_SECONDS
            || seconds > MAX_SECONDS
            || nanos >= 2 * NANOS_PER_SECOND
            || (nanos >= NANOS_PER_SECOND && seconds.rem_euclid(60) != 59)
        {
            return None;
        }
        Some(Self { seconds, nanos })
    }

    /// Construct a checked proleptic Gregorian UTC value, with astronomical year numbering.
    ///
    /// Fractional nanoseconds must be below one billion; use an explicit second 60 for a leap
    /// claim. Invalid dates/components and values outside the old year range are rejected.
    pub fn from_calendar(
        year: i32,
        month: u8,
        day: u8,
        hour: u8,
        minute: u8,
        second: u8,
        nanos: u32,
    ) -> Option<Self> {
        if second > 60 || nanos >= NANOS_PER_SECOND {
            return None;
        }
        let leap = second == 60;
        let date = Date::from_calendar_date(year, Month::try_from(month).ok()?, day).ok()?;
        let time = Time::from_hms(hour, minute, second.min(59)).ok()?;
        let seconds = UtcDateTime::new(date, time).unix_timestamp();
        Self::from_unix_parts(seconds, nanos + u32::from(leap) * NANOS_PER_SECOND)
    }

    /// Floor seconds, excluding the independent leap fraction; not a unique value identifier.
    pub const fn unix_seconds(self) -> i64 {
        self.seconds
    }

    /// Raw nanoseconds, including the extra billion for a leap-second claim.
    pub const fn subsec_nanoseconds(self) -> u32 {
        self.nanos
    }

    pub const fn is_leap_second(self) -> bool {
        self.nanos >= NANOS_PER_SECOND
    }

    /// Canonical UTC JSON spelling with the old 0/3/6/9 fractional precision and signed years.
    pub fn to_utc_string(self) -> String {
        self.to_string()
    }
}

impl Serialize for UtcTimestamp {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}
