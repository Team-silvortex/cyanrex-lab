//! A dedicated authority for work groups. No runtime fallback to teaching or review state.
mod assets;
mod disk;
mod http;
#[cfg(test)]
mod tests;

use crate::{private_input, serve_loopback};
use cyanrex_engine::{
    models::collaboration::{group::WorkKey, AuthorityId},
    services::work_groups::{Config, Service},
};
use disk::Disk;
use http::routes;
use serde::Deserialize;
use std::path::Path;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct FileConfig {
    schema_version: u8,
    origin: String,
    authority: AuthorityId,
    founder: WorkKey,
}

fn load(path: &Path, expected: Option<&str>) -> Result<(Config, Disk), ()> {
    let bytes = private_input::read(path)?;
    let FileConfig {
        schema_version,
        origin,
        authority,
        founder,
    } = crate::config::record(&bytes)?;
    if schema_version != 1 || expected.is_some_and(|candidate| candidate != origin) {
        return Err(());
    }
    let bind = origin
        .strip_prefix("https://")
        .or_else(|| origin.strip_prefix("http://"))
        .ok_or(())?;
    serve_loopback::parse_bind(bind)?;
    let disk = Disk::lock(path, bytes).map_err(|_| ())?;
    Ok((
        Config {
            origin,
            authority,
            founder,
        },
        disk,
    ))
}

pub(super) fn initialize(path: &Path) -> Result<(), ()> {
    let (config, disk) = load(path, None)?;
    Service::initialize(config, disk).map_err(|_| ())
}

fn open(path: &Path, origin: &str) -> Result<Service<Disk>, ()> {
    let (config, disk) = load(path, Some(origin))?;
    Service::open(config, disk).map_err(|_| ())
}

pub(super) fn prepare(path: &Path, origin: &str) -> Result<axum::Router, ()> {
    Ok(routes(open(path, origin)?, origin).merge(assets::routes(origin)))
}
