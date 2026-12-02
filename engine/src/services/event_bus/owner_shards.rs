use std::{
    collections::{hash_map::RandomState, HashMap},
    hash::BuildHasher,
};
use tokio::sync::RwLock;

const OWNER_SHARD_COUNT: usize = 64;

/// Fixed lock count, with full owner keys retained inside each shard. Hash collisions only
/// share admission to this map, never ownership or values. Randomized hashing prevents a
/// predictable username-to-lock assignment; EventBus clones share the same instance via Arc.
pub(super) struct UserShardedMap<V> {
    shards: [RwLock<HashMap<String, V>>; OWNER_SHARD_COUNT],
    hasher: RandomState,
}

impl<V> UserShardedMap<V> {
    pub(super) fn new() -> Self {
        Self {
            shards: std::array::from_fn(|_| RwLock::new(HashMap::new())),
            hasher: RandomState::new(),
        }
    }

    pub(super) fn for_user(&self, username: &str) -> &RwLock<HashMap<String, V>> {
        &self.shards[self.hasher.hash_one(username) as usize % OWNER_SHARD_COUNT]
    }

    // Fixture-only whole-cache helpers preserve the meaning of existing cold-cache tests.
    // Production operations always choose a single owner and retain their existing lock order.
    #[cfg(test)]
    pub(super) async fn clear(&self) {
        for shard in &self.shards {
            shard.write().await.clear();
        }
    }

    #[cfg(test)]
    pub(super) async fn is_empty(&self) -> bool {
        for shard in &self.shards {
            if !shard.read().await.is_empty() {
                return false;
            }
        }
        true
    }
}
