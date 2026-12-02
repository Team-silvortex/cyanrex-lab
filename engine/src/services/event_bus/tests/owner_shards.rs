use super::*;
use std::{future::Future, pin::pin, task::Poll};

fn history_lock<'a>(
    bus: &'a EventBus,
    owner: &str,
) -> &'a RwLock<HashMap<String, VecDeque<Event>>> {
    bus.history.for_user(owner)
}

fn unread_lock<'a>(bus: &'a EventBus, owner: &str) -> &'a RwLock<HashMap<String, usize>> {
    bus.unread.for_user(owner)
}

fn separate_owner(bus: &EventBus, owner: &str) -> String {
    (0..10_000)
        .map(|index| format!("separate-owner-{index}"))
        .find(|other| {
            !std::ptr::eq(history_lock(bus, owner), history_lock(bus, other))
                && !std::ptr::eq(unread_lock(bus, owner), unread_lock(bus, other))
        })
        .expect("find an owner in different actual history and unread shards")
}

fn colliding_owner(bus: &EventBus, owner: &str) -> String {
    (0..10_000)
        .map(|index| format!("colliding-owner-{index}"))
        .find(|other| std::ptr::eq(history_lock(bus, owner), history_lock(bus, other)))
        .expect("find a different owner in the same actual history shard")
}

fn colliding_unread_owner(bus: &EventBus, owner: &str) -> String {
    (0..10_000)
        .map(|index| format!("colliding-unread-owner-{index}"))
        .find(|other| std::ptr::eq(unread_lock(bus, owner), unread_lock(bus, other)))
        .expect("find a different owner in the same actual unread shard")
}

async fn assert_pending(future: impl Future) {
    let mut future = pin!(future);
    let state = std::future::poll_fn(|cx| Poll::Ready(future.as_mut().poll(cx))).await;
    assert!(state.is_pending());
}

#[tokio::test]
async fn history_owner_shard_does_not_stall_other_owner_operations() {
    let bus = memory_bus();
    let other = separate_owner(&bus, "alice");
    publish_range(&bus, &other, 10..12).await;
    let history = history_lock(&bus, "alice").write().await;
    let result = tokio::time::timeout(StdDuration::from_millis(500), async {
        bus.publish(event(&other, 12)).await;
        assert_eq!(
            sequences(&bus.snapshot_for_user(&other).await),
            vec![10, 11, 12]
        );
        bus.replace_user_events(&other, vec![event(&other, 20)])
            .await;
        assert_eq!(bus.unread_count_for_user(&other).await, 0);
        assert_eq!(
            bus.delete_user_events_filtered(&other, None, None, None, None, None)
                .await,
            1
        );
    })
    .await;
    drop(history);
    result.expect("one owner's history lock must not stall an unrelated shard");
    assert!(bus.snapshot_for_user(&other).await.is_empty());
}

#[tokio::test]
async fn unread_owner_shard_does_not_stall_other_owner_publication_or_reads() {
    let bus = memory_bus();
    let other = separate_owner(&bus, "alice");
    let unread = unread_lock(&bus, "alice").write().await;
    let result = tokio::time::timeout(StdDuration::from_millis(500), async {
        bus.publish(event(&other, 10)).await;
        assert_eq!(bus.unread_count_for_user(&other).await, 1);
        assert_eq!(bus.read_unread_count_for_user(&other).await, Ok(1));
        bus.acknowledge_all_read_for_user(&other).await.unwrap();
        assert_eq!(bus.unread_count_for_user(&other).await, 0);
    })
    .await;
    drop(unread);
    result.expect("one owner's unread lock must not stall an unrelated shard");
    assert_eq!(sequences(&bus.snapshot_for_user(&other).await), vec![10]);
}

#[tokio::test]
async fn owner_shards_preserve_admission_and_cancelled_publication_atomicity() {
    let bus = memory_bus();
    let other = separate_owner(&bus, "alice");
    publish_range(&bus, "alice", 0..2).await;
    let mut global = bus.subscribe();
    let unread = unread_lock(&bus, "alice").write().await;
    let mut first = Box::pin(bus.publish(event("alice", 2)));
    assert_pending(first.as_mut()).await;
    assert!(history_lock(&bus, "alice").try_read().is_err());
    let mut second = Box::pin(bus.publish(event("alice", 3)));
    assert_pending(second.as_mut()).await;
    let result = tokio::time::timeout(
        StdDuration::from_millis(500),
        bus.publish(event(&other, 10)),
    )
    .await;
    // Drop the suspended first future, not its locks alone: this exercises real cancellation.
    drop(first);
    drop(unread);
    result.expect("an admitted owner waiting on unread must not stall another shard");
    second.await;
    assert_eq!(
        sequences(&bus.snapshot_for_user("alice").await),
        vec![0, 1, 3]
    );
    assert_eq!(bus.unread_count_for_user("alice").await, 3);
    assert_eq!(sequences(&bus.snapshot_for_user(&other).await), vec![10]);
    assert_eq!(global.try_recv().unwrap().username, other);
    assert_eq!(global.try_recv().unwrap().payload["seq"], 3);
    assert!(matches!(global.try_recv(), Err(TryRecvError::Empty)));
}

#[tokio::test]
async fn owner_shards_share_history_and_unread_across_bus_clones() {
    let bus = memory_bus();
    let clone = bus.clone();
    assert!(Arc::ptr_eq(&bus.history, &clone.history));
    assert!(Arc::ptr_eq(&bus.unread, &clone.unread));
    clone.publish(event("alice", 10)).await;
    assert_eq!(sequences(&bus.snapshot_for_user("alice").await), vec![10]);
    assert_eq!(bus.unread_count_for_user("alice").await, 1);
    bus.acknowledge_all_read_for_user("alice").await.unwrap();
    assert_eq!(clone.read_unread_count_for_user("alice").await, Ok(0));
    assert_eq!(sequences(&clone.snapshot_for_user("alice").await), vec![10]);
}

#[tokio::test]
async fn colliding_owner_shards_keep_full_owner_keys_and_mutation_isolation() {
    let bus = memory_bus();
    let other = colliding_owner(&bus, "alice");
    assert!(std::ptr::eq(
        history_lock(&bus, "alice"),
        history_lock(&bus, &other)
    ));
    assert_ne!(other, "alice");
    publish_range(&bus, "alice", 0..4).await;
    publish_range(&bus, &other, 10..13).await;
    bus.acknowledge_all_read_for_user("alice").await.unwrap();
    assert_eq!(bus.unread_count_for_user(&other).await, 3);
    bus.replace_user_events("alice", vec![event("alice", 99)])
        .await;
    assert_eq!(
        sequences(&bus.snapshot_for_user(&other).await),
        vec![10, 11, 12]
    );
    assert_eq!(bus.unread_count_for_user("alice").await, 0);
    assert_eq!(
        bus.delete_user_events_confirmed("alice", EventQueryFilters::default())
            .await,
        Ok(1)
    );
    assert!(bus.snapshot_for_user("alice").await.is_empty());
    assert_eq!(
        sequences(&bus.snapshot_for_user(&other).await),
        vec![10, 11, 12]
    );
    assert_eq!(bus.unread_count_for_user(&other).await, 3);
}

#[tokio::test]
async fn colliding_unread_shards_keep_read_acknowledgement_and_mutation_owner_scoped() {
    let bus = memory_bus();
    let other = colliding_unread_owner(&bus, "alice");
    assert!(std::ptr::eq(
        unread_lock(&bus, "alice"),
        unread_lock(&bus, &other)
    ));
    assert_ne!(other, "alice");
    publish_range(&bus, "alice", 0..4).await;
    publish_range(&bus, &other, 10..13).await;
    assert_eq!(bus.read_unread_count_for_user("alice").await, Ok(4));
    assert_eq!(bus.read_unread_count_for_user(&other).await, Ok(3));
    bus.acknowledge_all_read_for_user("alice").await.unwrap();
    assert_eq!(bus.read_unread_count_for_user("alice").await, Ok(0));
    assert_eq!(bus.read_unread_count_for_user(&other).await, Ok(3));
    bus.replace_user_events("alice", vec![event("alice", 99)])
        .await;
    bus.publish(event("alice", 100)).await;
    assert_eq!(bus.read_unread_count_for_user("alice").await, Ok(1));
    assert_eq!(bus.read_unread_count_for_user(&other).await, Ok(3));
    assert_eq!(
        bus.delete_user_events_confirmed("alice", EventQueryFilters::default())
            .await,
        Ok(2)
    );
    assert_eq!(bus.read_unread_count_for_user("alice").await, Ok(0));
    assert_eq!(bus.read_unread_count_for_user(&other).await, Ok(3));
    assert_eq!(
        sequences(&bus.snapshot_for_user(&other).await),
        vec![10, 11, 12]
    );
}
