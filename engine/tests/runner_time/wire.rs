//! Shared, finite DTO fixtures. Each accepted input and its canonical JSON spelling
//! was verified against Chrono 0.4.45 on v0.7.7. No production timestamp parsing here.
use serde::{Deserialize, Deserializer, Serialize};
use std::str::FromStr;

pub const TIMES: &[(&str, &str)] = &[
    ("1970-01-01T00:00:00Z", "1970-01-01T00:00:00Z"),
    ("1970-01-01T00:00:01.000000000Z", "1970-01-01T00:00:01Z"),
    ("1970-01-01T00:00:01.001000000Z", "1970-01-01T00:00:01.001Z"),
    (
        "1970-01-01T08:00:00.123400+08:00",
        "1970-01-01T00:00:00.123400Z",
    ),
    (
        "1970-01-01T00:00:01.000000001Z",
        "1970-01-01T00:00:01.000000001Z",
    ),
    (
        "1970-01-01T00:59:59.999999999+01:00",
        "1969-12-31T23:59:59.999999999Z",
    ),
    (
        "\u{2003}2026-12-03T01:02:03 uTc\u{a0}",
        "2026-12-03T01:02:03Z",
    ),
    ("2026-1-2T1:2:3Z", "2026-01-02T01:02:03Z"),
    ("2026-12-03t01:02:03z", "2026-12-03T01:02:03Z"),
    ("2026-12-03T09:02:03+0800", "2026-12-03T01:02:03Z"),
    ("-0001-01-01T00:00:00Z", "-0001-01-01T00:00:00Z"),
    ("-4712-01-01T00:00:00Z", "-4712-01-01T00:00:00Z"),
    ("0000-01-01T00:00:00Z", "0000-01-01T00:00:00Z"),
    ("+10000-01-01T00:00:00Z", "+10000-01-01T00:00:00Z"),
    ("-262143-01-01T00:00:00Z", "-262143-01-01T00:00:00Z"),
    (
        "+262142-12-31T23:59:59.999999999Z",
        "+262142-12-31T23:59:59.999999999Z",
    ),
    ("1969-12-31T23:59:60.250Z", "1969-12-31T23:59:60.250Z"),
    ("2016-12-31T23:59:60.250Z", "2016-12-31T23:59:60.250Z"),
    ("2017-01-01T00:59:60.250+01:00", "2016-12-31T23:59:60.250Z"),
    (
        "+262142-12-31T23:59:60.999999999Z",
        "+262142-12-31T23:59:60.999999999Z",
    ),
    (
        "2016-12-31T23:59:60.123456789999Z",
        "2016-12-31T23:59:60.123456789Z",
    ),
    ("1970-01-01T00:00:01.123400Z", "1970-01-01T00:00:01.123400Z"),
    (
        "1970-01-01T00:00:01.123456789Z",
        "1970-01-01T00:00:01.123456789Z",
    ),
    (
        "1970-01-01T08:00:01.123400+08:00",
        "1970-01-01T00:00:01.123400Z",
    ),
    (
        "1969-12-31T23:59:59.999999999Z",
        "1969-12-31T23:59:59.999999999Z",
    ),
    (
        "1970-01-01T00:00:01.123400000Z",
        "1970-01-01T00:00:01.123400Z",
    ),
    ("1970-01-01T01:00:01+01:00", "1970-01-01T00:00:01Z"),
    ("2026-12-07t01:02:03z", "2026-12-07T01:02:03Z"),
    (
        "\u{2003}2026-12-07T01:02:03 uTc\u{a0}",
        "2026-12-07T01:02:03Z",
    ),
    ("2000-01-01T00:00:00Z", "2000-01-01T00:00:00Z"),
    ("2000-01-01T00:00:00.001Z", "2000-01-01T00:00:00.001Z"),
    ("2017-01-01T00:00:00.250Z", "2017-01-01T00:00:00.250Z"),
];

/// The frozen DTOs still exercise field order, optionals and nested serde errors.
/// This type only recognizes fixture inputs and their expected normalized forms.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct FrozenTime(&'static str);

impl FromStr for FrozenTime {
    type Err = &'static str;

    fn from_str(input: &str) -> Result<Self, Self::Err> {
        TIMES
            .iter()
            .find(|&&(raw, normalized)| raw == input || normalized == input)
            .map(|&(_, normalized)| Self(normalized))
            .ok_or("unknown wire fixture")
    }
}

impl<'de> Deserialize<'de> for FrozenTime {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        String::deserialize(deserializer)?
            .parse()
            .map_err(serde::de::Error::custom)
    }
}
