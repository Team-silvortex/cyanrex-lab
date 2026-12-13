use super::*;
use crate::services::review_delegation_store::ThreadMessage;

fn row(sequence: u32, text: &str) -> ThreadMessage {
    ThreadMessage {
        sequence,
        message_id: Uuid::from_u128(sequence.into()),
        own: sequence % 2 == 0,
        sent_at: UtcTimestamp::from_unix_parts(1_797_000_000, 123_456_000).unwrap(),
        text: text.into(),
        unread: false,
    }
}

fn page(rows: Vec<ThreadMessage>, total: u32) -> MessagePage {
    MessagePage {
        messages: rows,
        total,
        ..Default::default()
    }
}

#[tokio::test]
async fn maximum_page_preserves_order_and_unicode_but_not_read_progress() {
    let text = "好\n".repeat(500);
    let rows = || (1..=20).map(|i| row(i, &text)).collect();
    let bytes = encode(0, page(rows(), 100)).unwrap();
    assert_eq!(bytes.len(), CAP);
    let mut other = page(rows(), 100);
    other.first_unread = Some(1);
    other.read_through = 17;
    for message in &mut other.messages {
        message.unread = true;
    }
    assert!(*bytes == *encode(0, other).unwrap());
    let result = read(&mut &bytes[..], &[], 0).await.unwrap();
    assert_eq!(result.messages.len(), 20);
    for (i, message) in result.messages.iter().enumerate() {
        let expected = row(i as u32 + 1, &text);
        assert!(message.text == text && message.sequence == expected.sequence);
        assert_eq!(message.own, expected.own);
        assert_eq!(message.sent_at, expected.sent_at);
        assert_eq!(message.message_id, expected.message_id);
    }
}

#[tokio::test]
async fn truncation_trailing_bytes_and_invalid_fields_never_yield_a_partial_page() {
    let batch = encode(0, page(vec![row(1, "abc"), row(2, "xyz")], 2)).unwrap();
    for size in 0..batch.len() {
        assert!(read(&mut &batch[..size], &[], 0).await.is_err());
    }
    let mut extra = batch.to_vec();
    extra.push(0);
    assert!(read(&mut &extra[..], &[], 0).await.is_err());
    let second = 8 + ROW_HEADER + 3;
    for (offset, value) in [
        (3, 1),
        (7, 101),
        (7, 1),
        (7, 3),
        (11, 0),
        (27, 0),
        (28, 2),
        (37, 255),
        (41, 255),
        (42, 0),
        (43, 0xff),
        (43, 0),
        (second + 3, 1),
        (second + 19, 1),
    ] {
        let mut changed = batch.to_vec();
        changed[offset] = value;
        assert!(
            read(&mut &changed[..], &[], 0).await.is_err(),
            "offset {offset}"
        );
    }
}

#[tokio::test]
async fn cursor_rejects_rolled_back_totals_reused_ids_and_wrong_offsets() {
    let before = [Uuid::from_u128(1)];
    let good = encode(1, page(vec![row(2, "ok")], 2)).unwrap();
    assert!(read(&mut &good[..], &before, 1).await.is_ok());
    assert!(read(&mut &good[..], &before, 3).await.is_err());
    assert!(read(&mut &good[..], &[], 0).await.is_err());
    assert!(read(&mut &good[..], &[Uuid::from_u128(2)], 1)
        .await
        .is_err());
    let all: Vec<_> = (1..=100).map(Uuid::from_u128).collect();
    let empty = encode(100, page(vec![], 100)).unwrap();
    assert!(read(&mut &empty[..], &all, 100)
        .await
        .unwrap()
        .messages
        .is_empty());
    assert!(encode(101, page(vec![], 101)).is_err());
    assert!(encode(0, page(vec![row(1, "ok")], 2)).is_err());
    assert!(encode(0, page(vec![row(1, "   ")], 1)).is_err());
}
