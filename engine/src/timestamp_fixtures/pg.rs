//! SQLx 0.8.6 with Chrono 0.4.45, recorded before removing the dev dependency.
//! For each input, parse as DateTime<Utc>, then record Encode<Postgres>::encode_by_ref
//! as a signed big-endian i64. Send those exact bytes to the server, avoiding both
//! the current codec and PostgreSQL text rounding for pre-epoch and leap cases.
use sqlx_core::{
    encode::{Encode, IsNull},
    error::BoxDynError,
    types::Type,
};
use sqlx_postgres::{types::Oid, PgArgumentBuffer, PgTypeInfo, Postgres};

#[derive(Clone, Copy)]
pub(crate) struct FrozenPg(pub i64);

pub(crate) fn historical(input: &str) -> FrozenPg {
    FrozenPg(match input {
        "-4712-01-01T00:00:00.123456789Z" => -211_810_204_799_876_543,
        "-4712-01-01T00:00:00.123456Z" => -211_810_204_799_876_544,
        "1999-12-31T23:59:59.999998999Z" | "1999-12-31T23:59:59.999999Z" => -1,
        "1999-12-31T23:59:59.999999999Z"
        | "1999-12-31T23:59:60.000000001Z"
        | "2000-01-01T00:00:00.000000999Z" => 0,
        "2000-01-01T00:00:00.000001999Z" | "2000-01-01T00:00:00.000001Z" => 1,
        "2016-12-31T23:59:60.123456789Z" => 536_544_000_123_456,
        "2016-12-31T23:59:60.500000999Z" | "2016-12-31T23:59:60.500Z" => 536_544_000_500_000,
        "2026-01-01T00:00:00.123456Z" => 820_540_800_123_456,
        "2026-01-01T00:00:00Z" => 820_540_800_000_000,
        "2026-01-02T00:00:00Z" => 820_627_200_000_000,
        "2026-12-03T12:34:56.123456+05:45" | "2026-12-03T12:34:56.123456789+05:45" => {
            849_595_796_123_456
        }
        "2099-12-31T23:59:60.500000999Z" => 3_155_760_000_500_000,
        "2100-12-03T12:34:56.123456789+05:45" => 3_184_814_996_123_456,
        "2101-01-01T00:00:00.123456Z" => 3_187_296_000_123_456,
        "+262142-12-31T23:59:59.999999999Z" | "+262142-12-31T23:59:59.999999Z" => {
            8_209_320_191_999_999_999
        }
        _ => panic!("missing frozen TIMESTAMPTZ input"),
    })
}

impl Type<Postgres> for FrozenPg {
    fn type_info() -> PgTypeInfo {
        PgTypeInfo::with_oid(Oid(1184))
    }
}

impl Encode<'_, Postgres> for FrozenPg {
    fn encode_by_ref(&self, buffer: &mut PgArgumentBuffer) -> Result<IsNull, BoxDynError> {
        buffer.extend_from_slice(&self.0.to_be_bytes());
        Ok(IsNull::No)
    }
}
