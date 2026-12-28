//! A new work identity, an invitation and an active term are three different things.
#![cfg(target_os = "linux")]

#[path = "platform_groups/archives.rs"]
mod archives;
#[path = "platform_groups/exchange.rs"]
mod exchange;
#[path = "platform_groups/fixture.rs"]
mod fixture;
#[path = "platform_groups/limits.rs"]
mod limits;
#[path = "platform_groups/membership.rs"]
mod membership;
#[path = "platform_groups/recovery.rs"]
mod recovery;
#[path = "platform_groups/sync.rs"]
mod sync;
