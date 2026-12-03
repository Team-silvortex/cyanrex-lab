//! Checked SQLx TIMESTAMPTZ codec, independent of the still-unmigrated live model types.
use std::fmt;

use sqlx_core::{
    decode::Decode,
    encode::{Encode, IsNull},
    error::BoxDynError,
    types::Type,
};
use sqlx_postgres::{
    types::Oid, PgArgumentBuffer, PgHasArrayType, PgTypeInfo, PgValueFormat, PgValueRef, Postgres,
};

use super::UtcTimestamp;

const POSTGRES_EPOCH_SECONDS: i64 = 946_684_800;
const MICROS_PER_SECOND: i64 = 1_000_000;

/// No offending value or nested parser/UTF-8 error is retained by codec failures.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct TimestampSqlError;

impl fmt::Display for TimestampSqlError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("invalid PostgreSQL UTC timestamp")
    }
}

impl std::error::Error for TimestampSqlError {}

fn encode_micros(value: UtcTimestamp) -> Result<i64, TimestampSqlError> {
    // Truncate the signed PG-epoch-relative difference toward zero, as the old codec did.
    // Flattening the raw leap fraction intentionally folds it into the following SQL minute.
    let nanos = (i128::from(value.seconds) - i128::from(POSTGRES_EPOCH_SECONDS)) * 1_000_000_000
        + i128::from(value.nanos);
    (nanos / 1_000).try_into().map_err(|_| TimestampSqlError)
}

fn decode_binary(bytes: &[u8]) -> Result<UtcTimestamp, TimestampSqlError> {
    // SQLx's generic integer decoder accepts 1..=8 bytes; a timestamp must be exactly eight.
    let raw = i64::from_be_bytes(bytes.try_into().map_err(|_| TimestampSqlError)?);
    if raw == i64::MIN || raw == i64::MAX {
        return Err(TimestampSqlError); // PostgreSQL infinity sentinels are not finite values.
    }
    let seconds = raw
        .div_euclid(MICROS_PER_SECOND)
        .checked_add(POSTGRES_EPOCH_SECONDS)
        .ok_or(TimestampSqlError)?;
    let nanos = raw.rem_euclid(MICROS_PER_SECOND) as u32 * 1_000;
    UtcTimestamp::from_unix_parts(seconds, nanos).ok_or(TimestampSqlError)
}

fn decode_text(input: &str) -> Result<UtcTimestamp, TimestampSqlError> {
    // Preserve the old ISO SQL text grammar, including its BC/unsigned-extended-year rejection.
    super::parsing::parse_postgres(input).map_err(|_| TimestampSqlError)
}

impl Type<Postgres> for UtcTimestamp {
    fn type_info() -> PgTypeInfo {
        // The old codec uses the built-in OID, not a search_path-dependent regtype lookup.
        PgTypeInfo::with_oid(Oid(1184))
    }

    fn compatible(info: &PgTypeInfo) -> bool {
        // SQLx's soft equality considers unresolved names equal to arbitrary declared OIDs.
        // Rows must identify the exact built-in, never an unresolved/custom/domain type.
        info.oid() == Some(Oid(1184))
    }
}

impl PgHasArrayType for UtcTimestamp {
    fn array_type_info() -> PgTypeInfo {
        PgTypeInfo::with_oid(Oid(1185))
    }

    fn array_compatible(info: &PgTypeInfo) -> bool {
        info.oid() == Some(Oid(1185))
    }
}

impl Encode<'_, Postgres> for UtcTimestamp {
    fn encode_by_ref(&self, buffer: &mut PgArgumentBuffer) -> Result<IsNull, BoxDynError> {
        buffer.extend_from_slice(&encode_micros(*self)?.to_be_bytes());
        Ok(IsNull::No)
    }

    fn size_hint(&self) -> usize {
        8
    }
}

impl Decode<'_, Postgres> for UtcTimestamp {
    fn decode(value: PgValueRef<'_>) -> Result<Self, BoxDynError> {
        let decoded = match value.format() {
            PgValueFormat::Binary => {
                decode_binary(value.as_bytes().map_err(|_| TimestampSqlError)?)
            }
            PgValueFormat::Text => decode_text(value.as_str().map_err(|_| TimestampSqlError)?),
        };
        decoded.map_err(Into::into)
    }
}

#[cfg(test)]
#[path = "postgres_tests.rs"]
mod tests;
