//! Checked SystemTime conversion and the separate legacy native-wall-clock policy.
use std::{
    fmt,
    time::{SystemTime, UNIX_EPOCH},
};

use super::{UtcTimestamp, NANOS_PER_SECOND};

/// A fixed conversion failure retaining no clock sample or underlying error.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TimestampClockError;

impl fmt::Display for TimestampClockError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("system time is outside the UTC timestamp range")
    }
}

impl std::error::Error for TimestampClockError {}

impl TryFrom<SystemTime> for UtcTimestamp {
    type Error = TimestampClockError;

    fn try_from(reading: SystemTime) -> Result<Self, Self::Error> {
        let (seconds, nanos) = match reading.duration_since(UNIX_EPOCH) {
            Ok(duration) => (i128::from(duration.as_secs()), duration.subsec_nanos()),
            Err(error) => {
                let duration = error.duration();
                let fraction = duration.subsec_nanos();
                let borrow = if fraction == 0 { 0 } else { 1 };
                (
                    -i128::from(duration.as_secs()) - borrow,
                    (NANOS_PER_SECOND - fraction) % NANOS_PER_SECOND,
                )
            }
        };
        let seconds = seconds.try_into().map_err(|_| TimestampClockError)?;
        Self::from_unix_parts(seconds, nanos).ok_or(TimestampClockError)
    }
}

impl UtcTimestamp {
    /// Read the native system wall clock once; this clock is not monotonic.
    ///
    /// Like the old native `Utc::now`, panics before the Unix epoch or outside the legacy range.
    /// Explicit `TryFrom<SystemTime>` is checked and can represent pre-epoch values. Neither
    /// path invents leap claims, adjusts the host clock, saturates or selects a fallback clock.
    pub fn now() -> Self {
        from_native_clock(SystemTime::now())
            .expect("native UTC clock is before the Unix epoch or outside the timestamp range")
    }
}

fn from_native_clock(reading: SystemTime) -> Option<UtcTimestamp> {
    reading.duration_since(UNIX_EPOCH).ok()?;
    UtcTimestamp::try_from(reading).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, UNIX_EPOCH};

    #[test]
    fn native_clock_policy_rejects_pre_epoch_but_conversion_accepts_it() {
        let before = UNIX_EPOCH.checked_sub(Duration::from_secs(1)).unwrap();
        assert_eq!(from_native_clock(before), None);
        assert_eq!(UtcTimestamp::try_from(before).unwrap().unix_seconds(), -1);
        assert_eq!(from_native_clock(UNIX_EPOCH).unwrap().unix_seconds(), 0);
    }

    #[cfg(all(target_os = "linux", target_pointer_width = "64"))]
    #[test]
    fn native_clock_policy_rejects_out_of_range_without_saturation_or_fallback() {
        let after = UNIX_EPOCH
            .checked_add(Duration::from_secs(8_210_266_876_800))
            .unwrap();
        assert_eq!(from_native_clock(after), None);
        let last = after.checked_sub(Duration::from_nanos(1)).unwrap();
        assert_eq!(from_native_clock(last), Some(UtcTimestamp::MAX));
    }
}
