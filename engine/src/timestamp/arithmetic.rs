//! Raw-value arithmetic preserves the legacy independent leap-second representation.
use std::ops::{Add, AddAssign, Sub, SubAssign};

use time::SignedDuration;

use super::{TimestampSpan, UtcTimestamp};

const NANOS_PER_SECOND: i128 = 1_000_000_000;

impl UtcTimestamp {
    /// Add a signed span, returning `None` outside the legacy calendar range.
    ///
    /// An existing leap claim can be traversed, but ordinary values do not invent leap claims.
    /// Crossing out of a leap second loses that representation; addition is not invertible.
    pub fn checked_add(self, span: TimestampSpan) -> Option<Self> {
        let shifted = i128::from(self.nanos) + span.signed_duration().whole_nanoseconds();
        if self.is_leap_second() && (0..2 * NANOS_PER_SECOND).contains(&shifted) {
            return Self::from_unix_parts(self.seconds, shifted as u32);
        }
        // A forward traversal of the represented leap consumes its additional second.
        // Backward traversal enters ordinary time before it, with no additional second to count.
        let ordinary = if self.is_leap_second() && shifted >= 2 * NANOS_PER_SECOND {
            shifted - NANOS_PER_SECOND
        } else {
            shifted
        };
        let seconds = i128::from(self.seconds) + ordinary.div_euclid(NANOS_PER_SECOND);
        let nanos = ordinary.rem_euclid(NANOS_PER_SECOND) as u32;
        Self::from_unix_parts(seconds.try_into().ok()?, nanos)
    }

    pub fn checked_sub(self, span: TimestampSpan) -> Option<Self> {
        // Unlike the backing library's full range, the compatibility span range is symmetric.
        let negated = span.signed_duration().checked_neg()?;
        self.checked_add(TimestampSpan::from_signed_duration(negated)?)
    }

    /// Difference under the legacy operand-local leap assumptions, not a POSIX subtraction.
    ///
    /// Its sign need not agree with value ordering across a day boundary containing a leap claim.
    /// Distinct values can have a zero difference; this must not be used as an identity predicate.
    pub fn signed_duration_since(self, rhs: Self) -> TimestampSpan {
        let (left_day_second, right_day_second) = (
            self.seconds.rem_euclid(86_400),
            rhs.seconds.rem_euclid(86_400),
        );
        let correction = if left_day_second > right_day_second && rhs.is_leap_second() {
            1
        } else if left_day_second < right_day_second && self.is_leap_second() {
            -1
        } else {
            0
        };
        let nanos = (i128::from(self.seconds) - i128::from(rhs.seconds) + correction)
            * NANOS_PER_SECOND
            + i128::from(self.nanos)
            - i128::from(rhs.nanos);
        // The complete old calendar range is much narrower than the bounded span range.
        TimestampSpan::from_signed_duration(SignedDuration::nanoseconds_i128(nanos))
            .expect("checked UTC difference fits the timestamp span range")
    }
}

impl Add<TimestampSpan> for UtcTimestamp {
    type Output = Self;

    fn add(self, rhs: TimestampSpan) -> Self::Output {
        self.checked_add(rhs)
            .expect("UTC timestamp arithmetic is out of range")
    }
}

impl Sub<TimestampSpan> for UtcTimestamp {
    type Output = Self;

    fn sub(self, rhs: TimestampSpan) -> Self::Output {
        self.checked_sub(rhs)
            .expect("UTC timestamp arithmetic is out of range")
    }
}

impl AddAssign<TimestampSpan> for UtcTimestamp {
    fn add_assign(&mut self, rhs: TimestampSpan) {
        *self = *self + rhs;
    }
}

impl SubAssign<TimestampSpan> for UtcTimestamp {
    fn sub_assign(&mut self, rhs: TimestampSpan) {
        *self = *self - rhs;
    }
}

impl Sub for UtcTimestamp {
    type Output = TimestampSpan;

    fn sub(self, rhs: Self) -> Self::Output {
        self.signed_duration_since(rhs)
    }
}
