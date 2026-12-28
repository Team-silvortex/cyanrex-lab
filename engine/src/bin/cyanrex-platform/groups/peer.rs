//! Credentials are read only from the pinned, local administrator configuration.
//! Neither the page nor a peer can select a file or set trust roots.
use crate::{pem, private_input};
use cyanrex_engine::services::work_groups::{
    exchange::{Endpoint, Material},
    Error,
};
use std::path::Path;
use zeroize::Zeroizing;

fn read(path: &Path) -> Result<Zeroizing<Vec<u8>>, Error> {
    private_input::read(path)
        .map(Zeroizing::new)
        .map_err(|_| Error::Unavailable)
}

pub(super) fn material(endpoint: &Endpoint) -> Result<Material, Error> {
    let certs = |p: &Path| pem::certificates(&read(p)?).map_err(|_| Error::Invalid);
    match endpoint {
        Endpoint::Listen { cert, key, .. } => Ok(Material::Identity(
            certs(cert)?,
            pem::private_key(&read(key)?).map_err(|_| Error::Invalid)?,
        )),
        Endpoint::Connect { ca, .. } => Ok(Material::Trust(certs(ca)?)),
    }
}
