//! Explicit input grammars, not a general strftime or calendar parser.
//! Calendar validity and the retained value range belong to the checked UTC constructor.
use std::{fmt, str::FromStr};

use serde::{de, Deserialize, Deserializer};

use super::UtcTimestamp;

/// A fixed, input-free parse failure. No private timestamp or lower-level error is retained.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TimestampParseError;

impl fmt::Display for TimestampParseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("invalid UTC timestamp")
    }
}

impl std::error::Error for TimestampParseError {}

type Parsed<T> = Result<T, TimestampParseError>;

#[derive(Clone, Copy)]
enum Grammar {
    Wire,
    Rfc3339,
    Release,
    Postgres,
}

// SQLx's old ISO text-result grammar is distinct from all four public input grammars.
pub(super) fn parse_postgres(input: &str) -> Parsed<UtcTimestamp> {
    parse(input, Grammar::Postgres)
}

impl UtcTimestamp {
    /// Read the old JSON/FromStr grammar, including its whitespace, signed-year and zone forms.
    /// Values normalize to UTC without folding leap seconds or rounding fractional digits.
    pub fn parse_wire(input: &str) -> Parsed<Self> {
        parse(input, Grammar::Wire)
    }

    /// Read the old strict RFC3339 grammar: fixed-width local year/components and numeric zone.
    /// `T`/`t`/ASCII space and `Z`/`z` are accepted; caller-owned trimming is not performed here.
    pub fn parse_rfc3339(input: &str) -> Parsed<Self> {
        parse(input, Grammar::Rfc3339)
    }

    /// Read release metadata's literal `Y-m-dTH:M:SZ`, retaining numeric-leading whitespace
    /// and non-padded components, but no fraction, offset, lowercase literals or trailing space.
    pub fn parse_release_utc(input: &str) -> Parsed<Self> {
        parse(input, Grammar::Release)
    }

    /// Read the fifteen ASCII bytes reachable through the release archive-name shape gate.
    /// Filename/version/path checks remain the responsibility of the archive-name reader.
    pub fn parse_archive_utc(input: &str) -> Parsed<Self> {
        if input.len() != 15
            || input.as_bytes()[8] != b'-'
            || !input
                .bytes()
                .enumerate()
                .all(|(i, b)| i == 8 || b.is_ascii_digit())
        {
            return Err(TimestampParseError);
        }
        let mut cursor = Cursor(input);
        let year = cursor.number(4, true, false)? as i32;
        let month = cursor.component(true, false)?;
        let day = cursor.component(true, false)?;
        cursor.literal("-")?;
        let hour = cursor.component(true, false)?;
        let minute = cursor.component(true, false)?;
        let second = cursor.component(true, false)?;
        Self::from_calendar(year, month, day, hour, minute, second, 0).ok_or(TimestampParseError)
    }
}

fn parse(input: &str, grammar: Grammar) -> Parsed<UtcTimestamp> {
    let strict = matches!(grammar, Grammar::Rfc3339);
    let wire = matches!(grammar, Grammar::Wire);
    let release = matches!(grammar, Grammar::Release);
    let postgres = matches!(grammar, Grammar::Postgres);
    let mut cursor = Cursor(input);
    let year = cursor.year(strict)?;
    cursor.separator("-", wire)?;
    let month = cursor.component(strict, !strict)?;
    cursor.separator("-", wire)?;
    let day = cursor.component(strict, !strict)?;
    if postgres {
        cursor.whitespace();
    } else if release {
        cursor.literal("T")?;
    } else {
        match cursor.0.as_bytes().first() {
            Some(b'T' | b't' | b' ') => cursor.0 = &cursor.0[1..],
            _ => return Err(TimestampParseError),
        }
    }
    let hour = cursor.component(strict, !strict)?;
    cursor.separator(":", wire)?;
    let minute = cursor.component(strict, !strict)?;
    cursor.separator(":", wire)?;
    let second = cursor.component(strict, !strict)?;
    let nanos = if release { 0 } else { cursor.fraction()? };
    let offset = if release {
        cursor.literal("Z")?;
        0
    } else {
        cursor.offset(wire, postgres)?
    };
    if wire {
        cursor.whitespace();
    }
    if !cursor.0.is_empty() {
        return Err(TimestampParseError);
    }
    // Both local and normalized UTC must fit the old range. A valid UTC result alone cannot
    // admit an out-of-range local year; offsets are minute-only and preserve raw leap parts.
    let local = UtcTimestamp::from_calendar(year, month, day, hour, minute, second, nanos)
        .ok_or(TimestampParseError)?;
    let seconds = local
        .seconds
        .checked_sub(offset)
        .ok_or(TimestampParseError)?;
    UtcTimestamp::from_unix_parts(seconds, local.nanos).ok_or(TimestampParseError)
}

struct Cursor<'a>(&'a str);

impl Cursor<'_> {
    fn whitespace(&mut self) {
        self.0 = self.0.trim_start();
    }

    fn literal(&mut self, literal: &str) -> Parsed<()> {
        self.0 = self.0.strip_prefix(literal).ok_or(TimestampParseError)?;
        Ok(())
    }

    fn separator(&mut self, literal: &str, whitespace: bool) -> Parsed<()> {
        if whitespace {
            self.whitespace();
        }
        self.literal(literal)
    }

    fn number(&mut self, width: usize, fixed: bool, whitespace: bool) -> Parsed<i64> {
        if whitespace {
            self.whitespace();
        }
        let digits = self
            .0
            .bytes()
            .take(width)
            .take_while(u8::is_ascii_digit)
            .count();
        if digits == 0 || (fixed && digits != width) {
            return Err(TimestampParseError);
        }
        let mut value = 0_i64;
        for byte in self.0.bytes().take(digits) {
            value = value
                .checked_mul(10)
                .and_then(|value| value.checked_add(i64::from(byte - b'0')))
                .ok_or(TimestampParseError)?;
        }
        self.0 = &self.0[digits..];
        Ok(value)
    }

    fn year(&mut self, strict: bool) -> Parsed<i32> {
        if strict {
            return i32::try_from(self.number(4, true, false)?).map_err(|_| TimestampParseError);
        }
        self.whitespace();
        let sign = match self.0.as_bytes().first() {
            Some(b'-') => -1,
            Some(b'+') => 1,
            _ => 0,
        };
        let width = if sign == 0 { 4 } else { usize::MAX };
        if sign != 0 {
            self.0 = &self.0[1..];
        }
        let value = self.number(width, false, false)?;
        let year = if sign == -1 { -value } else { value };
        i32::try_from(year).map_err(|_| TimestampParseError)
    }

    fn component(&mut self, fixed: bool, whitespace: bool) -> Parsed<u8> {
        u8::try_from(self.number(2, fixed, whitespace)?).map_err(|_| TimestampParseError)
    }

    fn fraction(&mut self) -> Parsed<u32> {
        if !self.0.starts_with('.') {
            return Ok(0);
        }
        self.0 = &self.0[1..];
        let digits = self.0.bytes().take_while(u8::is_ascii_digit).count();
        if digits == 0 {
            return Err(TimestampParseError);
        }
        let mut nanos = 0;
        for byte in self.0.bytes().take(digits.min(9)) {
            nanos = nanos * 10 + u32::from(byte - b'0');
        }
        nanos *= 10_u32.pow(9 - digits.min(9) as u32);
        self.0 = &self.0[digits..];
        Ok(nanos)
    }

    fn offset(&mut self, wire: bool, postgres: bool) -> Parsed<i64> {
        if wire || postgres {
            self.whitespace();
            if wire
                && self
                    .0
                    .get(..3)
                    .is_some_and(|value| value.eq_ignore_ascii_case("UTC"))
            {
                self.0 = &self.0[3..];
                return Ok(0);
            }
        }
        if matches!(self.0.as_bytes().first(), Some(b'Z' | b'z')) {
            self.0 = &self.0[1..];
            return Ok(0);
        }
        let sign = match self.0.chars().next() {
            Some('+') => {
                self.0 = &self.0[1..];
                1
            }
            Some('-') => {
                self.0 = &self.0[1..];
                -1
            }
            Some('−') => {
                self.0 = &self.0['−'.len_utf8()..];
                -1
            }
            _ => return Err(TimestampParseError),
        };
        let hours = self.component(true, false)?;
        if wire || postgres {
            self.0 = self
                .0
                .trim_start_matches(|c: char| c == ':' || c.is_whitespace());
        } else {
            self.literal(":")?;
        }
        let minutes = if postgres && self.0.is_empty() {
            0
        } else {
            self.component(true, false)?
        };
        if hours > 23 || minutes > 59 {
            return Err(TimestampParseError);
        }
        Ok(sign * (i64::from(hours) * 3600 + i64::from(minutes) * 60))
    }
}

impl FromStr for UtcTimestamp {
    type Err = TimestampParseError;

    fn from_str(input: &str) -> Parsed<Self> {
        Self::parse_wire(input)
    }
}

impl<'de> Deserialize<'de> for UtcTimestamp {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct TimestampVisitor;
        impl de::Visitor<'_> for TimestampVisitor {
            type Value = UtcTimestamp;

            fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str("a UTC timestamp string")
            }

            fn visit_str<E: de::Error>(self, input: &str) -> Result<Self::Value, E> {
                UtcTimestamp::parse_wire(input).map_err(E::custom)
            }
        }
        deserializer.deserialize_str(TimestampVisitor)
    }
}
