use super::*;

#[test]
fn relative_time_is_frozen_once_inside_the_original_clock_window() {
    let before = UtcTimestamp::now() - TimestampSpan::minutes(5);
    let frozen = EventQueryFilters {
        since_minutes: Some(5),
        ..Default::default()
    }
    .checked_for_read()
    .unwrap();
    let after = UtcTimestamp::now() - TimestampSpan::minutes(5);
    let cutoff = frozen.start.unwrap();
    assert!(before <= cutoff && cutoff <= after);
    assert_eq!(frozen.since_minutes, None);
    assert_eq!(frozen.checked_for_read().unwrap().start, Some(cutoff));

    let later = cutoff + TimestampSpan::seconds(60);
    let explicit = EventQueryFilters {
        since_minutes: Some(5),
        start: Some(later),
        end: Some(later),
        ..Default::default()
    }
    .checked_for_read()
    .unwrap();
    assert_eq!((explicit.start, explicit.end), (Some(later), Some(later)));
    assert_eq!(explicit.since_minutes, None);
}

#[test]
fn absolute_time_bounds_keep_raw_leaps_and_zero_does_not_sample_a_cutoff() {
    let leap = serde_json::from_str("\"2016-12-31T23:59:60.999999999Z\"").unwrap();
    let next = serde_json::from_str("\"2017-01-01T00:00:00Z\"").unwrap();
    for relative in [None, Some(0)] {
        let filters = EventQueryFilters {
            start: Some(leap),
            end: Some(next),
            since_minutes: relative,
            ..Default::default()
        }
        .checked_for_read()
        .unwrap();
        assert_eq!((filters.start, filters.end), (Some(leap), Some(next)));
        assert_eq!(filters.since_minutes, None);
        assert_eq!(
            EventQueryFilters {
                start: Some(next),
                end: Some(leap),
                since_minutes: relative,
                ..Default::default()
            }
            .checked_for_read()
            .unwrap_err(),
            EventReadError::InvalidFilters
        );
    }
}

#[tokio::test]
async fn memory_event_bounds_keep_raw_leap_order_and_equal_time_publication_order() {
    let bus = memory_bus();
    let leap = serde_json::from_str("\"2016-12-31T23:59:60.999999999Z\"").unwrap();
    let next = serde_json::from_str("\"2017-01-01T00:00:00Z\"").unwrap();
    for (seq, timestamp) in [leap, next, leap].into_iter().enumerate() {
        let mut item = event("alice", seq);
        item.timestamp = timestamp;
        bus.publish(item).await;
    }
    bus.publish(event("bob", 3)).await;
    for (start, end, expected) in [
        (Some(leap), Some(leap), vec![0, 2]),
        (Some(next), None, vec![1]),
        (None, Some(leap), vec![0, 2]),
    ] {
        let selected = bus
            .read_snapshot_for_user_filtered(
                "alice",
                EventQueryFilters {
                    start,
                    end,
                    ..Default::default()
                },
            )
            .await
            .unwrap();
        assert_eq!(sequences(&selected), expected);
    }
    assert_eq!(bus.unread_count_for_user("alice").await, 3);
    assert_eq!(bus.unread_count_for_user("bob").await, 1);
}

#[tokio::test]
async fn authoritative_reads_distinguish_invalid_configuration_from_memory_only() {
    let memory = EventBus::with_database_url(16, None);
    assert!(memory
        .read_snapshot_for_user_filtered("alice", EventQueryFilters::default())
        .await
        .unwrap()
        .is_empty());
    assert_eq!(memory.read_unread_count_for_user("alice").await.unwrap(), 0);
    let invalid = EventBus::with_database_url(16, Some("not-a-postgresql-url".into()));
    invalid.publish(event("alice", 1)).await;
    assert_eq!(
        invalid
            .read_snapshot_for_user_filtered("alice", EventQueryFilters::default())
            .await
            .unwrap_err(),
        EventReadError::Unavailable
    );
    assert_eq!(
        invalid
            .read_unread_count_for_user("alice")
            .await
            .unwrap_err(),
        EventReadError::Unavailable
    );
    // Explicit legacy helpers retain their best-effort service contract, not the HTTP contract.
    assert_eq!(invalid.snapshot_for_user("alice").await.len(), 1);
}

#[tokio::test]
async fn authoritative_read_filters_are_checked_before_either_backend() {
    let bus = memory_bus();
    let unavailable = EventBus::with_database_url(16, Some("not-a-postgresql-url".into()));
    publish_range(&bus, "alice", 0..3).await;
    for filters in [
        EventQueryFilters {
            since_minutes: Some(i64::MAX),
            ..Default::default()
        },
        EventQueryFilters {
            since_minutes: Some(1_000_000_000_000),
            ..Default::default()
        },
        EventQueryFilters {
            since_minutes: Some(-1),
            ..Default::default()
        },
        EventQueryFilters {
            severity: Some("errror"),
            ..Default::default()
        },
        EventQueryFilters {
            category: Some(""),
            ..Default::default()
        },
        EventQueryFilters {
            start: Some(event("alice", 2).timestamp),
            end: Some(event("alice", 1).timestamp),
            ..Default::default()
        },
    ] {
        assert_eq!(
            bus.read_snapshot_for_user_filtered("alice", filters)
                .await
                .unwrap_err(),
            EventReadError::InvalidFilters
        );
        assert_eq!(
            unavailable
                .read_snapshot_for_user_filtered("alice", filters)
                .await
                .unwrap_err(),
            EventReadError::InvalidFilters
        );
    }
    let exact = EventQueryFilters {
        start: Some(event("alice", 1).timestamp),
        end: Some(event("alice", 1).timestamp),
        ..Default::default()
    };
    assert_eq!(
        sequences(
            &bus.read_snapshot_for_user_filtered("alice", exact)
                .await
                .unwrap()
        ),
        vec![1]
    );
    let relative = EventQueryFilters {
        since_minutes: Some(5),
        ..Default::default()
    }
    .checked_for_read()
    .unwrap();
    assert_eq!(relative.since_minutes, None);
    assert!(relative.start.is_some());
    assert_eq!(bus.unread_count_for_user("alice").await, 3);
}
