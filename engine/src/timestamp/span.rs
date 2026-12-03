//! A bounded compatibility span backed by the maintained signed-duration implementation.
use std::{fmt, time::Duration as StdDuration};

use time::SignedDuration;

const NANOS_PER_SECOND: i128 = 1_000_000_000;
const MAX_NANOS: i128 = i64::MAX as i128 * 1_000_000;

/// A signed span with the legacy symmetric range of ±`i64::MAX` milliseconds.
///
/// Whole-unit accessors truncate toward zero. No calendar months, timezone transitions or
/// historical leap-second registry are represented by a span.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct TimestampSpan(SignedDuration);

/// A conversion cannot be represented in the requested span or standard-duration range.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TimestampSpanError(());

impl fmt::Display for TimestampSpanError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("timestamp span conversion is out of range")
    }
}

impl std::error::Error for TimestampSpanError {}

impl TimestampSpan {
    /// Construct whole seconds, panicking if the legacy span range is exceeded.
    pub fn seconds(seconds: i64) -> Self {
        Self::from_unit(seconds, NANOS_PER_SECOND).expect("timestamp span is out of range")
    }

    /// Construct whole minutes, panicking if the legacy span range is exceeded.
    pub fn minutes(minutes: i64) -> Self {
        Self::try_minutes(minutes).expect("timestamp span is out of range")
    }

    /// Construct whole hours, panicking if the legacy span range is exceeded.
    pub fn hours(hours: i64) -> Self {
        Self::from_unit(hours, 3600 * NANOS_PER_SECOND).expect("timestamp span is out of range")
    }

    /// Construct milliseconds; `i64::MIN` is outside the symmetric legacy range.
    pub fn milliseconds(milliseconds: i64) -> Self {
        Self::from_unit(milliseconds, 1_000_000).expect("timestamp span is out of range")
    }

    /// Every signed 64-bit nanosecond count fits the legacy span range.
    pub fn nanoseconds(nanoseconds: i64) -> Self {
        Self(SignedDuration::nanoseconds(nanoseconds))
    }

    pub fn try_minutes(minutes: i64) -> Option<Self> {
        Self::from_unit(minutes, 60 * NANOS_PER_SECOND)
    }

    pub fn from_std(duration: StdDuration) -> Result<Self, TimestampSpanError> {
        let nanos =
            i128::from(duration.as_secs()) * NANOS_PER_SECOND + i128::from(duration.subsec_nanos());
        Self::from_nanos(nanos).ok_or(TimestampSpanError(()))
    }

    pub fn to_std(self) -> Result<StdDuration, TimestampSpanError> {
        self.0.try_into().map_err(|_| TimestampSpanError(()))
    }

    pub fn num_seconds(self) -> i64 {
        self.0.whole_seconds()
    }

    pub fn num_milliseconds(self) -> i64 {
        // The constructor invariant bounds the complete value, including sub-millisecond data.
        self.0.whole_milliseconds() as i64
    }

    pub fn num_microseconds(self) -> Option<i64> {
        self.0.whole_microseconds().try_into().ok()
    }

    pub fn num_nanoseconds(self) -> Option<i64> {
        self.0.whole_nanoseconds().try_into().ok()
    }

    pub(super) fn from_signed_duration(duration: SignedDuration) -> Option<Self> {
        if (-MAX_NANOS..=MAX_NANOS).contains(&duration.whole_nanoseconds()) {
            Some(Self(duration))
        } else {
            None
        }
    }

    pub(super) fn signed_duration(self) -> SignedDuration {
        self.0
    }

    fn from_unit(value: i64, nanos_per_unit: i128) -> Option<Self> {
        // Even the largest i64 hour count fits this widened intermediate multiplication.
        Self::from_nanos(i128::from(value) * nanos_per_unit)
    }

    fn from_nanos(nanos: i128) -> Option<Self> {
        if !(-MAX_NANOS..=MAX_NANOS).contains(&nanos) {
            return None;
        }
        Self::from_signed_duration(SignedDuration::nanoseconds_i128(nanos))
    }
}
