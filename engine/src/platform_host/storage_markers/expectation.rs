use super::*;
use crate::platform_host::PlatformCatalogExpectation;

/// Complete trusted catalog/marker assertion, not an observation or authorization.
pub struct PlatformStorageMarkerExpectation {
    pub(super) catalog: PlatformCatalogExpectation,
    pub(super) markers: [MarkerIdentity; 5],
}

impl PlatformStorageMarkerExpectation {
    /// Consume a checked assertion only inside host composition; never export a baseline getter.
    pub(in crate::platform_host) fn into_catalog(self) -> PlatformCatalogExpectation {
        self.catalog
    }

    /// Fixed order: auth Source, identity, access, Task, Artifact schema markers.
    pub fn new(
        catalog: PlatformCatalogExpectation,
        marker_oids: [u32; 5],
        marker_owner_oids: [u32; 5],
    ) -> Result<Self> {
        if marker_oids.contains(&0)
            || marker_owner_oids.contains(&0)
            || marker_owner_oids.contains(&catalog.role_oid())
            || marker_oids
                .iter()
                .enumerate()
                .any(|(index, oid)| marker_oids[..index].contains(oid))
        {
            return Err(PlatformHostPreflightError::InvalidConfig);
        }
        Ok(Self {
            catalog,
            markers: std::array::from_fn(|index| MarkerIdentity {
                oid: marker_oids[index],
                owner_oid: marker_owner_oids[index],
            }),
        })
    }

    pub(in crate::platform_host) fn for_reviews(
        &self,
        config: PlatformHostPreflightConfig,
        role_oid: u32,
        task: ([u32; 3], [u32; 3]),
        artifacts: ([u32; 4], [u32; 4]),
    ) -> Result<(
        Self,
        crate::services::review_delegation_store::ReviewDelegationSqlOrigins,
    )> {
        if task.0[0] != self.markers[3].oid
            || task.1[0] != self.markers[3].owner_oid
            || artifacts.0[0] != self.markers[4].oid
            || artifacts.1[0] != self.markers[4].owner_oid
        {
            return Err(PlatformHostPreflightError::InvalidConfig);
        }
        let (catalog, origins) = self
            .catalog
            .for_reviews(config, role_oid, task, artifacts)?;
        let expected = Self::new(
            catalog,
            self.markers.map(|v| v.oid),
            self.markers.map(|v| v.owner_oid),
        )?;
        Ok((expected, origins))
    }

    pub(in crate::platform_host) fn config_matches(
        &self,
        config: &PlatformHostPreflightConfig,
    ) -> bool {
        self.catalog.config_matches(config)
    }
}

/// One owned read-only transaction verifies all declared identities before marker row reads.
/// A declaration never becomes an observation until real catalog, shape and scope checks commit.
pub async fn inspect_platform_storage_markers_expected(
    config: &PlatformHostPreflightConfig,
    connection: &mut PgConnection,
    expected: &PlatformStorageMarkerExpectation,
) -> Result<PlatformStorageMarkerObservation> {
    inspect_bound(
        config,
        connection,
        CatalogBinding::Declared(&expected.catalog),
        Some(&expected.markers),
    )
    .await
}
