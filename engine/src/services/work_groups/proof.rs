use super::{Config, Error, Result};
use crate::models::collaboration::{
    group::{Request, WorkKey},
    AuthorityId, EventId,
};
use data_encoding::HEXLOWER;
use ring::signature::{UnparsedPublicKey, ED25519};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    time::{Duration, Instant},
};

const LIFE: Duration = Duration::from_secs(60);

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Signed {
    pub actor: WorkKey,
    pub nonce: EventId,
    pub payload: String,
    pub signature: String,
}

#[derive(Serialize)]
pub struct Challenge {
    schema_version: u8,
    origin: String,
    authority: AuthorityId,
    actor: WorkKey,
    nonce: EventId,
}

#[derive(Default)]
pub(super) struct Challenges(BTreeMap<EventId, (Instant, WorkKey)>);

impl Challenges {
    pub fn issue(&mut self, config: &Config, actor: WorkKey) -> Result<Challenge> {
        self.0.retain(|_, (start, _)| start.elapsed() < LIFE);
        if self.0.len() >= 512 {
            return Err(Error::Busy);
        }
        let nonce = uuid::Uuid::new_v4()
            .try_into()
            .map_err(|_| Error::Unavailable)?;
        self.0.insert(nonce, (Instant::now(), actor));
        Ok(Challenge {
            schema_version: 1,
            origin: config.origin.clone(),
            authority: config.authority,
            actor,
            nonce,
        })
    }
    pub fn consume(&mut self, proof: &Signed) -> Result<()> {
        let (start, actor) = self.0.remove(&proof.nonce).ok_or(Error::Proof)?;
        if start.elapsed() >= LIFE || actor != proof.actor {
            return Err(Error::Proof);
        }
        Ok(())
    }
}

impl Signed {
    /// Bind the exact UTF-8 payload to this origin, installation, work key and single-use
    /// challenge. Replay validates committed signatures only, never recreates a challenge.
    pub(super) fn verify(&self, config: &Config) -> Result<Request> {
        if self.payload.len() > 2 * 1024 * 1024 || self.signature.len() != 128 {
            return Err(Error::Invalid);
        }
        let bytes = serde_json::to_vec(&(
            "cyanrex.group",
            1,
            &config.origin,
            config.authority,
            self.actor,
            self.nonce,
            &self.payload,
        ))
        .map_err(|_| Error::Invalid)?;
        let signature = HEXLOWER
            .decode(self.signature.as_bytes())
            .map_err(|_| Error::Proof)?;
        UnparsedPublicKey::new(&ED25519, self.actor.bytes())
            .verify(&bytes, &signature)
            .map_err(|_| Error::Proof)?;
        serde_json::from_str(&self.payload).map_err(|_| Error::Invalid)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn expired_challenges_are_consumed_even_on_failure() {
        let actor: WorkKey = "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a"
            .parse()
            .unwrap();
        let config = Config {
            origin: "http://127.0.0.1:17051".into(),
            authority: uuid::Uuid::new_v4().try_into().unwrap(),
            founder: actor,
        };
        let mut challenges = Challenges::default();
        let nonce = challenges.issue(&config, actor).unwrap().nonce;
        challenges.0.get_mut(&nonce).unwrap().0 = Instant::now() - LIFE;
        let proof = Signed {
            actor,
            nonce,
            payload: String::new(),
            signature: String::new(),
        };
        assert_eq!(challenges.consume(&proof), Err(Error::Proof));
        assert!(challenges.0.is_empty());
    }
}
