//! The two explicit legacy UTC output profiles, not a general date formatting language.
use std::fmt;

use time::UtcDateTime;

use super::{UtcTimestamp, NANOS_PER_SECOND};

enum Precision {
    AutoSi,
    Millis,
}

impl UtcTimestamp {
    /// Legacy UTC spelling with exactly three fractional digits, truncating without rounding.
    ///
    /// Raw leap claims remain `:60`; signed extended years remain representable, as before.
    /// A consumer's stricter lexical acceptance gate is independent of this formatter.
    pub fn to_rfc3339_millis_utc(self) -> String {
        let mut output = String::with_capacity(32);
        self.write_utc(&mut output, Precision::Millis)
            .expect("writing a UTC timestamp to a String cannot fail");
        output
    }

    fn write_utc(self, output: &mut impl fmt::Write, precision: Precision) -> fmt::Result {
        // Constructors bound seconds to a strict subset of time's large-dates range.
        let calendar = UtcDateTime::from_unix_timestamp(self.seconds)
            .expect("checked UTC seconds fit the calendar library");
        let year = calendar.year();
        if (0..=9999).contains(&year) {
            write!(output, "{year:04}")?;
        } else {
            write!(output, "{year:+05}")?;
        }
        write!(
            output,
            "-{:02}-{:02}T{:02}:{:02}:{:02}",
            calendar.month() as u8,
            calendar.day(),
            calendar.hour(),
            calendar.minute(),
            calendar.second() + u8::from(self.is_leap_second())
        )?;
        let fraction = self.nanos % NANOS_PER_SECOND;
        match precision {
            Precision::Millis => write!(output, ".{:03}", fraction / 1_000_000)?,
            Precision::AutoSi if fraction == 0 => {}
            Precision::AutoSi if fraction % 1_000_000 == 0 => {
                write!(output, ".{:03}", fraction / 1_000_000)?;
            }
            Precision::AutoSi if fraction % 1_000 == 0 => {
                write!(output, ".{:06}", fraction / 1_000)?;
            }
            Precision::AutoSi => write!(output, ".{fraction:09}")?,
        }
        output.write_str("Z")
    }
}

impl fmt::Display for UtcTimestamp {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.write_utc(formatter, Precision::AutoSi)
    }
}
