//! The two legacy ledgers store bare R0 JSON. Session records additionally bind each copy of
//! that JSON to its original installation. This is format separation, not a signature.
use super::*;
use records::{canonical, invalid};
use sha2::{Digest, Sha256};

// A leading NUL makes a Session record unambiguously invalid as bare JSON.
const PREFIX_LEN: usize = 1 + 32;

impl ReviewDelegationStore {
    pub(super) fn payload_limit(&self) -> i32 {
        let prefix = if self.session_binding.is_some() {
            PREFIX_LEN
        } else {
            0
        };
        (MAX_REVIEW_DELEGATION_JSON_BYTES + prefix) as i32
    }

    pub(super) fn encode_intent(
        &self,
        id: ReviewDelegationId,
        intent: &TaskReviewDelegationIntent,
        issued_at: UtcTimestamp,
    ) -> Result<Vec<u8>> {
        let json = canonical(intent)?;
        let Some(binding) = &self.session_binding else {
            return Ok(json);
        };
        let issued = issued_at.unix_seconds();
        if !u64::try_from(issued).is_ok_and(|value| intent.validity().contains(value)) {
            return Err(ReviewDelegationStoreError::InvalidInput);
        }
        let origins = self.sql_origins.as_ref().ok_or_else(invalid)?.canonical();
        let mut hash = Sha256::new();
        hash.update(b"cyanrex.review-delegation.session.v3\0");
        hash.update(self.installation_id.as_bytes());
        hash.update(self.scope.authority_id.as_uuid().as_bytes());
        hash.update(self.scope.workspace_id.as_uuid().as_bytes());
        hash.update(self.max_delegations.to_be_bytes());
        hash.update((self.namespace.len() as u32).to_be_bytes());
        hash.update(self.namespace.as_bytes());
        hash.update((origins.len() as u32).to_be_bytes());
        hash.update(origins);
        hash.update(binding);
        hash.update(id.as_uuid().as_bytes());
        hash.update(issued.to_be_bytes());
        hash.update(&json);
        let mut encoded = Vec::with_capacity(PREFIX_LEN + json.len());
        encoded.push(0);
        encoded.extend_from_slice(&hash.finalize());
        encoded.extend_from_slice(&json);
        Ok(encoded)
    }

    pub(super) fn decode_intent(
        &self,
        id: ReviewDelegationId,
        raw: Option<Vec<u8>>,
        issued_at: UtcTimestamp,
    ) -> Result<TaskReviewDelegationIntent> {
        let raw = raw.ok_or_else(invalid)?;
        let json = if self.session_binding.is_some() {
            raw.get(PREFIX_LEN..).ok_or_else(invalid)?
        } else {
            &raw
        };
        let intent = TaskReviewDelegationIntent::from_json(json).map_err(|_| invalid())?;
        // Re-encode with the original issue time, including when decoding a later revocation.
        if self
            .encode_intent(id, &intent, issued_at)
            .map_err(|_| invalid())?
            != raw
        {
            return Err(invalid());
        }
        Ok(intent)
    }
}
