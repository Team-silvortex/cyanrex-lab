//! Explicit legacy UTC output profiles, not a general date formatting language.
use std::fmt;

use time::UtcDateTime;

use super::{UtcTimestamp, NANOS_PER_SECOND};

enum Precision {
    AutoSi,
    Millis,
}

enum ZoneSuffix {
    Zulu,
    ExplicitUtc,
}

impl UtcTimestamp {
    /// Legacy UTC spelling with exactly three fractional digits, truncating without rounding.
    ///
    /// Raw leap claims remain `:60`; signed extended years remain representable, as before.
    /// A consumer's stricter lexical acceptance gate is independent of this formatter.
    pub fn to_rfc3339_millis_utc(self) -> String {
        let mut output = String::with_capacity(32);
        self.write_utc(&mut output, Precision::Millis, ZoneSuffix::Zulu)
            .expect("writing a UTC timestamp to a String cannot fail");
        output
    }

    /// Legacy Event CSV spelling: AutoSi precision and the explicit `+00:00` UTC offset.
    ///
    /// JSON/Display still use `Z`. Raw leap claims and signed years are not normalized away.
    pub fn to_rfc3339_utc_offset(self) -> String {
        let mut output = String::with_capacity(38);
        self.write_utc(&mut output, Precision::AutoSi, ZoneSuffix::ExplicitUtc)
            .expect("writing a UTC timestamp to a String cannot fail");
        output
    }

    /// Legacy `%Y%m%d-%H%M%S` profile for an Event export filename's UTC observation.
    ///
    /// Subseconds are omitted without rounding; signed years and raw second `60` are retained.
    /// This formatter does not broaden a consumer's separate filename grammar.
    pub fn to_compact_utc(self) -> String {
        let calendar = UtcDateTime::from_unix_timestamp(self.seconds)
            .expect("checked UTC seconds fit the calendar library");
        let year = calendar.year();
        let year = if (0..=9999).contains(&year) {
            format!("{year:04}")
        } else {
            format!("{year:+05}")
        };
        format!(
            "{year}{:02}{:02}-{:02}{:02}{:02}",
            calendar.month() as u8,
            calendar.day(),
            calendar.hour(),
            calendar.minute(),
            calendar.second() + u8::from(self.is_leap_second())
        )
    }

    fn write_utc(
        self,
        output: &mut impl fmt::Write,
        precision: Precision,
        zone: ZoneSuffix,
    ) -> fmt::Result {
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
        output.write_str(match zone {
            ZoneSuffix::Zulu => "Z",
            ZoneSuffix::ExplicitUtc => "+00:00",
        })
    }
}

impl fmt::Display for UtcTimestamp {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.write_utc(formatter, Precision::AutoSi, ZoneSuffix::Zulu)
    }
}
