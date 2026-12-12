//! Owned SQL codec contracts. Real protocol cases require explicitly disposable PostgreSQL.
use cyanrex_engine::timestamp::UtcTimestamp;
use sqlx_core::{encode::Encode, types::Type};
use sqlx_postgres::types::Oid;
use sqlx_postgres::{PgArgumentBuffer, PgHasArrayType, PgTypeInfo, Postgres};

fn encoded<T: for<'q> Encode<'q, Postgres>>(value: T) -> Vec<u8> {
    let mut buffer = PgArgumentBuffer::default();
    assert!(!value.encode(&mut buffer).unwrap().is_null());
    buffer.to_vec()
}

#[test]
fn postgres_timestamp_type_is_timestamptz_not_naive_timestamp_or_text() {
    assert_eq!(
        <UtcTimestamp as Type<Postgres>>::type_info(),
        PgTypeInfo::with_oid(Oid(1184))
    );
    assert_eq!(
        <UtcTimestamp as PgHasArrayType>::array_type_info(),
        PgTypeInfo::with_oid(Oid(1185))
    );
    for wrong in ["timestamp", "text", "int8", "date"] {
        assert!(!<UtcTimestamp as Type<Postgres>>::compatible(
            &PgTypeInfo::with_name(wrong)
        ));
    }
}

#[test]
fn postgres_timestamp_type_uses_pinned_builtin_oids_not_search_path_names() {
    assert_eq!(
        <UtcTimestamp as Type<Postgres>>::type_info().oid(),
        Some(Oid(1184))
    );
    assert_eq!(
        <UtcTimestamp as PgHasArrayType>::array_type_info().oid(),
        Some(Oid(1185))
    );
    for wrong in [
        PgTypeInfo::with_name("timestamptz"),
        PgTypeInfo::with_name("text"),
        PgTypeInfo::with_name("_timestamptz"),
        PgTypeInfo::with_name("_text"),
        PgTypeInfo::with_oid(Oid(25)),
        PgTypeInfo::with_oid(Oid(1114)),
        PgTypeInfo::with_oid(Oid(1016)),
        PgTypeInfo::with_oid(Oid(424_242)),
    ] {
        assert!(
            !<UtcTimestamp as Type<Postgres>>::compatible(&wrong),
            "unresolved/custom types must not soft-match"
        );
        assert!(!<UtcTimestamp as PgHasArrayType>::array_compatible(&wrong));
    }
    assert!(<UtcTimestamp as Type<Postgres>>::compatible(
        &PgTypeInfo::with_oid(Oid(1184))
    ));
    assert!(<UtcTimestamp as PgHasArrayType>::array_compatible(
        &PgTypeInfo::with_oid(Oid(1185))
    ));
}

#[test]
fn postgres_encoding_keeps_signed_epoch_relative_truncation_and_leap_folding() {
    for (text, micros) in [
        ("2000-01-01T00:00:00Z", 0_i64),
        ("1999-12-31T23:59:59.999999999Z", 0),
        ("1999-12-31T23:59:59.999998999Z", -1),
        ("2000-01-01T00:00:00.000000999Z", 0),
        ("2000-01-01T00:00:00.000001001Z", 1),
        ("1970-01-01T00:00:00Z", -946_684_800_000_000),
        ("1969-12-31T23:59:59.999999999Z", -946_684_800_000_000),
        ("2016-12-31T23:59:60.500Z", 536_544_000_500_000),
    ] {
        let value = UtcTimestamp::parse_wire(text).unwrap();
        assert_eq!(encoded(value), micros.to_be_bytes(), "{text}");
        assert_eq!(encoded(Some(value)), micros.to_be_bytes(), "{text}");
        assert_eq!(value.size_hint(), 8);
    }
}

#[test]
fn postgres_encoding_matches_legacy_bytes_across_full_value_range() {
    // SQLx 0.8.6 + Chrono 0.4.45, captured from the actual PgArgumentBuffer.
    for (text, micros) in [
        ("-262143-01-01T00:00:00Z", -8_335_547_913_600_000_000_i64),
        ("-4712-01-01T00:00:00Z", -211_810_204_800_000_000_i64),
        ("0000-01-01T00:00:00Z", -63_113_904_000_000_000_i64),
        (
            "9999-12-31T23:59:59.999999999Z",
            252_455_615_999_999_999_i64,
        ),
        ("+10000-01-01T00:00:00Z", 252_455_616_000_000_000_i64),
        (
            "+262142-12-31T23:59:59.999999999Z",
            8_209_320_191_999_999_999_i64,
        ),
        (
            "+262142-12-31T23:59:60.999999999Z",
            8_209_320_192_000_999_999_i64,
        ),
    ] {
        let value = UtcTimestamp::parse_wire(text).unwrap();
        assert_eq!(encoded(value), micros.to_be_bytes(), "{text}");
        assert_eq!(encoded(Some(value)), micros.to_be_bytes(), "{text}");
    }
}

#[path = "utc_timestamp_postgres/protocol.rs"]
mod protocol;
